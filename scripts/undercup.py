#!/usr/bin/env python3
"""Drive Undercup tables from the command line with gnokey.

Each player is a gnokey key. Hash-chain seeds are kept in a local JSON file
(next to the keybase by default), so this script can play the same game across
several runs, the way the web client keeps them in the browser.

Examples:
  # a full 3-player game between local keys, with a simple strategy
  python3 scripts/undercup.py demo alice bob cara

  # play as one key until the table ends (useful as a house bot)
  python3 scripts/undercup.py bot dave --table 4

Settings come from flags or the environment:
  UNDERCUP_REMOTE   RPC address        (default 127.0.0.1:26657)
  UNDERCUP_CHAIN    chain id           (default dev)
  UNDERCUP_HOME     gnokey home        (default .dev/gnokey)
  UNDERCUP_PASS     key password       (default devpass)
  UNDERCUP_PKG      realm path         (default gno.land/r/nym-undercup001/undercup)
"""

import argparse
import hashlib
import json
import os
import random
import re
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHAIN_LEN = 64

# --- cup, ported from gno.land/p/nym-undercup001/cup -------------------------


def H(b: bytes) -> bytes:
    return hashlib.sha256(b).digest()


def chain(seed: bytes, n: int = CHAIN_LEN) -> list:
    links = [b""] * (n + 1)
    links[n] = H(seed)
    for i in range(n - 1, -1, -1):
        links[i] = H(links[i + 1])
    return links


def roll(link: bytes, salt: bytes, n: int) -> list:
    dice, counter = [], 0
    while len(dice) < n:
        for b in H(link + salt + counter.to_bytes(4, "big")):
            if b >= 252:
                continue
            dice.append(b % 6 + 1)
            if len(dice) == n:
                break
        counter += 1
    return dice


def count(hands, face):
    return sum(1 for h in hands for d in h if d == face or (d == 1 and face != 1))


# --- gnokey -------------------------------------------------------------------


class Client:
    def __init__(self, a):
        self.remote = a.remote
        self.chain = a.chain
        self.home = a.home
        self.password = a.password
        self.pkg = a.pkg
        self.fee = a.fee
        self.seeds_path = a.seeds or os.path.join(self.home, "..", "seeds.json")
        self.addrs = {}
        self.verbose = a.verbose

    def addr(self, key):
        if key not in self.addrs:
            out = subprocess.run(["gnokey", "list", "-home", self.home], capture_output=True, text=True).stdout
            for line in out.splitlines():
                m = re.search(r"\d+\. (\S+) \(\w+\) - addr: (g1[0-9a-z]+)", line)
                if m:
                    self.addrs[m.group(1)] = m.group(2)
        return self.addrs[key]

    def call(self, key, func, *args, send=0, gas=30_000_000):
        cmd = ["gnokey", "maketx", "call", "-pkgpath", self.pkg, "-func", func]
        for a in args:
            cmd += ["-args", str(a)]
        if send:
            cmd += ["-send", f"{send}ugnot"]
        cmd += [
            "-gas-fee", self.fee, "-gas-wanted", str(gas), "-broadcast",
            "-chainid", self.chain, "-remote", self.remote,
            "-insecure-password-stdin", "-home", self.home, key,
        ]
        r = subprocess.run(cmd, input=self.password + "\n", capture_output=True, text=True)
        out = r.stdout + r.stderr
        if r.returncode != 0 or "OK!" not in out:
            raise RuntimeError(f"{key} {func}{args}: " + out.strip().splitlines()[-1] if out.strip() else "failed")
        m = re.search(r"\((\d+) int\)", out)
        if self.verbose:
            print(f"  tx {key}.{func}{args} ok")
        return int(m.group(1)) if m else None

    def query(self, expr):
        r = subprocess.run(
            ["gnokey", "query", "vm/qeval", "-data", f"{self.pkg}.{expr}", "-remote", self.remote],
            capture_output=True, text=True,
        )
        m = re.search(r'data: \("(.*)" string\)', r.stdout, re.S)
        if not m:
            raise RuntimeError("query failed: " + (r.stdout + r.stderr).strip())
        raw = m.group(1).encode().decode("unicode_escape")
        return json.loads(raw)

    def table(self, tid):
        return self.query(f"TableJSON({tid})")

    # seeds: {"<chain>/<addr>": ["hexseed", ...]}
    def load_seeds(self):
        try:
            with open(self.seeds_path) as f:
                return json.load(f)
        except FileNotFoundError:
            return {}

    def new_seed(self, addr):
        seeds = self.load_seeds()
        seed = os.urandom(32).hex()
        seeds.setdefault(f"{self.chain}/{addr}", []).append(seed)
        os.makedirs(os.path.dirname(os.path.abspath(self.seeds_path)), exist_ok=True)
        with open(self.seeds_path, "w") as f:
            json.dump(seeds, f, indent=1)
        return chain(bytes.fromhex(seed))

    def links_for(self, addr, seat):
        """Find the chain whose link at seat['step'] is the seat's link."""
        for seed in self.load_seeds().get(f"{self.chain}/{addr}", []):
            links = chain(bytes.fromhex(seed))
            if links[seat["step"]].hex() == seat["link"]:
                return links
        raise RuntimeError(f"no stored seed matches {addr}'s seat")


# --- play ---------------------------------------------------------------------


def faces(hand):
    return "".join("⚀⚁⚂⚃⚄⚅"[d - 1] for d in hand)


def choose(t, seat_i, hand, rng):
    """A plain strategy: call when the bid needs more than your own count
    plus a third of the unseen dice; otherwise make the lowest bid on your
    best face (sometimes bluffing on a random face)."""
    total = t["totalDice"]
    unseen = total - len(hand)
    bid = t["bid"]
    if bid["qty"] and bid["qty"] > count([hand], bid["face"]) + unseen / 3 + rng.random():
        return ("call",)
    best = max(range(2, 7), key=lambda f: (count([hand], f), f))
    if rng.random() < 0.2:
        best = rng.randint(2, 6)
    qty = t["lowest"][best]
    if qty == 0:
        return ("call",)
    return ("bid", qty, best)


def step(c, t, keys, rng, quiet=False):
    """Make one move for whichever of keys the table is waiting on.
    Returns False when none of them has anything to do."""
    tid = t["id"]
    seats = t["seats"]
    if t["phase"] in ("shaking", "lifting"):
        for i, s in enumerate(seats):
            k = keys.get(s["player"])
            if k and not s["out"] and not s["shown"]:
                links = c.links_for(s["player"], s)
                c.call(k, "Reveal", tid, links[s["step"] + 1].hex())
                if not quiet:
                    print(f"  seat {i+1} ({k}) reveals")
                return True
        return False
    if t["phase"] == "bidding":
        i = t["turn"]
        s = seats[i]
        k = keys.get(s["player"])
        if not k:
            return False
        links = c.links_for(s["player"], s)
        hand = roll(links[s["step"] + 1], bytes.fromhex(t["salt"]), s["dice"])
        move = choose(t, i, hand, rng)
        if move[0] == "call":
            c.call(k, "Call", tid)
            if not quiet:
                print(f"  seat {i+1} ({k}) holding {faces(hand)} calls {t['bid']['qty']}×{t['bid']['face']} a lie")
        else:
            c.call(k, "Bid", tid, move[1], move[2])
            if not quiet:
                print(f"  seat {i+1} ({k}) holding {faces(hand)} bids {move[1]}×{move[2]}")
        return True
    return False


def report_round(t, seen):
    for r in t["log"][seen:]:
        hands = " | ".join(faces(h) if h else "—" for h in r["hands"])
        if r["loser"] < 0:
            print(f"Round {r['round']}: void ({r['note']})")
        else:
            print(f"Round {r['round']}: {r['bid']['qty']}×{r['bid']['face']} called, there were {r['count']}; "
                  f"{r['note']}, seat {r['loser']+1} loses a die. Hands: {hands}")
    return len(t["log"])


def cmd_demo(c, a):
    keys = {c.addr(k): k for k in a.players}
    host = a.players[0]
    links = c.new_seed(c.addr(host))
    tid = c.call(host, "NewTable", len(a.players), a.dice, a.clock, links[0].hex(), send=a.buyin)
    print(f"Table {tid} opened by {host}, buy-in {a.buyin} ugnot")
    for k in a.players[1:]:
        links = c.new_seed(c.addr(k))
        c.call(k, "Join", tid, links[0].hex(), send=a.buyin)
        print(f"  {k} joins")
    play(c, tid, keys, a)


def play(c, tid, keys, a):
    rng = random.Random(a.rng)
    seen = 0
    idle = 0
    while True:
        t = c.table(tid)
        seen = report_round(t, seen)
        if t["phase"] == "over":
            w = t["winner"]
            if w >= 0:
                print(f"Table {tid} over: seat {w+1} ({keys.get(t['seats'][w]['player'], t['seats'][w]['player'])}) wins {t['buyIn'] * len(t['seats'])} ugnot")
            else:
                print(f"Table {tid} over: {t['note']}")
            return
        if step(c, t, keys, rng):
            idle = 0
            if a.pause:
                time.sleep(a.pause)
            continue
        idle += 1
        if a.nudge and t["deadline"] and t["now"] > t["deadline"]:
            any_key = next(iter(keys.values()))
            c.call(any_key, "Nudge", tid)
            print("  nudged a stalled turn")
            continue
        time.sleep(2 if idle < 30 else 5)


def cmd_bot(c, a):
    keys = {c.addr(k): k for k in a.players}
    play(c, a.table, keys, a)


def cmd_show(c, a):
    print(json.dumps(c.table(a.table), indent=1))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--remote", default=os.environ.get("UNDERCUP_REMOTE", "127.0.0.1:26657"))
    p.add_argument("--chain", default=os.environ.get("UNDERCUP_CHAIN", "dev"))
    p.add_argument("--home", default=os.environ.get("UNDERCUP_HOME", os.path.join(ROOT, ".dev", "gnokey")))
    p.add_argument("--password", default=os.environ.get("UNDERCUP_PASS", "devpass"))
    p.add_argument("--pkg", default=os.environ.get("UNDERCUP_PKG", "gno.land/r/nym-undercup001/undercup"))
    p.add_argument("--fee", default=os.environ.get("UNDERCUP_FEE", "1000000ugnot"))
    p.add_argument("--seeds", default=os.environ.get("UNDERCUP_SEEDS"))
    p.add_argument("--rng", type=int, default=None, help="strategy random seed")
    p.add_argument("--pause", type=float, default=0, help="seconds between moves")
    p.add_argument("--nudge", action="store_true", help="nudge stalled turns")
    p.add_argument("-v", "--verbose", action="store_true")
    sub = p.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("demo", help="open a table for the given keys and play it out")
    d.add_argument("players", nargs="+")
    d.add_argument("--dice", type=int, default=3)
    d.add_argument("--clock", type=int, default=120)
    d.add_argument("--buyin", type=int, default=1_000_000)
    b = sub.add_parser("bot", help="play an existing table as the given keys")
    b.add_argument("players", nargs="+")
    b.add_argument("--table", type=int, required=True)
    s = sub.add_parser("show", help="print a table as JSON")
    s.add_argument("--table", type=int, required=True)
    a = p.parse_args()
    c = Client(a)
    {"demo": cmd_demo, "bot": cmd_bot, "show": cmd_show}[a.cmd](c, a)


if __name__ == "__main__":
    main()
