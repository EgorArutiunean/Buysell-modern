import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, Clock } from '../clock/clock';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export const VERIFICATION_TOKEN_TTL_SECONDS = 3600;
const VERIFICATION_PURPOSE                  = 'verify_email';

/**
 * Computes the one-way SHA-256 hex digest stored in user_action_tokens.token_hash.
 * Only this digest is persisted so a database leak cannot expose usable link secrets.
 */
export function hashActionToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export interface IssuedActionToken {
  rawToken:  string;
  expiresAt: Date;
}

/** A verify_email token that was accepted for confirmation in a transaction. */
export interface ConfirmedVerificationToken {
  userId: bigint;
  email:   string;
  now:     Date;
}

/**
 * Issues single-use emailed action tokens backed by the injected CLOCK.
 */
@Injectable()
export class ActionTokenService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Invalidates any previous unused verify_email token for the same lowercase email
   * and stores a fresh token hash expiring 1 hour from the current clock time.
   * Wraps standalone calls in a transaction and serializes per (email, purpose)
   * with a transaction-scoped advisory lock so concurrent requests cannot leave
   * two active verification links at once.
   */
  async issueVerificationToken(
    userId: bigint,
    normalizedEmail: string,
    tx?: Prisma.TransactionClient,
  ): Promise<IssuedActionToken> {
    if (tx) {
      return this.issueInTransaction(tx, userId, normalizedEmail);
    }
    return this.prisma.$transaction((innerTx) =>
      this.issueInTransaction(innerTx, userId, normalizedEmail),
    );
  }

  /**
   * Atomically consumes a verify_email token in the caller's transaction.
   * Returns null when the token is unknown, already used, expired, or has another purpose.
   */
  async consumeVerificationToken(
    tokenHash: string,
    tx: Prisma.TransactionClient,
  ): Promise<ConfirmedVerificationToken | null> {
    const now  = this.clock.now();
    const token = await tx.userActionToken.findUnique({ where: { tokenHash } });
    if (!token) return null;
    // The conditional claim is the single point of arbitration: only one of
    // several concurrent confirmations can match; the where clause also
    // rejects wrong-purpose, used, and expired tokens.
    const claim = await tx.userActionToken.updateMany({
      where: { id: token.id, purpose: VERIFICATION_PURPOSE, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claim.count !== 1) return null;
    return { userId: token.userId, email: token.email, now };
  }

  private async issueInTransaction(
    tx: Prisma.TransactionClient,
    userId: bigint,
    normalizedEmail: string,
  ): Promise<IssuedActionToken> {
    const lockKey   = `${normalizedEmail}:${VERIFICATION_PURPOSE}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

    const now       = this.clock.now();
    const expiresAt = new Date(now.getTime() + VERIFICATION_TOKEN_TTL_SECONDS * 1000);
    const rawToken  = randomBytes(32).toString('base64url');
    const tokenHash = hashActionToken(rawToken);

    // Ensure only the latest verification link for this address remains usable.
    await tx.userActionToken.updateMany({
      where: {
        email:   normalizedEmail,
        purpose: VERIFICATION_PURPOSE,
        usedAt:  null,
      },
      data: { usedAt: now },
    });

    await tx.userActionToken.create({
      data: {
        userId,
        purpose:   VERIFICATION_PURPOSE,
        email:     normalizedEmail,
        tokenHash,
        createdAt: now,
        expiresAt,
        usedAt:    null,
      },
    });

    return { rawToken, expiresAt };
  }
}
