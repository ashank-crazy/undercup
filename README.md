# Undercup

**Liar's dice on gno.land, where nobody sees your dice until the cups come up:
not the other players, not the validators, not a server.**

- Play: https://undercup.tameimpala.workers.dev (Onyx testnet), or press
  **Try a practice game** there to play two bots at once, with no wallet
- Realm: [`gno.land/r/nym-undercup001/undercup`](https://onyx.testnets.gno.land/r/nym-undercup001/undercup)
- Packages: [`p/nym-undercup001/cup`](https://onyx.testnets.gno.land/p/nym-undercup001/cup) ·
  [`p/nym-undercup001/liarsdice`](https://onyx.testnets.gno.land/p/nym-undercup001/liarsdice)
- A finished game on Onyx: [table 1](https://onyx.testnets.gno.land/r/nym-undercup001/undercup:table/1),
  three players, 14 rounds, 3 GNOT paid to the winner, every hand checkable
- Signed with Adena: [table 2](https://onyx.testnets.gno.land/r/nym-undercup001/undercup:table/2),
  every move a wallet popup (the bot's funding, the buy-in, shake, bid, lift)

Everything a realm stores is public, so a card or dice game on a chain usually
needs a trusted dealer, an oracle, or a server holding the hands. Undercup
needs none of them. Each player's dice come from a hash chain only their own
browser can extend, and the realm checks every hand when it is revealed.

## Try it in two minutes

1. **No wallet:** open the app and press **Try a practice game**. You're dealt
   in against two bots, Brannock (careful) and Pip (bold). The realm's rules run
   in your browser (`web/src/practice.ts`, a port of `table.gno`), with the
   same hash-chained dice, and every round you lift is re-checked on the page.
2. **On chain:** switch to **Onyx testnet**. Fund the table key from Adena in
   one click (or the faucet), or pick **Adena** to sign every move yourself,
   then press **Play against bots** or send a friend the table link.
3. **Check it:** open a finished game on gnoweb, such as
   [table 1](https://onyx.testnets.gno.land/r/nym-undercup001/undercup:table/1).
   Each round's page lists the links and salt, so you can re-roll every hand
   by hand.
4. **Leaders:** the **Leaders** page reads the realm's own leaderboard
   ([gnoweb](https://onyx.testnets.gno.land/r/nym-undercup001/undercup:leaders))
   and gives tavern titles (Bloodhound, Silver tongue, Brazen…) earned from
   each player's on-chain record.

## The game

Everyone shakes five dice under a cup and looks only at their own. In turn,
players bid on how many dice _on the whole table_ show a face ("seven 4s"), or
call the last bidder a liar.

- **Ones are wild**: they count as whatever face is bid.
- Each bid goes up: more dice, or the same number on a higher face. Onto 1s
  with half as many dice (rounded up); off 1s with twice as many plus one.
  The opening bid can't be on 1s.
- On a call, every cup comes up. If the bid holds the caller loses a die,
  otherwise the bidder does. The loser opens the next round.
- Lose your last die and you're out. **Last cup standing takes the pot.**

Tables take 2 to 6 players, 1 to 5 dice each, a turn clock from 30 seconds to
a week, and an optional GNOT buy-in.

## How the dice stay hidden

```mermaid
sequenceDiagram
    participant A as Alice's browser
    participant R as undercup realm
    participant B as Bob's browser
    Note over A,B: each picks a secret seed and hashes it 64 times
    A->>R: Join(tip = L0)
    B->>R: Join(tip = M0)
    A->>R: Reveal(L1)  (shake)
    B->>R: Reveal(M1)
    Note over R: checks sha256(L1) = L0, sha256(M1) = M0<br/>salt₁ = Salt(label, L1, M1)
    Note over A: hand = Roll(L2, salt₁), only Alice knows L2
    Note over B: hand = Roll(M2, salt₁), only Bob knows M2
    A->>R: Bid(3 × 4s)
    B->>R: Call()
    A->>R: Reveal(L2)  (lift)
    B->>R: Reveal(M2)
    Note over R: checks both links, rolls both hands, counts,<br/>takes a die, salt₂ = Salt(label, L2, M2)
```

1. **Sit down.** The browser picks a random seed, builds a sha256 chain from it
   (`link[i] = sha256(link[i+1])`) and publishes only the tip, `link[0]`.
2. **Shake.** Everyone reveals `link[1]`. The realm checks each one against its
   tip and mixes them all into the round's salt.
3. **Look.** Your hand is `Roll(link[r+1], salt[r])`: sha256 of your next link,
   the salt and a counter, with bytes ≥ 252 skipped so every face is equally
   likely. Only your browser knows `link[r+1]`.
4. **Lift.** On a call, everyone reveals `link[r+1]`. The realm re-rolls every
   hand, counts, and keeps the record. Those same links salt the next round.

Why nobody can cheat:

- **You can't peek.** Seeing `link[r]` tells you nothing about `link[r+1]`
  (that would mean inverting sha256).
- **You can't pick your dice.** Your whole chain was fixed by the tip you
  published when you sat down, before anyone revealed anything.
- **You can't steer the salt.** It mixes every player's link, and each of those
  was fixed when its owner sat down.
- **You can't stall your way out of a lost round.** Every turn has a clock.
  Once it runs out anyone can `Nudge` the table: a player who won't bid, shake
  or lift is put out (their buy-in stays in the pot), and a round with a
  missing hand is void.

Every finished round is checked again in the browser: each hand re-rolls from
its revealed link, each link hashes to the one before it, and each salt comes
from the links lifted the round before. The same record is on the realm's
gnoweb pages, with the inputs to check it by hand.

What the protocol does not stop: players colluding off-chain (as in any online
card game), and a player abandoning a game (the clock and `Nudge` handle that).

### Limits, plainly

- The seeds behind your cups live in the browser you sat down from. Finish a
  game where you started it; another device can watch, not play.
- Bots are run by the page of the player who opened the table, with a simple
  strategy. Close that page and they stop, and the clock puts them out.
- Practice games run only in your browser: they are not on chain and not on
  the leaderboard.
- Deployed realms can't be changed, so the gnoweb pages keep two small
  wording slips ("There were 1", and "free" for zero GNOT won).
- Testnet only: GNOT on Onyx has no value.

## What's in the repo

```
gno/p/cup/         hash chains, salts and dice rolls: any hidden-hand game can import it
gno/p/liarsdice/   bidding rules, counting with wild ones, the lowest legal raise
gno/r/undercup/    the realm: tables, buy-ins and payouts, clocks, stats, gnoweb pages, JSON for clients
web/               React client: lobby, table, leaderboard, Adena or in-browser key, bots,
                   and a practice engine that runs the realm's rules with no chain
scripts/           a gnokey driver that plays full games from the shell, and the deploy script
```

### The realm

| Function | Who | What |
| --- | --- | --- |
| `NewTable(seats, dice, turnSecs, tip)` | anyone, sending the buy-in | opens a table and seats you |
| `Join(id, tip)` | anyone, sending the exact buy-in | takes a seat; a full table starts |
| `Leave(id)` | seated, before the start | refunds the buy-in |
| `Start(id)` | seated, 2+ players | starts early |
| `Reveal(id, link)` | seated | shakes (first reveal) or lifts your cup |
| `Bid(id, qty, face)` / `Call(id)` | whoever's turn it is | |
| `Nudge(id)` | anyone, after the clock runs out | puts out whoever is holding the table up |

Reads: `TableJSON(id)`, `LobbyJSON()`, `PlayerJSON(addr)`, `GetStats(addr)`,
and `Render` pages for the lobby, each table, each round (with its
verification data), the rules and a leaderboard.

Payment calls require a direct user call (`IsUserCall`) and check
`OriginSend` against the buy-in; payouts go through the realm banker. State
is packed into strings and ints to keep storage deposits low (a bid adds
about 40 bytes; a settled round about 1.7 KB).

### Reusing `cup`

```go
import "gno.land/p/nym-undercup001/cup"

tip, err := cup.Decode(tipHex)                 // store at join
ok := cup.Follows(link, last)                  // check each reveal
salt := cup.Salt("gno.land/r/you/game:42:1", links)
hand := cup.Roll(nextLink, salt, 5)            // []int, 1 to 6
```

Anything with hidden per-player randomness fits: poker-style draws, battleship
boards, fog-of-war, sealed-bid auctions with random tie-breaks.

### The web client

- **Table key** (default): a key the page makes and keeps in localStorage.
  Fund it once (from Adena in one click, or the faucet) and moves go straight
  to the chain, with no popups; your cup lifts itself when someone calls.
- **Adena**: every move, including lifting your cup, is a wallet popup. After
  each approval the page also watches your account's sequence on chain, so a
  move that has landed never leaves the page waiting on the wallet.
- **Practice, no wallet**: the network menu's **Practice** runs the realm's
  table in the browser with play money. Same calls, same JSON, same dice and
  the same checks; nothing is sent to a chain, and the record stays in the
  browser.
- **Bots**: open a table with up to five. They play as a crew of regulars
  with their own styles: Brannock (careful), Pip (bold), Old Wren (sly), Moss
  (steady) and Tilly (reckless). Each bot only ever sees its own cup. On
  Onyx the page funds them from your key and can send their GNOT back.
- **Leaders**: the realm's leaderboard with tavern titles earned from
  on-chain stats, and your own record.
- **Your turn**: the tab title says so, and a soft knock sounds if the tab is
  out of sight.
- Odds on the bid you're about to make and on the bid you're facing, from
  what you can see.

The seeds behind your cups live in the browser you joined from, so finish a
game where you started it.

## Run it locally

Needs Go and Node 20+. Install `gno`, `gnodev` and `gnokey` from a clone of
[gnolang/gno](https://github.com/gnolang/gno):

```bash
git clone https://github.com/gnolang/gno && make -C gno install
```

```bash
cd gno && gno test ./...
```

```bash
cd web && npm test
```

24 Gno tests (the shared chain/salt/roll vector, every bidding rule, full
games, clocks in every phase, refunds, voided rounds) and 5 web tests: the
TypeScript port against the same vector and rules, and whole practice games
played through the engine, then checked the way the page checks a real table.

```bash
gnodev local -C gno -empty-blocks
```

```bash
cd web && npm install && npm run dev
```

Open http://localhost:5173, pick **Local gnodev**, use **Dev top-up** in the
account menu, and play the bots. gnoweb is at http://localhost:8888.

`scripts/undercup.py demo alice bob cara` plays a full game from the shell
with gnokey keys (see the script's help for the keys and flags).

## Deploy

```bash
scripts/deploy.sh <gnokey-key-name>
```

It registers the free `nym-undercup001` namespace for the key on Onyx
(`r/sys/namereg/v0`), then uploads the two packages and the realm. The key
needs testnet GNOT from https://faucet.gno.land.

The web client is static files on Cloudflare Workers:

```bash
cd web && npm run deploy
```

## Costs on Onyx

At 1 ugnot per 1000 gas and 100 ugnot per stored byte:

| Move | Gas (6 seats) | Typical cost |
| --- | --- | --- |
| Bid / Call | under 10M | 0.02 GNOT |
| Reveal that settles a round | 12.5M | 0.02 GNOT + about 0.17 GNOT deposit for the round record |
| Join (first game) | up to 14.2M | 0.02 GNOT + about 0.6 GNOT deposit (seat and player stats) |

A three-player game of five dice each costs a few GNOT in all, mostly storage
deposits.

## License

MIT
