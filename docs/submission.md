# DoraHacks submission: Undercup

## Name

Undercup

## One-liner (short description)

Liar's dice on gno.land where nobody sees your dice until the cups come up: hidden hands on a public chain, with no dealer, oracle or server.

## Links

- Live app (Onyx testnet): https://undercup.tameimpala.workers.dev (press "Try a practice game" to play two bots straight away, no wallet)
- Leaderboard: https://onyx.testnets.gno.land/r/nym-undercup001/undercup:leaders
- Realm: https://onyx.testnets.gno.land/r/nym-undercup001/undercup
- Packages: https://onyx.testnets.gno.land/p/nym-undercup001/cup and https://onyx.testnets.gno.land/p/nym-undercup001/liarsdice
- A finished game: https://onyx.testnets.gno.land/r/nym-undercup001/undercup:table/1 (3 players, 14 rounds, 3 GNOT paid out)
- A game signed with Adena, every move a wallet popup: https://onyx.testnets.gno.land/r/nym-undercup001/undercup:table/2
- Repo: https://github.com/ashank-crazy/undercup
- Demo video: (link)

## Description

Every byte a realm stores is public, so games with hidden information (cards, dice, fog of war) normally need a trusted dealer, an oracle or a server holding the hands. Several builds here seal a single choice with commit-reveal: a vote, a number, a word. Undercup goes further: every player at the table holds a private hand, dealt fresh each round from randomness nobody can choose, hidden through the bidding and checked when it is revealed, with no dealer, oracle or server.

**The game.** Liar's dice, tavern rules: everyone shakes dice under a cup, bids on how many dice on the whole table show a face (ones are wild), or calls the last bidder a liar. On a call every cup comes up and the realm counts. Wrong side loses a die; last cup standing takes the GNOT pot.

**How the dice stay hidden.** When you sit down, your browser hashes a random seed 64 times and publishes only the last hash. Links of that chain are revealed one at a time, backwards: anyone can check a link by hashing it, nobody can compute the next one. Your hand each round is rolled from your next, still-secret link and a salt that mixes every player's last revealed link. So only you can see your dice, you can't choose them (the chain was fixed when you sat down), and nobody can steer the salt. When someone calls, everyone reveals that link; the realm re-rolls every hand, counts, and those same links salt the next round. Turn clocks and a public `Nudge` stop anyone from stalling a lost round.

**What's on chain (all Gno):**
- `p/nym-undercup001/cup`: hash chains, salts and unbiased dice rolls. A reusable package for any game with hidden per-player randomness.
- `p/nym-undercup001/liarsdice`: pure bidding rules with wild ones, counting, and the lowest legal raise.
- `r/nym-undercup001/undercup`: tables of 2 to 6 players, GNOT buy-ins and payouts, turn clocks, voided rounds, player stats and a leaderboard, gnoweb pages for every table and round (with the data to verify each hand by hand), and JSON reads for clients. Packed state keeps storage deposits small.

**The web app.** A lobby, a felt table with your hand (computed only in your browser), a bid picker that shows the lowest legal raise and the odds that your bid (or the one you face) is true, and a lifted-cups record that re-verifies every past round in the browser. Sign with Adena, or with a table key funded once from Adena so moves need no popups and your cup lifts itself. Alone? Play bots with their own styles: Brannock is careful, Pip is bold, Old Wren bluffs. A Leaders page reads the realm's leaderboard and gives tavern titles earned from on-chain stats.

**Try it with no wallet.** "Try a practice game" deals you in against two bots in one click. A port of the realm's table runs the same rules in the browser, with the same hash-chained dice and the same checks, and play money. When you're ready, switch to Onyx and play for testnet GNOT.

**Tested.** 24 Gno tests cover the chain/salt/roll vector (pinned and shared with the TypeScript port), every bidding rule, full games, hands staying hidden until the lift, wrong links, refunds, exact buy-ins, clock timeouts in every phase, voided rounds and walk-aways. 5 web tests check the TypeScript port against the same vector and rules, and play whole practice games through the engine. Full games were played on a local gnodev chain and on Onyx, with a table key and with Adena.

## What's next

Mainnet deployment, session keys (gno.land's own session accounts) in place of the table key, and other games on `cup`: a poker-style draw is the next one.
