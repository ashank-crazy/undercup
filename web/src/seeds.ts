// The secret behind your cup. Joining a table publishes the tip of a hash
// chain; the seed that made the chain stays here, in this browser only.
// Each round's hand is rolled from the next link, which nobody else can
// work out until you reveal it.

import type { Network } from "./config";
import { chain, hex, newSeed, roll, unhex } from "./cup";
import type { Seat, Table } from "./gno";

type Saved = { seed: string; made: number };

function storeKey(net: Network, addr: string) {
  return `undercup/seeds/${net.chainId}/${addr}`;
}

function load(net: Network, addr: string): Saved[] {
  try {
    return JSON.parse(localStorage.getItem(storeKey(net, addr)) || "[]");
  } catch {
    return [];
  }
}

/** Makes a fresh seed for a new seat and returns the tip to publish. */
export function newTip(net: Network, addr: string): string {
  const seed = newSeed();
  const list = load(net, addr);
  list.push({ seed: hex(seed), made: Date.now() });
  // Keep the newest 200: enough for any number of open seats.
  localStorage.setItem(storeKey(net, addr), JSON.stringify(list.slice(-200)));
  return hex(chain(seed)[0]);
}

const cache = new Map<string, Uint8Array[]>();

/** The chain behind a seat, found by matching the seat's last shown link. */
export function linksFor(net: Network, addr: string, seat: Seat): Uint8Array[] | null {
  if (!seat.link) return null;
  const ck = `${net.chainId}/${addr}/${seat.link}/${seat.step}`;
  const hit = cache.get(ck);
  if (hit) return hit;
  for (const s of load(net, addr).reverse()) {
    const links = chain(unhex(s.seed));
    if (seat.step < links.length && hex(links[seat.step]) === seat.link) {
      cache.set(ck, links);
      return links;
    }
  }
  return null;
}

/** The link this seat has to reveal next (at the shake or a lift). */
export function nextLink(net: Network, addr: string, seat: Seat): string | null {
  const links = linksFor(net, addr, seat);
  if (!links || seat.step + 1 >= links.length) return null;
  return hex(links[seat.step + 1]);
}

/** Your hand this round, or null if this browser does not hold the seed. */
export function myHand(net: Network, addr: string, t: Table, seatIndex: number): number[] | null {
  const seat = t.seats[seatIndex];
  if (!seat || seat.out || !t.salt || (t.phase !== "bidding" && t.phase !== "lifting")) return null;
  const links = linksFor(net, addr, seat);
  if (!links) return null;
  // Once the cup is lifted the seat already shows this round's link.
  const step = seat.shown ? seat.step : seat.step + 1;
  if (step >= links.length) return null;
  return roll(links[step], unhex(t.salt), seat.dice);
}
