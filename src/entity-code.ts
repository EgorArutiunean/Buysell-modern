export const codeFormats = {user: {prefix: 'US', width: 6}} as const;

export function entityCode(entity: keyof typeof codeFormats, sequence: string) {
  const {prefix, width} = codeFormats[entity];
  return prefix + sequence.padStart(width, '0');
}
