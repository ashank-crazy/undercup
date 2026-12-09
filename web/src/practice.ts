// Practice: the realm's rules, run in this browser, so anyone can play a
// whole game with no wallet and no GNOT. It takes the same calls as
// r/nym-undercup001/undercup (NewTable, Join, Bid, Call, Reveal, ...) and
// answers the same reads (TableJSON, LobbyJSON, PlayerJSON, balances), ported
// from gno/r/undercup/table.gno. The dice still come from hash chains and
// salts exactly as on chain, so a practice table checks out the same way.
// Nothing here touches a chain; the state lives in localStorage.

import { UGNOT } from "./config.ts";
import { follows, roll, salt as makeSalt, hex, unhex } from "./cup.ts";
import type { BidEntry, Lobby, Phase, PlayerInfo, Table } from "./gno.ts";
import { check, count, lowest } from "./rules.ts";

/** Play money each address starts with, and what a refill tops it back up to. */
export const PRACTICE_PURSE = 50 * UGNOT;

const In = 0;
const LostDice = 1;
const ClockBid = 2;
const NeverShook = 3;
const NeverLifted = 4;
const OUT_TEXT = ["", "lost the last die", "ran out the clock", "never shook the cup", "never lifted the cup"];

const BidHeld = 0;
const BidLied = 1;
const VoidClockBid = 2;
const VoidNoLift = 3;
const RESULT_TEXT = ["the bid held", "the bid was a lie", "void: a player ran out the clock while bidding", "void: a player never lifted the cup"];

const LastCup = 1;
const EveryoneLeft = 2;
const EveryoneAway = 3;
const END_TEXT = ["", "last cup standing", "everyone left before the game started", "everyone walked away; the pot was split"];

type Seat = { player: string; dice: number; link: string; step: number; shown: boolean; out: number };

type Log = {
  round: number;
  salt: string;
  bids: BidEntry[];
  bidQty: number;
  bidFace: number;
  bidder: number;
  caller: number;
  links: (string | null)[];
  hands: (number[] | null)[];
  count: number;
  loser: number;
  result: number;
};

type T = {
  id: number;
  host: string;
  buyIn: number;
  maxSeats: number;
  startDice: number;
  turnSecs: number;
  seats: Seat[];
  phase: Phase;
  round: number;
  salt: string;
  bidQty: number;
  bidFace: number;
  bidder: number;
  turn: number;
  caller: number;
  bids: BidEntry[];
  deadline: number;
  pot: number;
  winner: number;
  rounds: Log[];
  created: number;
  ended: number;
  end: number;
};

type Stats = { games: number; wins: number; bids: number; calls: number; callsRight: number; caught: number; won: number };

type State = { lastId: number; tables: T[]; stats: Record<string, Stats>; bank: Record<string, number>; seq: Record<string, number> };

const KEY = "undercup/practice/v1";

function load(): State {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s && Array.isArray(s.tables)) return s;
  } catch {
    // start over
  }
  return { lastId: 0, tables: [], stats: {}, bank: {}, seq: {} };
}

function save(s: State) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

const now = () => Math.floor(Date.now() / 1000);

function fail(msg: string): never {
  throw new Error(`undercup: ${msg}`);
}

function statsOf(s: State, addr: string): Stats {
  return (s.stats[addr] ??= { games: 0, wins: 0, bids: 0, calls: 0, callsRight: 0, caught: 0, won: 0 });
}

function balanceOf(s: State, addr: string): number {
  return (s.bank[addr] ??= PRACTICE_PURSE);
}

function credit(s: State, addr: string, amt: number) {
  s.bank[addr] = balanceOf(s, addr) + amt;
}

function mustTable(s: State, id: number): T {
  return s.tables.find((t) => t.id === id) ?? fail("no such table");
}

function mustLink(h: string): string {
  if (!/^[0-9a-f]{64}$/.test(h)) fail("a link is 32 bytes of hex");
  return h;
}

// ---- the table, as in table.gno ----

const isIn = (st: Seat) => st.out === In;
const seatOf = (t: T, p: string) => t.seats.findIndex((st) => st.player === p);
const inHand = (t: T) => t.seats.flatMap((st, i) => (isIn(st) ? [i] : []));
const totalDice = (t: T) => t.seats.reduce((n, st) => n + (isIn(st) ? st.dice : 0), 0);
const label = (t: T, round: number) => `undercup:${t.id}:${round}`;

function next(t: T, from: number): number {
  const n = t.seats.length;
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    if (isIn(t.seats[i])) return i;
  }
  return from;
}

function startClock(t: T, at: number) {
  t.deadline = at + t.turnSecs;
}

function sit(t: T, player: string, tip: string) {
  t.seats.push({ player, dice: t.startDice, link: tip, step: 0, shown: false, out: In });
  t.pot += t.buyIn;
}

function start(s: State, t: T, player: string, at: number) {
  if (t.phase !== "seating") fail("not now: the table is in another phase");
  if (seatOf(t, player) < 0) fail("you are not playing at this table");
  if (t.seats.length < 2) fail("at least 2 players are needed to start");
  t.phase = "shaking";
  startClock(t, at);
  for (const st of t.seats) statsOf(s, st.player).games++;
}

function shownLinks(t: T): Uint8Array[] {
  const links: Uint8Array[] = [];
  for (const st of t.seats)
    if (st.shown) {
      links.push(unhex(st.link));
      st.shown = false;
    }
  return links;
}

function newRound(t: T, at: number) {
  t.phase = "bidding";
  t.bidQty = 0;
  t.bidFace = 0;
  t.bidder = -1;
  t.caller = -1;
  t.bids = [];
  startClock(t, at);
}

function settleShake(t: T, at: number) {
  t.round = 1;
  const salt = makeSalt(label(t, 1), shownLinks(t));
  t.salt = hex(salt);
  const ins = inHand(t);
  t.turn = ins[salt[0] % ins.length];
  newRound(t, at);
}

function liftLog(t: T): { log: Log; shown: number[][] } {
  const log: Log = {
    round: t.round,
    salt: t.salt,
    bids: t.bids,
    bidQty: t.bidQty,
    bidFace: t.bidFace,
    bidder: t.bidder,
    caller: t.caller,
    links: [],
    hands: [],
    count: 0,
    loser: -1,
    result: VoidNoLift,
  };
  const shown: number[][] = [];
  for (const st of t.seats) {
    if (!st.shown) {
      log.links.push(null);
      log.hands.push(null);
      continue;
    }
    const hand = roll(unhex(st.link), unhex(t.salt), st.dice);
    log.links.push(st.link);
    log.hands.push(hand);
    shown.push(hand);
  }
  return { log, shown };
}

function finish(s: State, t: T, winner: number, at: number) {
  t.phase = "over";
  t.winner = winner;
  t.ended = at;
  t.end = LastCup;
  const st = statsOf(s, t.seats[winner].player);
  st.wins++;
  if (t.pot === 0) return;
  st.won += t.pot;
  credit(s, t.seats[winner].player, t.pot);
  t.pot = 0;
}

function afterLift(s: State, t: T, from: number, at: number) {
  const links = shownLinks(t);
  const ins = inHand(t);
  if (ins.length === 0) return;
  if (ins.length === 1) return finish(s, t, ins[0], at);
  t.round++;
  t.salt = hex(makeSalt(label(t, t.round), links));
  if (!isIn(t.seats[from])) from = next(t, from);
  t.turn = from;
  newRound(t, at);
}

function settleLift(s: State, t: T, at: number) {
  const { log, shown } = liftLog(t);
  log.count = count(shown, t.bidFace);
  if (log.count >= t.bidQty) {
    log.loser = t.caller;
    log.result = BidHeld;
  } else {
    log.loser = t.bidder;
    log.result = BidLied;
    statsOf(s, t.seats[t.caller].player).callsRight++;
    statsOf(s, t.seats[t.bidder].player).caught++;
  }
  const loser = t.seats[log.loser];
  loser.dice--;
  if (loser.dice === 0) loser.out = LostDice;
  t.rounds.push(log);
  afterLift(s, t, log.loser, at);
}

function split(s: State, t: T, seats: number[], at: number) {
  t.phase = "over";
  t.ended = at;
  t.end = EveryoneAway;
  if (t.pot === 0 || !seats.length) return;
  const share = Math.floor(t.pot / seats.length);
  const rest = t.pot - share * seats.length;
  seats.forEach((i, k) => credit(s, t.seats[i].player, share + (k === 0 ? rest : 0)));
  t.pot = 0;
}

function nudge(s: State, t: T, at: number) {
  if (t.phase === "seating" || t.phase === "over") fail("the game has not started");
  if (at <= t.deadline) fail("nobody has run out the clock yet");
  if (t.phase === "bidding") {
    const late = t.turn;
    t.seats[late].out = ClockBid;
    t.rounds.push({
      round: t.round,
      salt: t.salt,
      bids: t.bids,
      bidQty: t.bidQty,
      bidFace: t.bidFace,
      bidder: t.bidder,
      caller: -1,
      links: t.seats.map(() => null),
      hands: t.seats.map(() => null),
      count: 0,
      loser: -1,
      result: VoidClockBid,
    });
    const ins = inHand(t);
    if (ins.length === 1) return finish(s, t, ins[0], at);
    t.turn = next(t, late);
    return newRound(t, at);
  }
  const waitedFor = inHand(t);
  for (const i of waitedFor) {
    const st = t.seats[i];
    if (!st.shown) st.out = t.phase === "shaking" ? NeverShook : NeverLifted;
  }
  const ins = inHand(t);
  if (ins.length === 0) return split(s, t, waitedFor, at);
  if (t.phase === "shaking") {
    if (ins.length === 1) {
      shownLinks(t);
      return finish(s, t, ins[0], at);
    }
    return settleShake(t, at);
  }
  const { log } = liftLog(t);
  log.result = VoidNoLift;
  t.rounds.push(log);
  afterLift(s, t, t.caller, at);
}

// ---- calls, as in undercup.gno ----

function apply(s: State, caller: string, func: string, args: string[], send: number): void {
  const at = now();
  const noCoins = () => send > 0 && fail("this call takes no coins");
  const num = (i: number) => {
    const v = Number(args[i]);
    if (!Number.isInteger(v)) fail(`argument ${i + 1} must be a whole number`);
    return v;
  };
  switch (func) {
    case "NewTable": {
      const [seats, dice, turnSecs] = [num(0), num(1), num(2)];
      const tip = mustLink(args[3]);
      if (seats < 2 || seats > 6) fail("seats must be 2 to 6");
      if (dice < 1 || dice > 5) fail("dice per player must be 1 to 5");
      if (turnSecs < 30 || turnSecs > 7 * 86400) fail("turn time must be 30 seconds to 7 days");
      const t: T = {
        id: s.lastId + 1,
        host: caller,
        buyIn: send,
        maxSeats: seats,
        startDice: dice,
        turnSecs,
        seats: [],
        phase: "seating",
        round: 0,
        salt: "",
        bidQty: 0,
        bidFace: 0,
        bidder: -1,
        turn: 0,
        caller: -1,
        bids: [],
        deadline: 0,
        pot: 0,
        winner: -1,
        rounds: [],
        created: at,
        ended: 0,
        end: 0,
      };
      sit(t, caller, tip);
      s.lastId++;
      s.tables.push(t);
      return;
    }
    case "Join": {
      const t = mustTable(s, num(0));
      if (send !== t.buyIn) fail("send exactly the buy-in, in ugnot");
      if (t.phase !== "seating") fail("not now: the table is in another phase");
      if (seatOf(t, caller) >= 0) fail("you already have a seat here");
      if (t.seats.length >= t.maxSeats) fail("the table is full");
      sit(t, caller, mustLink(args[1]));
      if (t.seats.length === t.maxSeats) start(s, t, caller, at);
      return;
    }
    case "Leave": {
      noCoins();
      const t = mustTable(s, num(0));
      if (t.phase !== "seating") fail("not now: the table is in another phase");
      const i = seatOf(t, caller);
      if (i < 0) fail("you are not playing at this table");
      t.seats.splice(i, 1);
      t.pot -= t.buyIn;
      credit(s, caller, t.buyIn);
      if (!t.seats.length) {
        t.phase = "over";
        t.ended = at;
        t.end = EveryoneLeft;
      }
      return;
    }
    case "Start": {
      noCoins();
      return start(s, mustTable(s, num(0)), caller, at);
    }
    case "Reveal": {
      noCoins();
      const t = mustTable(s, num(0));
      const link = mustLink(args[1]);
      if (t.phase !== "shaking" && t.phase !== "lifting") fail("not now: the table is in another phase");
      const i = seatOf(t, caller);
      if (i < 0) fail("you are not playing at this table");
      const st = t.seats[i];
      if (!isIn(st)) fail("you are out of this game");
      if (st.shown) fail("you already lifted your cup this round");
      if (!follows(unhex(link), unhex(st.link))) fail("that link does not follow your last one");
      st.link = link;
      st.step++;
      st.shown = true;
      if (inHand(t).some((j) => !t.seats[j].shown)) return;
      return t.phase === "shaking" ? settleShake(t, at) : settleLift(s, t, at);
    }
    case "Bid": {
      noCoins();
      const t = mustTable(s, num(0));
      const [qty, face] = [num(1), num(2)];
      if (t.phase !== "bidding") fail("not now: the table is in another phase");
      const i = seatOf(t, caller);
      if (i < 0) fail("you are not playing at this table");
      if (i !== t.turn) fail("it is not your turn");
      const why = check({ qty: t.bidQty, face: t.bidFace }, { qty, face }, totalDice(t));
      if (why) fail(why);
      t.bidQty = qty;
      t.bidFace = face;
      t.bidder = i;
      t.bids = [...t.bids, { seat: i, qty, face }];
      t.turn = next(t, i);
      startClock(t, at);
      statsOf(s, caller).bids++;
      return;
    }
    case "Call": {
      noCoins();
      const t = mustTable(s, num(0));
      if (t.phase !== "bidding") fail("not now: the table is in another phase");
      const i = seatOf(t, caller);
      if (i < 0) fail("you are not playing at this table");
      if (i !== t.turn) fail("it is not your turn");
      if (t.bidder < 0) fail("there is no bid to call yet");
      t.caller = i;
      t.phase = "lifting";
      startClock(t, at);
      statsOf(s, caller).calls++;
      return;
    }
    case "Nudge": {
      noCoins();
      return nudge(s, mustTable(s, num(0)), at);
    }
  }
  fail(`no function ${func}`);
}

// A move takes a moment, as it would on a chain, so the table reads naturally.
let latency = 250;
const settle = () => new Promise((r) => setTimeout(r, latency ? latency + Math.random() * latency : 0));

/** Sets how long a practice move takes, in ms (the tests use 0). */
export function setPracticeLatency(ms: number) {
  latency = ms;
}

/** Runs a realm call for caller. The coins in send leave the caller's purse. */
export async function practiceCall(caller: string, func: string, args: string[], send: number): Promise<void> {
  await settle();
  const s = load();
  if (send > 0) {
    if (balanceOf(s, caller) < send) fail("not enough GNOT in this account");
    s.bank[caller] -= send;
  }
  apply(s, caller, func, args, send);
  s.seq[caller] = (s.seq[caller] ?? 0) + 1;
  save(s);
}

export async function practicePay(from: string, outs: { to: string; ugnot: number }[]): Promise<void> {
  await settle();
  const s = load();
  const total = outs.reduce((n, o) => n + Math.max(0, o.ugnot), 0);
  if (balanceOf(s, from) < total) fail("not enough GNOT in this account");
  for (const o of outs)
    if (o.ugnot > 0) {
      s.bank[from] -= o.ugnot;
      credit(s, o.to, o.ugnot);
    }
  s.seq[from] = (s.seq[from] ?? 0) + 1;
  save(s);
}

/** Tops an address back up to the starting purse. */
export function practiceRefill(addr: string) {
  const s = load();
  s.bank[addr] = Math.max(balanceOf(s, addr), PRACTICE_PURSE);
  save(s);
}

/** Wipes every practice table, record and purse. */
export function practiceReset() {
  localStorage.removeItem(KEY);
}

// ---- reads, in the shapes json.gno writes ----

function view(t: T): Table {
  return {
    id: t.id,
    phase: t.phase,
    host: t.host,
    buyIn: t.buyIn,
    maxSeats: t.maxSeats,
    startDice: t.startDice,
    turnSecs: t.turnSecs,
    round: t.round,
    pot: t.pot,
    totalDice: totalDice(t),
    turn: t.turn,
    winner: t.winner,
    deadline: t.deadline,
    created: t.created,
    ended: t.ended,
    now: now(),
    note: END_TEXT[t.end] ?? "",
    rounds: t.rounds.length,
    seats: t.seats.map((st) => ({
      player: st.player,
      dice: st.dice,
      link: st.link || null,
      step: st.step,
      shown: st.shown,
      out: !isIn(st),
      why: OUT_TEXT[st.out] ?? "",
    })),
    salt: t.salt || null,
    label: label(t, t.round),
    bid: { qty: t.bidQty, face: t.bidFace },
    bidder: t.bidder,
    caller: t.caller,
    bids: t.bids,
    lowest: lowest({ qty: t.bidQty, face: t.bidFace }, totalDice(t)),
    log: t.rounds.map((r) => ({
      round: r.round,
      salt: r.salt || null,
      bid: { qty: r.bidQty, face: r.bidFace },
      bidder: r.bidder,
      caller: r.caller,
      count: r.count,
      loser: r.loser,
      note: RESULT_TEXT[r.result] ?? "",
      bids: r.bids,
      hands: r.hands,
      links: r.links,
    })),
  };
}

export function practiceTable(id: number): Table | null {
  const t = load().tables.find((x) => x.id === id);
  return t ? view(t) : null;
}

export function practiceLobby(): Lobby {
  const s = load();
  const done = s.tables.filter((t) => t.phase === "over").reverse().slice(0, 20);
  return { now: now(), live: s.tables.filter((t) => t.phase !== "over").map(view), done: done.map(view) };
}

export function practicePlayer(addr: string): PlayerInfo {
  const s = load();
  const st = s.stats[addr] ?? { games: 0, wins: 0, bids: 0, calls: 0, callsRight: 0, caught: 0, won: 0 };
  return { ...st, tables: s.tables.filter((t) => t.phase !== "over" && seatOf(t, addr) >= 0).map((t) => t.id) };
}

export function practiceBalance(addr: string): number {
  return load().bank[addr] ?? PRACTICE_PURSE;
}

export function practiceSequence(addr: string): number {
  return load().seq[addr] ?? 0;
}

export function practiceStats(): { addr: string; st: Stats }[] {
  return Object.entries(load().stats).map(([addr, st]) => ({ addr, st }));
}
