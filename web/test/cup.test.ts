import { test } from "node:test";
import assert from "node:assert/strict";
import { chain, hex, roll, salt, follows } from "../src/cup.ts";
import { check, count, lowest } from "../src/rules.ts";

const enc = new TextEncoder();

test("matches the vector pinned in the Gno cup package", () => {
  const links = chain(enc.encode("undercup"), 4);
  const s = salt("vector", [links[1]]);
  assert.equal(hex(links[0]), "ada91700c8e2146732027399471638b0837185fbb3e89a5289bcf825ca1def71");
  assert.equal(hex(s), "455f9b43e8581d7dedfe6f46aa7de505f81a824af65060241b4147c01ec169c5");
  assert.deepEqual(roll(links[2], s, 5), [3, 4, 3, 1, 2]);
});

test("links follow each other", () => {
  const links = chain(enc.encode("x"), 5);
  for (let i = 1; i < links.length; i++) assert.ok(follows(links[i], links[i - 1]));
  assert.ok(!follows(links[2], links[0]));
});

test("bid rules agree with the Gno tests", () => {
  assert.equal(check({ qty: 0, face: 0 }, { qty: 2, face: 1 }, 10), "the opening bid cannot be on 1s");
  assert.equal(check({ qty: 5, face: 3 }, { qty: 3, face: 1 }, 10), null);
  assert.notEqual(check({ qty: 5, face: 3 }, { qty: 2, face: 1 }, 10), null);
  assert.equal(check({ qty: 3, face: 1 }, { qty: 7, face: 5 }, 10), null);
  assert.notEqual(check({ qty: 3, face: 1 }, { qty: 6, face: 6 }, 10), null);
  assert.deepEqual(lowest({ qty: 3, face: 4 }, 6), [0, 2, 4, 4, 4, 3, 3]);
  assert.deepEqual(lowest({ qty: 3, face: 1 }, 6), [0, 4, 0, 0, 0, 0, 0]);
  const hands = [[1, 4, 4, 6, 2], [3, 1, 4], []];
  assert.equal(count(hands, 4), 5);
  assert.equal(count(hands, 1), 2);
});
