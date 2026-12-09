// Reads from the chain: plain JSON-RPC abci_query calls, no wallet needed.

import { PKG, type Network } from "./config";
import { practiceBalance, practiceLobby, practicePlayer, practiceSequence, practiceStats, practiceTable } from "./practice";

export type Seat = {
  player: string;
  dice: number;
  link: string | null;
  step: number;
  shown: boolean;
  out: boolean;
  why: string;
};

export type BidEntry = { seat: number; qty: number; face: number };

export type RoundLog = {
  round: number;
  salt: string | null;
  bid: { qty: number; face: number };
  bidder: number;
  caller: number;
  count: number;
  loser: number;
  note: string;
  bids: BidEntry[];
  hands: (number[] | null)[];
  links: (string | null)[];
};

export type Phase = "seating" | "shaking" | "bidding" | "lifting" | "over";

export type Table = {
  id: number;
  phase: Phase;
  host: string;
  buyIn: number;
  maxSeats: number;
  startDice: number;
  turnSecs: number;
  round: number;
  pot: number;
  totalDice: number;
  turn: number;
  winner: number;
  deadline: number;
  created: number;
  ended: number;
  now: number;
  note: string;
  rounds: number;
  seats: Seat[];
  // Only in the full view (TableJSON):
  salt?: string | null;
  label?: string;
  bid?: { qty: number; face: number };
  bidder?: number;
  caller?: number;
  bids?: BidEntry[];
  lowest?: number[];
  log?: RoundLog[];
};

export type Lobby = { now: number; live: Table[]; done: Table[] };

export type PlayerInfo = {
  games: number;
  wins: number;
  bids: number;
  calls: number;
  callsRight: number;
  caught: number;
  won: number;
  tables: number[];
};

function b64(s: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(s)));
}

function unb64(s: string): string {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function abci(net: Network, path: string, data: string): Promise<string> {
  const res = await fetch(net.rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "abci_query", params: { path, data: b64(data) } }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`${net.name} answered ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(body.error.message ?? "rpc error");
  const base = body.result?.response?.ResponseBase;
  if (base?.Error) throw new Error(base.Log || "query failed");
  return base?.Data ? unb64(base.Data) : "";
}

/** Evaluates a call on the realm and returns the string it returns. */
async function evalString(net: Network, expr: string): Promise<string> {
  const out = JSON.parse(await abci(net, "vm/qeval_json", `${PKG}.${expr}`));
  const v = out?.results?.[0]?.V?.value;
  if (typeof v !== "string") throw new Error("unexpected answer from the realm");
  return v;
}

export async function getTable(net: Network, id: number): Promise<Table | null> {
  if (net.id === "practice") return practiceTable(id | 0);
  return JSON.parse(await evalString(net, `TableJSON(${id | 0})`));
}

export async function getLobby(net: Network): Promise<Lobby> {
  if (net.id === "practice") return practiceLobby();
  return JSON.parse(await evalString(net, "LobbyJSON()"));
}

export async function getPlayer(net: Network, addr: string): Promise<PlayerInfo> {
  if (!/^g1[0-9a-z]{38}$/.test(addr)) throw new Error("bad address");
  if (net.id === "practice") return practicePlayer(addr);
  return JSON.parse(await evalString(net, `PlayerJSON(address("${addr}"))`));
}

export type Leader = {
  addr: string;
  wins: number;
  games: number;
  bids: number;
  calls: number;
  callsRight: number;
  caught: number;
  won: number;
};

/** The realm's order: wins, then lies caught, then address. */
export function rankLeaders(rows: Leader[]): Leader[] {
  return [...rows].sort((a, b) => b.wins - a.wins || b.callsRight - a.callsRight || (a.addr < b.addr ? -1 : a.addr > b.addr ? 1 : 0));
}

function parseGnot(s: string): number {
  const m = /([\d.]+) GNOT/.exec(s);
  return m ? Math.round(Number(m[1]) * 1_000_000) : 0;
}

/**
 * The top 25 players, read from the realm's own leaderboard page
 * (Render(":leaders")), so the order is the realm's, not the page's.
 */
export async function getLeaders(net: Network): Promise<Leader[]> {
  if (net.id === "practice") return rankLeaders(practiceStats().map(({ addr, st }) => ({ addr, ...st }))).slice(0, 25);
  const md = await abci(net, "vm/qrender", `${PKG}:leaders`);
  const rows: Leader[] = [];
  const row = /^\| \d+ \| \[[^\]]*\]\(\/u\/(g1[0-9a-z]{38})\) \| (\d+) \| (\d+) \| (\d+)\/(\d+) \| (\d+) \| (\d+) \| ([^|]+) \|$/;
  for (const line of md.split("\n")) {
    const m = row.exec(line.trim());
    if (m) rows.push({ addr: m[1], wins: +m[2], games: +m[3], callsRight: +m[4], calls: +m[5], caught: +m[6], bids: +m[7], won: parseGnot(m[8]) });
  }
  return rows;
}

/** The account's ugnot balance (0 for an account the chain has never seen). */
export async function getBalance(net: Network, addr: string): Promise<number> {
  if (net.id === "practice") return practiceBalance(addr);
  const raw = await abci(net, `bank/balances/${addr}`, "");
  const s = raw ? JSON.parse(raw) : "";
  const m = /(\d+)ugnot/.exec(s);
  return m ? Number(m[1]) : 0;
}

/** How many transactions the chain has taken from this account. */
export async function getSequence(net: Network, addr: string): Promise<number> {
  if (net.id === "practice") return practiceSequence(addr);
  const raw = await abci(net, `auth/accounts/${addr}`, "");
  return Number((raw ? JSON.parse(raw) : null)?.BaseAccount?.sequence ?? 0);
}

export async function realmDeployed(net: Network): Promise<boolean> {
  try {
    await getLobby(net);
    return true;
  } catch {
    return false;
  }
}
