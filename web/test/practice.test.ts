// The practice engine is a port of the realm's table (gno/r/undercup/table.gno).
// These tests play whole games through it and check them the way the page
// checks a real table: every hand re-rolls from its revealed link and salt.

import { test } from "node:test";
import assert from "node:assert/strict";
import { chain, hex } from "../src/cup.ts";
import { verifyRounds } from "../src/verify.ts";

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
};
const P = await import("../src/practice.ts");
P.setPracticeLatency(0);

const GNOT = 1_000_000;
const players = ["g1" + "a".repeat(38), "g1" + "b".repeat(38), "g1" + "c".repeat(38)];
const links = players.map((_, i) => chain(new Uint8Array(32).fill(i + 7)));

async function playOut(id: number, pick: (qty: number) => "bid" | "call") {
  for (let step = 0; step < 500; step++) {
    const t = P.practiceTable(id)!;
    if (t.phase === "over") return t;
    if (t.phase === "shaking" || t.phase === "lifting") {
      for (const [i, s] of t.seats.entries()) {
        if (s.out || s.shown) continue;
        await P.practiceCall(s.player, "Reveal", [String(id), hex(links[i][s.step + 1])], 0);
      }
      continue;
    }
    const who = t.seats[t.turn].player;
    if (t.bid!.qty > 0 && pick(t.bid!.qty) === "call") {
      await P.practiceCall(who, "Call", [String(id)], 0);
    } else {
      const face = [6, 5, 4, 3, 2, 1].find((f) => t.lowest![f] > 0)!;
      await P.practiceCall(who, "Bid", [String(id), String(t.lowest![face]), String(face)], 0);
    }
  }
  throw new Error("the game did not end");
}

test("a practice game plays out to one winner, and every round checks out", async () => {
  P.practiceReset();
  await P.practiceCall(players[0], "NewTable", ["3", "2", "60", hex(links[0][0])], GNOT);
  await P.practiceCall(players[1], "Join", ["1", hex(links[1][0])], GNOT);
  await P.practiceCall(players[2], "Join", ["1", hex(links[2][0])], GNOT);
  assert.equal(P.practiceTable(1)!.phase, "shaking", "a full table starts by itself");

  const t = await playOut(1, (qty) => (qty >= 2 ? "call" : "bid"));
  assert.ok(t.winner >= 0);
  assert.equal(t.pot, 0);
  assert.equal(t.note, "last cup standing");
  assert.equal(t.seats.filter((s) => !s.out).length, 1);
  // Six dice and a die lost per round: five rounds to leave one cup.
  assert.equal(t.log!.length, 5);
  for (const c of verifyRounds(t)) {
    assert.equal(c.hands, true);
    assert.notEqual(c.links, false);
    assert.notEqual(c.salt, false);
  }
  const winner = t.seats[t.winner].player;
  assert.equal(P.practiceBalance(winner), P.PRACTICE_PURSE - GNOT + 3 * GNOT);
  assert.equal(P.practicePlayer(winner).wins, 1);
});

test("practice refuses what the realm refuses", async () => {
  P.practiceReset();
  await P.practiceCall(players[0], "NewTable", ["2", "1", "60", hex(links[0][0])], 0);
  await assert.rejects(P.practiceCall(players[1], "Join", ["1", hex(links[1][0])], GNOT), /send exactly the buy-in/);
  await P.practiceCall(players[1], "Join", ["1", hex(links[1][0])], 0);
  await assert.rejects(P.practiceCall(players[0], "Reveal", ["1", hex(links[1][1])], 0), /does not follow your last one/);
  await assert.rejects(P.practiceCall(players[2], "Reveal", ["1", hex(links[2][1])], 0), /not playing at this table/);
  await P.practiceCall(players[0], "Reveal", ["1", hex(links[0][1])], 0);
  await P.practiceCall(players[1], "Reveal", ["1", hex(links[1][1])], 0);
  const t = P.practiceTable(1)!;
  const other = t.seats[1 - t.turn].player;
  await assert.rejects(P.practiceCall(other, "Bid", ["1", "1", "4"], 0), /not your turn/);
  await assert.rejects(P.practiceCall(t.seats[t.turn].player, "Bid", ["1", "1", "1"], 0), /opening bid cannot be on 1s/);
  await assert.rejects(P.practiceCall(t.seats[t.turn].player, "Call", ["1"], 0), /no bid to call/);
});
