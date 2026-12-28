import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { CLOCK, Clock } from '../clock/clock';
import { nextUserCode } from '../entity-codes/entity-codes.registry';
import { Prisma } from '../generated/prisma/client';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActionTokenService } from './action-token.service';
import { RegisterRequestDto, RegistrationResponse } from './auth.dto';
import { PasswordService } from './password.service';

export type { RegistrationResponse } from './auth.dto';

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/**
 * Orchestrates email-and-password registration without issuing a browser session.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly actionTokens: ActionTokenService,
    private readonly mail: MailService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Creates one unverified active user, hashes the password with Argon2id, stores a
   * single-use verification token hash, and emails the confirmation link.
   */
  async register(input: RegisterRequestDto): Promise<RegistrationResponse> {
    const email    = input.email.trim().toLowerCase();
    // Preserve password characters verbatim so leading/trailing spaces remain valid.
    const password = input.password;

    // Hash before opening the DB transaction so slow CPU work never holds a pool connection.
    const passwordHash = await this.passwords.hash(password);
    const created      = await this.createUnverifiedUser(email, passwordHash);

    const baseUrl         = (process.env.APP_BASE_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
    const verificationUrl = `${baseUrl}/auth/verify-email?token=${encodeURIComponent(created.rawToken)}`;
    try {
      await this.mail.sendVerificationEmail(created.user.email, verificationUrl);
    } catch (error) {
      // Remove the newly created unverified account if SMTP fails so retries are not
      // blocked by 409 Conflict; sequence gaps are permitted by the entity-code standard.
      await this.prisma.user.delete({ where: { id: created.user.id } }).catch(() => undefined);
      throw error;
    }

    return {
      message: 'Check your email to confirm your account.',
      user:    { id: created.user.id.toString(), code: created.user.code, email: created.user.email, isActive: created.user.isActive, emailVerifiedAt: null },
    };
  }

  private async createUnverifiedUser(email: string, passwordHash: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.user.findUnique({ where: { email }, select: { id: true } });
        if (existing) {
          throw new ConflictException('An account with this email already exists.');
        }

        const now  = this.clock.now();
        const code = await nextUserCode(tx);
        const user = await tx.user.create({
          data: {
            code, name: null, email, emailVerifiedAt: null, isActive: true, createdAt: now, updatedAt: now,
            password: { create: { passwordHash, passwordChangedAt: now } },
          },
        });

        const { rawToken } = await this.actionTokens.issueVerificationToken(user.id, email, tx);
        return { user, rawToken };
      });
    } catch (error) {
      // Translate concurrent duplicate registrations into the same 409 response.
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('An account with this email already exists.');
      }
      throw error;
    }
  }
}
