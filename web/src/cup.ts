// A port of gno.land/p/nym-undercup001/cup. Both sides must agree byte for
// byte, which test/cup.test.ts checks against the vector pinned in the Gno
// package's own tests.

import { sha256 } from "@noble/hashes/sha2.js";

export const CHAIN_LEN = 64;

const enc = new TextEncoder();

export function hex(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += x.toString(16).padStart(2, "0");
  return s;
}

export function unhex(s: string): Uint8Array {
  if (s.length % 2 !== 0 || /[^0-9a-f]/i.test(s)) throw new Error("bad hex");
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** chain(seed, n)[0] is the tip to publish; [i] is the i-th link to reveal. */
export function chain(seed: Uint8Array, n = CHAIN_LEN): Uint8Array[] {
  const links: Uint8Array[] = new Array(n + 1);
  links[n] = sha256(seed);
  for (let i = n - 1; i >= 0; i--) links[i] = sha256(links[i + 1]);
  return links;
}

export function salt(label: string, links: Uint8Array[]): Uint8Array {
  const parts: Uint8Array[] = [enc.encode(`cup/salt/v1|${label.length}:`), enc.encode(label)];
  for (const l of links) parts.push(enc.encode(`|${l.length}:`), l);
  return sha256(concat(...parts));
}

/** n dice from 1 to 6, from sha256(link || salt || counter), skipping bytes >= 252. */
export function roll(link: Uint8Array, saltBytes: Uint8Array, n: number): number[] {
  const dice: number[] = [];
  for (let counter = 0; dice.length < n; counter++) {
    const c = new Uint8Array([(counter >>> 24) & 255, (counter >>> 16) & 255, (counter >>> 8) & 255, counter & 255]);
    for (const b of sha256(concat(link, saltBytes, c))) {
      if (b >= 252) continue;
      dice.push((b % 6) + 1);
      if (dice.length === n) break;
    }
  }
  return dice;
}

export function follows(link: Uint8Array, prev: Uint8Array): boolean {
  return link.length === 32 && prev.length === 32 && hex(sha256(link)) === hex(prev);
}

export function newSeed(): Uint8Array {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return b;
}
