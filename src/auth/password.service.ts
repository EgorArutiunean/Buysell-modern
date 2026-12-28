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
 * Detects rehash needs: stored hashes created with Argon2id parameters that differ
 * from the current settings are reported as needing a re-hash.
 */
@Injectable()
export class PasswordService {
  async hash(plainPassword: string): Promise<string> {
    return argon2.hash(plainPassword, ARGON2ID_OPTIONS);
  }

  async verify(passwordHash: string, plainPassword: string): Promise<boolean> {
    return argon2.verify(passwordHash, plainPassword);
  }

  /**
   * Reports whether the stored hash was created with parameters that differ from
   * the current Argon2id options, so the hash should be re-created.
   */
  needsRehash(passwordHash: string): boolean {
    return argon2.needsRehash(passwordHash, {
      memoryCost: ARGON2ID_OPTIONS.memoryCost,
      timeCost:   ARGON2ID_OPTIONS.timeCost,
      parallelism: ARGON2ID_OPTIONS.parallelism,
    });
  }
}
