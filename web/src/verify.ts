// Re-checks finished rounds in the browser from what the realm published:
// every lifted hand must re-roll from its link and the round's salt, every
// link must hash to the one its seat showed before, and every salt must come
// from the links lifted the round before.

import { follows, hex, roll, salt, unhex } from "./cup.ts";
import type { Table } from "./gno.ts";

export type RoundCheck = { hands: boolean; links: boolean | null; salt: boolean | null };

function same(a: number[], b: number[]) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export function verifyRounds(t: Table): RoundCheck[] {
  const log = t.log ?? [];
  return log.map((r, i) => {
    let hands = true;
    r.links.forEach((l, seat) => {
      const h = r.hands[seat];
      if (!l || !h || !r.salt) return;
      if (!same(roll(unhex(l), unhex(r.salt), h.length), h)) hands = false;
    });

    // The last earlier round where this seat lifted must show the link this one follows.
    let links: boolean | null = null;
    r.links.forEach((l, seat) => {
      if (!l) return;
      for (let j = i - 1; j >= 0; j--) {
        const prev = log[j].links[seat];
        if (prev) {
          links = (links ?? true) && follows(unhex(l), unhex(prev));
          return;
        }
      }
    });

    // The next round's salt comes from the links lifted in this one.
    let saltOk: boolean | null = null;
    const shown = r.links.filter((l): l is string => !!l);
    if (shown.length) {
      const want = hex(salt(`undercup:${t.id}:${r.round + 1}`, shown.map(unhex)));
      const next = log.slice(i + 1).find((x) => x.round === r.round + 1);
      const got = next ? next.salt : t.round === r.round + 1 ? t.salt : undefined;
      if (got) saltOk = got === want;
    }
    return { hands, links, salt: saltOk };
  });
}

/** P(at least k successes in n tries at p): how likely a bid is to hold. */
export function atLeast(k: number, n: number, p: number): number {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let total = 0;
  let c = 1; // C(n, 0)
  for (let i = 0; i <= n; i++) {
    if (i > 0) c = (c * (n - i + 1)) / i;
    if (i >= k) total += c * p ** i * (1 - p) ** (n - i);
  }
  return Math.min(1, Math.max(0, total));
}
