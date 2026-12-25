const WEEK_GAP = 6; // degrees added between weeks

/** Degrees of mark `i` of `n`, with a wider gap after every seventh. */
export function markAngle(i: number, n: number): number {
  const weeks = Math.ceil(n / 7);
  const step = (360 - weeks * WEEK_GAP) / n;
  return i * step + Math.floor(i / 7) * WEEK_GAP + (step + WEEK_GAP) / 2;
}
