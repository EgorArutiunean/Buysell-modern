import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const EMAIL_MAX_LENGTH     = 254;
const PASSWORD_MIN_LENGTH  = 8;
const PASSWORD_MAX_LENGTH  = 128;
const LOCAL_PART_PATTERN   = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DOMAIN_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD_PATTERN          = /^[a-z]{2,}$/;

/**
 * Accepts one bare mailbox address only; rejects angle brackets, display names,
 * comma-separated lists, and malformed dot placement.
 */
export function isValidBareEmail(email: string): boolean {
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

/**
 * Strict request payload for email-and-password registration.
 * Keeps `email` untransformed so JSON Schema input/output stays clean; AuthService
 * normalizes it with trim().toLowerCase(). Preserves `password` whitespace verbatim.
 */
export const RegisterRequestSchema = z
  .strictObject({
    email: z
      .string()
      .max(EMAIL_MAX_LENGTH)
      .refine((value) => isValidBareEmail(value.trim().toLowerCase()), 'Provide a valid email address.')
      .describe('Bare email address for the new account (normalized with trim + lowercase on save).')
      .meta({ format: 'email', example: 'lena@example.com' }),
    password: z
      .string()
      .min(PASSWORD_MIN_LENGTH)
      .max(PASSWORD_MAX_LENGTH)
      .describe('Account password (8-128 characters; leading and trailing spaces are preserved verbatim).')
      .meta({ example: 'correct horse battery staple' }),
  })
  .describe('Request body for creating an unverified email-and-password account.')
  .meta({
    id:      'RegisterRequest',
    example: {
      email:    'lena@example.com',
      password: 'correct horse battery staple',
    },
  });

/**
 * Public account summary returned immediately after email registration.
 */
export const RegisteredUserSchema = z
  .object({
    id:              z.string().describe('Internal numeric user ID serialized as a decimal string.').meta({ example: '2' }),
    code:            z.string().describe('Generated unique user code with the US prefix.').meta({ example: 'US000001' }),
    email:           z.string().describe('Normalized lowercase email address.').meta({ format: 'email', example: 'lena@example.com' }),
    isActive:        z.boolean().describe('Account activation flag; defaults to true on registration.').meta({ example: true }),
    emailVerifiedAt: z.null().describe('UTC ISO-8601 verification timestamp; always null until the email link is confirmed.').meta({ example: null }),
  })
  .describe('Unverified user account created by registration.');

/**
 * Successful response body for POST /api/auth/register.
 */
export const RegistrationResponseSchema = z
  .object({
    message: z.string().describe('User-facing confirmation notice instructing the caller to check email.').meta({ example: 'Check your email to confirm your account.' }),
    user:    RegisteredUserSchema,
  })
  .describe('Confirmation response returned after creating an unverified account.')
  .meta({
    id:      'RegistrationResponse',
    example: {
      message: 'Check your email to confirm your account.',
      user:    {
        id:              '2',
        code:            'US000001',
        email:           'lena@example.com',
        isActive:        true,
        emailVerifiedAt: null,
      },
    },
  });

/**
 * Validated request DTO for POST /api/auth/register.
 */
export class RegisterRequestDto extends createZodDto(RegisterRequestSchema) {}

/**
 * OpenAPI and serialization DTO for POST /api/auth/register responses.
 */
export class RegistrationResponseDto extends createZodDto(RegistrationResponseSchema) {}

export type RegistrationResponse = z.infer<typeof RegistrationResponseSchema>;
