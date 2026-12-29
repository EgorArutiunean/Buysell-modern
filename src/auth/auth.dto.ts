import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const EMAIL_MAX_LENGTH    = 254;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;

/**
 * Strict request payload for email-and-password registration.
 * Keeps `email` untransformed so JSON Schema input/output stays clean; AuthService
 * normalizes it to lowercase. Preserves `password` whitespace verbatim.
 */
export const RegisterRequestSchema = z
  .strictObject({
    email: z
      .email('Provide a valid email address.')
      .max(EMAIL_MAX_LENGTH)
      .describe('Bare email address for the new account (stored lowercase).')
      .meta({ example: 'lena@example.com' }),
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
    email:           z.email().describe('Normalized lowercase email address.').meta({ example: 'lena@example.com' }),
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
 * Strict request payload for email confirmation via the emailed link token.
 * `token` must be a non-empty string; unexpected properties are rejected.
 */
export const VerifyEmailRequestSchema = z
  .strictObject({
    token: z
      .string()
      .min(1, 'Provide the verification token from the confirmation email.')
      .describe('Raw single-use verification token extracted from the emailed link.')
      .meta({ example: 'verification-token-example-only-1234567890abcdef' }),
  })
  .describe('Request body for confirming an email address with the emailed link token.')
  .meta({ id: 'VerifyEmailRequest', example: { token: 'verification-token-example-only-1234567890abcdef' } });

/**
 * Successful response body for POST /api/auth/verify-email.
 */
export const VerifyEmailResponseSchema = z
  .object({
    message: z.string().describe('User-facing confirmation notice shown after the email address is confirmed.').meta({ example: 'Email confirmed. You can now sign in.' }),
    redirectTo: z.string().describe('Frontend path the confirmation flow redirects the caller to.').meta({ example: '/sign-in' }),
  })
  .describe('Email confirmation response returned after the single-use verification link is consumed.')
  .meta({ id: 'VerifyEmailResponse', example: { message: 'Email confirmed. You can now sign in.', redirectTo: '/sign-in' } });

/**
 * Validated request DTO for POST /api/auth/register.
 */
export class RegisterRequestDto extends createZodDto(RegisterRequestSchema) {}

/**
 * OpenAPI and serialization DTO for POST /api/auth/register responses.
 */
export class RegistrationResponseDto extends createZodDto(RegistrationResponseSchema) {}

/**
 * Validated request DTO for POST /api/auth/verify-email.
 */
export class VerifyEmailRequestDto extends createZodDto(VerifyEmailRequestSchema) {}

/**
 * OpenAPI and serialization DTO for POST /api/auth/verify-email responses.
 */
export class VerifyEmailResponseDto extends createZodDto(VerifyEmailResponseSchema) {}
