import { useApp } from "../app";
import { Die, Hand } from "./Dice";

export function How() {
  const { net } = useApp();
  return (
    <article className="how">
      <h1>How Undercup works</h1>

      <section>
        <h2>The game</h2>
        <p>
          Everyone shakes their dice under a cup and looks only at their own. Players take turns bidding on how many dice <em>on the whole table</em> show a
          face: "seven 4s" means at least seven dice under all the cups are 4s. <b>Ones are wild</b>: they count as whatever face is bid.
        </p>
        <ul>
          <li>Each bid must go up: more dice, or the same number on a higher face.</li>
          <li>
            You can switch to bidding 1s with half as many dice, rounded up (seven 4s → four 1s). To switch back off 1s, bid twice as many plus one (four 1s →
            nine of a face).
          </li>
          <li>The opening bid of a round can't be on 1s.</li>
          <li>
            Instead of bidding, call <b>Liar!</b> All cups come up and the dice are counted. If there are at least as many as bid, the caller loses a die;
            otherwise the bidder does.
          </li>
          <li>The loser of a round opens the next one. Lose your last die and you're out. The last cup standing takes the pot.</li>
        </ul>
        <div className="example">
          <Hand dice={[1, 4, 4, 2, 6]} face={4} size={36} />
          <span>Bid on 4s: this hand holds three of them, because the 1 is wild.</span>
        </div>
      </section>

      <section>
        <h2>Why nobody can see your dice</h2>
        <p>
          A blockchain is public, so the dice can't be stored on it, and a server that dealt them would have to be trusted. Undercup uses a hash chain
          instead.
        </p>
        <ol className="steps">
          <li>
            <b>Sit down.</b> Your browser picks a random secret and hashes it 64 times in a row. It publishes only the last hash, the <em>tip</em>. Each
            hash in the chain is the hash of the one after it, so the links can be shown one at a time, backwards, and anyone can check a link by hashing
            it. Nobody can work out the next link from the ones already shown.
          </li>
          <li>
            <b>Shake.</b> Everyone shows their first link. The realm checks each one against its tip and mixes all of them into the round's <em>salt</em>.
          </li>
          <li>
            <b>Look under your cup.</b> Your hand is rolled from <code>sha256(your next link ‖ salt)</code>. Only your browser knows your next link, so
            only you can roll your dice, and they are fixed: everyone at the table already holds the hash they must match.
          </li>
          <li>
            <b>Lift.</b> When someone calls, every player shows that next link. The realm rolls each hand from it, counts, takes a die from the loser, and
            keeps the whole record. The links just shown salt the next round, so nobody knows any hand ahead of time.
          </li>
        </ol>
        <p>
          You can't pick good dice: your links were fixed when you published your tip, before you saw anyone else's. You can't pick a good salt: it mixes
          every player's link. And you can't stall to dodge a lost round: every turn has a clock, and once it runs out anyone can <b>nudge</b> the table,
          which puts out whoever is holding it up.
        </p>
        <p>
          Every finished round on a table page is checked again in your browser: each hand re-rolls from its link, each link hashes to the one before it,
          and each salt comes from the links lifted the round before.
        </p>
      </section>

      <section>
        <h2>Table keys and Adena</h2>
        <p>
          With Adena every move is a wallet popup, including lifting your cup when someone calls. A <b>table key</b> is a key this page makes and keeps in
          your browser: fund it once from Adena or the faucet and your moves go straight to the chain, and your cup lifts by itself. Either way the secret
          behind your dice stays in this browser, so finish a game where you started it.
        </p>
      </section>

      <section>
        <h2>What's on chain</h2>
        <ul className="pkgs">
          <li>
            <a href={`${net.gnoweb}/p/nym-undercup001/cup`} target="_blank" rel="noreferrer">
              <code>p/nym-undercup001/cup</code>
            </a>
            : hash chains, salts and dice rolls. Any game with hidden hands can import it.
          </li>
          <li>
            <a href={`${net.gnoweb}/p/nym-undercup001/liarsdice`} target="_blank" rel="noreferrer">
              <code>p/nym-undercup001/liarsdice</code>
            </a>
            : the bidding rules, counting with wild ones, and the lowest legal raise.
          </li>
          <li>
            <a href={`${net.gnoweb}/r/nym-undercup001/undercup`} target="_blank" rel="noreferrer">
              <code>r/nym-undercup001/undercup</code>
            </a>
            : the tables, the buy-ins and payouts, the clocks, a leaderboard, and pages you can read without this site.
          </li>
        </ul>
        <p className="muted">
          <Die face={1} size={18} /> This page only reads the realm and signs moves. Everything that decides a game happens in the realm.
        </p>
      </section>
    </article>
  );
}
