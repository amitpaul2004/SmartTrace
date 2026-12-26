// The reader adapter must supply UID bytes only, without PN532 framing.
export function normalizeUid(input: string | Uint8Array): string {
  if (typeof input === 'string') return input.trim().toUpperCase();
  if (![4, 7, 10].includes(input.length)) throw new RangeError('Invalid ISO 14443A UID length');
  return Buffer.from(input).toString('hex').toUpperCase();
}
