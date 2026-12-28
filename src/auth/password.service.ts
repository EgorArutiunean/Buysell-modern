import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

// OWASP Password Storage Cheat Sheet minimum settings for Argon2id.
// The argon2 package expects memoryCost in KiB (19 MiB = 19,456 KiB).
export const ARGON2ID_OPTIONS = {
  type:        argon2.argon2id,
  memoryCost:  19_456,
  timeCost:    2,
  parallelism: 1,
} as const;

/**
 * Hashes and verifies user passwords with Argon2id and a unique per-password salt.
 * Plain-text passwords are never stored, and the first version uses no separate pepper.
 */
@Injectable()
export class PasswordService {
  async hash(plainPassword: string): Promise<string> {
    return argon2.hash(plainPassword, ARGON2ID_OPTIONS);
  }

  async verify(passwordHash: string, plainPassword: string): Promise<boolean> {
    return argon2.verify(passwordHash, plainPassword);
  }
}
