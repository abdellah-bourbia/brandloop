/**
 * Splits a deal price between the creator and the platform.
 * Fee in basis points (1000 = 10%). Integer cents only, rounding in the
 * creator's favour, and the two parts always add up to the price exactly.
 */
export function split(priceCents: number, feeBps: number): { creatorCents: number; feeCents: number } {
  if (!Number.isInteger(priceCents) || priceCents < 0) throw new RangeError('price must be a non-negative integer of cents');
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 10_000) throw new RangeError('fee must be 0..10000 basis points');

  const feeCents = Math.floor((priceCents * feeBps) / 10_000);
  return { creatorCents: priceCents - feeCents, feeCents };
}
