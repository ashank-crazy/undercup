import { useEffect, useState } from "react";
import { hue, short, useApp } from "../app";
import { botName } from "../bots";
import { gnot } from "../config";
import { getLeaders, getPlayer, type Leader, type PlayerInfo } from "../gno";
import { FIRST_TITLE, TITLES, titlesOf } from "../titles";

function pct(a: number, b: number) {
  return b ? `${Math.round((100 * a) / b)}%` : "–";
}

export function Leaders() {
  const { net, signer, bots, epoch } = useApp();
  const [rows, setRows] = useState<Leader[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [mine, setMine] = useState<PlayerInfo | null>(null);
  const me = signer?.address;

  useEffect(() => {
    let live = true;
    getLeaders(net)
      .then((r) => live && (setRows(r), setErr(null)))
      .catch((e) => live && setErr(String(e?.message ?? e)));
    return () => {
      live = false;
    };
  }, [net, epoch]);

  useEffect(() => {
    let live = true;
    if (!me) return setMine(null);
    getPlayer(net, me)
      .then((p) => live && setMine(p))
      .catch(() => live && setMine(null));
    return () => {
      live = false;
    };
  }, [net, me, epoch]);

  const name = (a: string) => (a === me ? "You" : bots.has(a) ? botName(bots.get(a)!) : short(a));
  const held = new Set(mine ? titlesOf(mine) : []);

  return (
    <article className="leaders">
      <span className="kicker">Ranked by the realm</span>
      <h1>
        The tavern's <em>best liars</em>
      </h1>
      <p className="lede">
        Wins first, then lies caught: the realm's own order, read from its leaderboard{net.id === "practice" ? " (here, your practice tables)" : ` on ${net.name}`}.
        Titles come from each player's record and change nothing in the game.
      </p>

      <div className="leaders-grid">
        <section className="card board-card">
          {err && <p className="muted">Can't read the leaderboard right now.</p>}
          {!err && rows === null && <p className="muted">Reading the realm…</p>}
          {rows && !rows.length && <p className="muted">Nobody has finished a game yet. Be the first name on the wall.</p>}
          {!!rows?.length && (
            <table className="board">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Player</th>
                  <th className="num">Wins</th>
                  <th className="num wide">Games</th>
                  <th className="num">Lies caught</th>
                  <th className="num wide">Caught lying</th>
                  <th className="num wide">Won</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.addr} className={r.addr === me ? "me" : ""}>
                    <td className="rank">{i + 1}</td>
                    <td>
                      <span className="who-cell">
                        <i className="dot" style={{ background: `hsl(${hue(r.addr)} 70% 62%)` }} />
                        <span>{name(r.addr)}</span>
                      </span>
                      <span className="chips">
                        {titlesOf(r).slice(0, 2).map((t) => (
                          <span key={t} className="chip">
                            {t}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td className="num">{r.wins}</td>
                    <td className="num wide">{r.games}</td>
                    <td className="num">
                      {r.callsRight}/{r.calls}
                    </td>
                    <td className="num wide">{r.caught}</td>
                    <td className="num wide">{r.won ? gnot(r.won) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {net.id !== "practice" && (
            <p className="muted small">
              The same table on gnoweb:{" "}
              <a href={`${net.gnoweb}/r/nym-undercup001/undercup:leaders`} target="_blank" rel="noreferrer">
                undercup:leaders
              </a>
              .
            </p>
          )}
        </section>

        <aside className="leaders-side">
          {mine && (
            <section className="card me-card">
              <h2>Your record</h2>
              <dl className="stats">
                <div>
                  <dt>Games</dt>
                  <dd>{mine.games}</dd>
                </div>
                <div>
                  <dt>Wins</dt>
                  <dd>{mine.wins}</dd>
                </div>
                <div>
                  <dt>Calls right</dt>
                  <dd>{pct(mine.callsRight, mine.calls)}</dd>
                </div>
                <div>
                  <dt>Caught lying</dt>
                  <dd>{mine.caught}</dd>
                </div>
              </dl>
              {!mine.games && <p className="muted small">Play a game to get on the wall.</p>}
            </section>
          )}
          <section className="card titles-card">
            <h2>Titles</h2>
            <ul className="titles">
              {[...TITLES, FIRST_TITLE].map((t) => (
                <li key={t.name} className={held.has(t.name) ? "held" : ""}>
                  <b>
                    {held.has(t.name) && <span aria-label="you hold this">✓ </span>}
                    {t.name}
                  </b>
                  <span>{t.how}</span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </article>
  );
}
