import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { CLOCK, Clock } from '../clock/clock';
import { nextUserCode } from '../entity-codes/entity-codes.registry';
import { Prisma } from '../generated/prisma/client';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActionTokenService } from './action-token.service';
import { PasswordService } from './password.service';

const EMAIL_MAX_LENGTH     = 254;
const PASSWORD_MIN_LENGTH  = 8;
const PASSWORD_MAX_LENGTH  = 128;
const LOCAL_PART_PATTERN   = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DOMAIN_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD_PATTERN          = /^[a-z]{2,}$/;
const ALLOWED_FIELDS       = new Set(['email', 'password']);

// Accept one bare mailbox only; reject angle brackets, display names, lists, and bad dots.
function isValidBareEmail(email: string): boolean {
  if (!email || email.length > EMAIL_MAX_LENGTH) return false;
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (local.length < 1 || local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return false;
  }
  if (!LOCAL_PART_PATTERN.test(local) || domain.length > 253 || !domain.includes('.')) return false;
  const labels = domain.split('.');
  return labels.every((label) => DOMAIN_LABEL_PATTERN.test(label)) && TLD_PATTERN.test(labels[labels.length - 1]);
}

export interface RegistrationInput {
  email:    string;
  password: string;
}

export interface RegistrationResponse {
  message: string;
  user:    {
    id:              string;
    code:            string;
    email:           string;
    isActive:        boolean;
    emailVerifiedAt: null;
  };
}

function validateRegistrationInput(body: unknown): RegistrationInput {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new BadRequestException('Request body must be a JSON object.');
  }

  const record     = body as Record<string, unknown>;
  const extraKeys  = Object.keys(record).filter((key) => !ALLOWED_FIELDS.has(key));
  if (extraKeys.length > 0) {
    throw new BadRequestException(`Unexpected fields: ${extraKeys.join(', ')}.`);
  }

  if (typeof record.email !== 'string') {
    throw new BadRequestException('Email is required.');
  }

  const email = record.email.trim().toLowerCase();
  if (!isValidBareEmail(email)) {
    throw new BadRequestException('Provide a valid email address.');
  }

  // Preserve password characters verbatim so leading/trailing spaces remain valid.
  if (typeof record.password !== 'string') {
    throw new BadRequestException('Password is required.');
  }
  if (record.password.length < PASSWORD_MIN_LENGTH || record.password.length > PASSWORD_MAX_LENGTH) {
    throw new BadRequestException(`Password must be between ${PASSWORD_MIN_LENGTH} and ${PASSWORD_MAX_LENGTH} characters.`);
  }

  return { email, password: record.password };
}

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
  async register(body: unknown): Promise<RegistrationResponse> {
    const { email, password } = validateRegistrationInput(body);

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
