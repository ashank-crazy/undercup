// A port of gno.land/p/nym-undercup001/liarsdice, for hints in the UI. The
// realm is the judge: it checks every bid again.

export type Bid = { qty: number; face: number };

export function isZero(b: Bid): boolean {
  return b.qty === 0 && b.face === 0;
}

export function check(prev: Bid, next: Bid, total: number): string | null {
  if (next.face < 1 || next.face > 6) return "face must be 1 to 6";
  if (next.qty < 1) return "quantity must be at least 1";
  if (next.qty > total) return "more dice than the table holds";
  if (isZero(prev)) return next.face === 1 ? "the opening bid cannot be on 1s" : null;
  if (prev.face !== 1 && next.face !== 1)
    return next.qty > prev.qty || (next.qty === prev.qty && next.face > prev.face)
      ? null
      : "bid more dice, or the same number on a higher face";
  if (prev.face !== 1 && next.face === 1)
    return next.qty >= Math.ceil(prev.qty / 2) ? null : "moving onto 1s needs at least half as many dice, rounded up";
  if (prev.face === 1 && next.face === 1) return next.qty > prev.qty ? null : "raise 1s with more 1s";
  return next.qty >= 2 * prev.qty + 1 ? null : "leaving 1s needs twice as many dice, plus one";
}

export function count(hands: number[][], face: number): number {
  let n = 0;
  for (const h of hands) for (const d of h) if (d === face || (d === 1 && face !== 1)) n++;
  return n;
}

/** lowest(prev, total)[face] is the smallest legal quantity on that face, or 0. */
export function lowest(prev: Bid, total: number): number[] {
  const out = [0, 0, 0, 0, 0, 0, 0];
  for (let face = 1; face <= 6; face++)
    for (let qty = 1; qty <= total; qty++)
      if (check(prev, { qty, face }, total) === null) {
        out[face] = qty;
        break;
      }
  return out;
}
