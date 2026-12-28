import { Prisma } from '../generated/prisma/client';

/**
 * Central registry of permanent, human-searchable entity code prefixes and widths.
 * Each two-letter uppercase prefix is reserved for exactly one entity type across
 * the whole application per docs/rewrite/entity-codes-standard.md.
 */
export interface EntityCodeSpec {
  prefix:   string;
  width:    number;
  sequence: string;
}

export const ENTITY_CODE_REGISTRY = {
  product:         { prefix: 'PR', width: 6, sequence: 'entity_code_pr_seq' },
  productFolder:   { prefix: 'PF', width: 6, sequence: 'entity_code_pf_seq' },
  partner:         { prefix: 'BP', width: 6, sequence: 'entity_code_bp_seq' },
  partnerFolder:   { prefix: 'BF', width: 6, sequence: 'entity_code_bf_seq' },
  supplierProduct: { prefix: 'SP', width: 6, sequence: 'entity_code_sp_seq' },
  warehouse:       { prefix: 'WH', width: 6, sequence: 'entity_code_wh_seq' },
  unit:            { prefix: 'UM', width: 6, sequence: 'entity_code_um_seq' },
  user:            { prefix: 'US', width: 6, sequence: 'entity_code_us_seq' },
  file:            { prefix: 'FL', width: 6, sequence: 'entity_code_fl_seq' },
} as const satisfies Record<string, EntityCodeSpec>;

export type EntityCodeKey = keyof typeof ENTITY_CODE_REGISTRY;

/**
 * Formats a positive sequence value into its permanent entity code without ever
 * truncating values that grow past the minimum digit width (e.g. US999999 -> US1000000).
 */
export function formatEntityCode(entity: EntityCodeKey, value: bigint | number): string {
  const numericValue = BigInt(value);
  if (numericValue <= 0n) {
    throw new Error(`Entity code sequence value must be positive, got ${numericValue.toString()}.`);
  }

  const { prefix, width } = ENTITY_CODE_REGISTRY[entity];
  return `${prefix}${numericValue.toString().padStart(width, '0')}`;
}

/**
 * Allocates the next permanent US entity code from PostgreSQL inside the caller's
 * transaction. Note that node-postgres returns int8/bigint values as strings.
 */
export async function nextUserCode(tx: Prisma.TransactionClient): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ value: string | number | bigint }>>`
    SELECT nextval('entity_code_us_seq') AS value
  `;
  const rawValue = rows[0]?.value;
  if (rawValue === undefined || rawValue === null) {
    throw new Error('Failed to allocate next value from entity_code_us_seq.');
  }

  return formatEntityCode('user', BigInt(rawValue));
}
