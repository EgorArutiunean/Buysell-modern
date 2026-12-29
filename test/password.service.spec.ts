import * as argon2 from 'argon2';
import { PasswordService } from '../src/auth/password.service';

const CURRENT_HASH_PREFIX = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/;

function saltOf(hash: string): string {
  return hash.split('$')[4];
}

describe('PasswordService', () => {
  let service: PasswordService;

  beforeEach(() => {
    service = new PasswordService();
  });

  describe('hash', () => {
    it('stores an Argon2id PHC hash with the current parameters', async () => {
      const hash = await service.hash('correct horse battery staple');
      expect(hash).toMatch(CURRENT_HASH_PREFIX);
    });

    it('uses a distinct salt for the same password', async () => {
      const first  = await service.hash('same password');
      const second = await service.hash('same password');
      expect(first).not.toBe(second);
      expect(saltOf(first)).not.toBe(saltOf(second));
    });
  });

  describe('verify', () => {
    it('accepts the exact password', async () => {
      const hash = await service.hash('correct horse');
      await expect(service.verify(hash, 'correct horse')).resolves.toBe(true);
    });

    it('rejects a different password', async () => {
      const hash = await service.hash('correct horse');
      await expect(service.verify(hash, 'wrong horse')).resolves.toBe(false);
    });

    it('requires the exact password, so surrounding whitespace is not trimmed', async () => {
      const hash = await service.hash(' secret ');
      await expect(service.verify(hash, ' secret ')).resolves.toBe(true);
      await expect(service.verify(hash, 'secret')).resolves.toBe(false);
      await expect(service.verify(hash, ' secret')).resolves.toBe(false);
      await expect(service.verify(hash, 'secret ')).resolves.toBe(false);
    });
  });

  describe('needsRehash', () => {
    it('is synchronous and returns false for a hash stored with the current parameters', async () => {
      expect(typeof service.needsRehash).toBe('function');
      const hash = await service.hash('current parameters');
      const needsRehash = service.needsRehash(hash);
      expect(typeof needsRehash).toBe('boolean');
      expect(needsRehash).toBe(false);
    });

    it('returns true for a hash stored with lower cost (m=8192,t=1,p=1)', async () => {
      const hash = await argon2.hash('legacy parameters', {
        type:         argon2.argon2id,
        memoryCost:  8192,
        timeCost:    1,
        parallelism: 1,
      });
      expect(service.needsRehash(hash)).toBe(true);
    });

    it('returns true for a hash stored with higher drift (m=32768,t=4,p=4)', async () => {
      const hash = await argon2.hash('higher drift parameters', {
        type:         argon2.argon2id,
        memoryCost:  32768,
        timeCost:    4,
        parallelism: 4,
      });
      expect(service.needsRehash(hash)).toBe(true);
    });
  });
});
