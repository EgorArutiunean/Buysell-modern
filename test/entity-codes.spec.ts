import { ENTITY_CODE_REGISTRY, formatEntityCode } from '../src/entity-codes/entity-codes.registry';

describe('Entity code registry', () => {
  it('reserves unique two-letter uppercase prefixes across all entities', () => {
    const entries  = Object.values(ENTITY_CODE_REGISTRY);
    const prefixes = entries.map((entry) => entry.prefix);
    const unique   = new Set(prefixes);

    expect(unique.size).toBe(prefixes.length);
    for (const prefix of prefixes) {
      expect(prefix).toMatch(/^[A-Z]{2}$/);
    }
    expect(ENTITY_CODE_REGISTRY.user.prefix).toBe('US');
  });

  it('zero-pads to at least six digits without truncating larger values', () => {
    expect(formatEntityCode('user', 1n)).toBe('US000001');
    expect(formatEntityCode('user', 999_999n)).toBe('US999999');
    expect(formatEntityCode('user', 1_000_000n)).toBe('US1000000');
  });

  it('rejects non-positive sequence values', () => {
    expect(() => formatEntityCode('user', 0)).toThrow();
    expect(() => formatEntityCode('user', -5n)).toThrow();
  });
});
