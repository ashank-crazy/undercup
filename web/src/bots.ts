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
 * The regulars your bots play as. slack is how far past the odds a bid may
 * go before they call it; bluff is how often they bid a face they don't
 * hold; raise is how often they bid one more than the lowest they could.
 */
export type Style = { name: string; style: string; slack: number; bluff: number; raise: number };

export const CREW: Style[] = [
  { name: "Brannock", style: "careful", slack: -0.4, bluff: 0.05, raise: 0 },
  { name: "Pip", style: "bold", slack: 0.9, bluff: 0.3, raise: 0.35 },
  { name: "Old Wren", style: "sly", slack: 0.4, bluff: 0.45, raise: 0.1 },
  { name: "Moss", style: "steady", slack: 0.3, bluff: 0.15, raise: 0.1 },
  { name: "Tilly", style: "reckless", slack: 1.5, bluff: 0.35, raise: 0.5 },
];

/** The regular who plays as your bot number n (1-based). */
export function crew(n: number): Style {
  return CREW[(Math.max(1, n) - 1) % CREW.length];
}

export function botName(n: number): string {
  return crew(n).name;
}

/**
 * Call when the bid needs more dice than you hold plus your share of the
 * unseen ones, give or take the style's slack; otherwise bid on your best
 * face, or on a bluff, at the lowest legal quantity or one more.
 */
export function choose(t: Table, hand: number[], rand = Math.random, style: Style = CREW[3]): Move {
  const bid = t.bid ?? { qty: 0, face: 0 };
  const lowest = t.lowest ?? [];
  const unseen = t.totalDice - hand.length;
  if (bid.qty > 0) {
    const odds = bid.face === 1 ? 1 / 6 : 1 / 3;
    if (bid.qty > count([hand], bid.face) + unseen * odds + style.slack + rand() * 0.8) return { kind: "call" };
  }
  let best = 2;
  for (let f = 2; f <= 6; f++) if (count([hand], f) >= count([hand], best)) best = f;
  if (rand() < style.bluff) best = 2 + Math.floor(rand() * 5);
  let qty = lowest[best] ?? 0;
  if (!qty) {
    for (let f = 6; f >= 1 && !qty; f--) if (lowest[f]) ((best = f), (qty = lowest[f]));
  }
  if (!qty) return { kind: "call" };
  if (qty < t.totalDice && rand() < style.raise) qty++;
  return { kind: "bid", qty, face: best };
}

/** The move a bot at this seat should make now, if any. */
export function botMove(net: Network, t: Table, seatIndex: number, addr: string, style?: Style, rand = Math.random): Move | null {
  const seat = t.seats[seatIndex];
  if (!seat || seat.out) return null;
  if ((t.phase === "shaking" || t.phase === "lifting") && !seat.shown) {
    const link = nextLink(net, addr, seat);
    return link ? { kind: "reveal", link } : null;
  }
  if (t.phase === "bidding" && t.turn === seatIndex) {
    const hand = myHand(net, addr, t, seatIndex);
    return hand ? choose(t, hand, rand, style) : null;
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
