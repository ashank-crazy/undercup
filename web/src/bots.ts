// Practice bots: extra keys this page makes and plays for you, so you can
// try a full game alone. Each bot only ever looks at its own cup, the same
// as you do; the strategy is plain on purpose.

import type { Network } from "./config";
import { UGNOT } from "./config";
import { count } from "./rules";
import { getBalance, type Table } from "./gno";
import { myHand, nextLink, newTip } from "./seeds";
import { KeySigner, newMnemonic } from "./wallet";

/**
 * What a bot keeps on hand for gas and storage deposits over one game. The
 * player whose reveal settles a round pays the deposit for its record
 * (about 0.2 GNOT), so a bot can spend a few GNOT in a long game.
 */
export const BOT_RESERVE = 4 * UGNOT;

function storeKey(net: Network) {
  return `undercup/bots/${net.chainId}`;
}

export function botPhrases(net: Network): string[] {
  try {
    return JSON.parse(localStorage.getItem(storeKey(net)) || "[]");
  } catch {
    return [];
  }
}

const signers = new Map<string, KeySigner>();

async function signerFor(net: Network, phrase: string): Promise<KeySigner> {
  const k = `${net.chainId}/${phrase}`;
  let s = signers.get(k);
  if (!s) {
    s = await KeySigner.fromMnemonic(net, phrase);
    signers.set(k, s);
  }
  return s;
}

/** The first n bots for this network, made on first use. */
export async function bots(net: Network, n: number): Promise<KeySigner[]> {
  const phrases = botPhrases(net);
  while (phrases.length < n) phrases.push(newMnemonic());
  localStorage.setItem(storeKey(net), JSON.stringify(phrases));
  return Promise.all(phrases.slice(0, n).map((p) => signerFor(net, p)));
}

/** Every bot this page has made on this network, for the driver and sweep. */
export async function allBots(net: Network): Promise<KeySigner[]> {
  return Promise.all(botPhrases(net).map((p) => signerFor(net, p)));
}

/** How much each bot needs sent to it to sit at a table with this buy-in. */
export async function topUps(net: Network, list: KeySigner[], buyIn: number) {
  const out: { to: string; ugnot: number }[] = [];
  for (const b of list) {
    const have = await getBalance(net, b.address);
    const want = buyIn + BOT_RESERVE;
    if (have < buyIn + BOT_RESERVE / 2) out.push({ to: b.address, ugnot: Math.ceil(want - have) });
  }
  return out;
}

type Move = { kind: "reveal"; link: string } | { kind: "bid"; qty: number; face: number } | { kind: "call" };

/**
 * A plain strategy: call when the bid needs more dice than you hold plus your
 * share of the unseen ones; otherwise make the lowest legal bid on your best
 * face, and now and then on a random one.
 */
export function choose(t: Table, hand: number[], rand = Math.random): Move {
  const bid = t.bid ?? { qty: 0, face: 0 };
  const lowest = t.lowest ?? [];
  const unseen = t.totalDice - hand.length;
  if (bid.qty > 0) {
    const odds = bid.face === 1 ? 1 / 6 : 1 / 3;
    if (bid.qty > count([hand], bid.face) + unseen * odds + rand() * 0.8) return { kind: "call" };
  }
  let best = 2;
  for (let f = 2; f <= 6; f++) if (count([hand], f) >= count([hand], best)) best = f;
  if (rand() < 0.2) best = 2 + Math.floor(rand() * 5);
  let qty = lowest[best] ?? 0;
  if (!qty) {
    for (let f = 6; f >= 1 && !qty; f--) if (lowest[f]) ((best = f), (qty = lowest[f]));
  }
  if (!qty) return { kind: "call" };
  return { kind: "bid", qty, face: best };
}

/** The move a bot at this seat should make now, if any. */
export function botMove(net: Network, t: Table, seatIndex: number, addr: string, rand = Math.random): Move | null {
  const seat = t.seats[seatIndex];
  if (!seat || seat.out) return null;
  if ((t.phase === "shaking" || t.phase === "lifting") && !seat.shown) {
    const link = nextLink(net, addr, seat);
    return link ? { kind: "reveal", link } : null;
  }
  if (t.phase === "bidding" && t.turn === seatIndex) {
    const hand = myHand(net, addr, t, seatIndex);
    return hand ? choose(t, hand, rand) : null;
  }
  return null;
}

export async function playMove(s: KeySigner, tableId: number, m: Move) {
  const id = String(tableId);
  if (m.kind === "reveal") await s.call("Reveal", [id, m.link]);
  else if (m.kind === "bid") await s.call("Bid", [id, String(m.qty), String(m.face)]);
  else await s.call("Call", [id]);
}

/** Seats bots at a table you just opened; the last one to sit starts the game. */
export async function seatBots(net: Network, list: KeySigner[], tableId: number, buyIn: number, onStep?: (msg: string) => void) {
  for (const [i, b] of list.entries()) {
    onStep?.(`Bot ${i + 1} of ${list.length} sits down…`);
    await b.call("Join", [String(tableId), newTip(net, b.address)], buyIn);
  }
}

/** Sends what the bots hold, less a little for the fee, back to you. */
export async function sweep(net: Network, to: string, list: KeySigner[]) {
  let total = 0;
  for (const b of list) {
    const have = await getBalance(net, b.address);
    const keep = 0.05 * UGNOT;
    if (have > keep * 2) {
      await b.pay([{ to, ugnot: have - keep }]);
      total += have - keep;
    }
  }
  return total;
}
