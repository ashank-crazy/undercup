import { useEffect, useState } from "react";
import { go, hue, onQuickPractice, short, startPractice, takeQuickPractice, useApp } from "../app";
import { botName, bots as makeBots, seatBots, topUps } from "../bots";
import { GAS_FEE, UGNOT, gnot } from "../config";
import { getLobby, getPlayer, type Lobby as LobbyData, type Table } from "../gno";
import { newTip } from "../seeds";
import type { KeySigner } from "../wallet";

const CLOCKS: [number, string][] = [
  [30, "30s"],
  [60, "1m"],
  [120, "2m"],
  [300, "5m"],
  [3600, "1h"],
  [86400, "1d"],
];

export function clockText(secs: number): string {
  if (secs < 60) return `${secs}s`;
  if (secs < 3600) return `${Math.round(secs / 60)}m`;
  if (secs < 86400) return `${Math.round(secs / 3600)}h`;
  return `${Math.round(secs / 86400)}d`;
}

function NewTable({ onOpened }: { onOpened(id: number): void }) {
  const { net, signer, run, busy, balance, refreshBots } = useApp();
  const [seats, setSeats] = useState(3);
  const [dice, setDice] = useState(5);
  const [clock, setClock] = useState(120);
  const [buyIn, setBuyIn] = useState("0");
  const [botCount, setBotCount] = useState(2);
  const bots = Math.min(botCount, seats - 1);
  const buyInU = Math.round((Number(buyIn) || 0) * UGNOT);
  const bad = !(Number(buyIn) >= 0) || buyInU > 1_000_000 * UGNOT;

  // "Try a practice game": deal you in against two bots as soon as the practice key is ready.
  const [asked, setAsked] = useState(0);
  useEffect(() => onQuickPractice(() => setAsked((n) => n + 1)), []);
  const practiceKey = net.id === "practice" && signer?.kind === "key" && (signer as KeySigner).practice;
  useEffect(() => {
    if (!practiceKey || busy || !takeQuickPractice()) return;
    openWith({ seats: 3, dice: 3, clock: 120, buyInU: UGNOT, bots: 2 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practiceKey, asked, busy]);

  type Opts = { seats: number; dice: number; clock: number; buyInU: number; bots: number };
  const open = () => openWith({ seats, dice, clock, buyInU, bots });
  const openWith = ({ seats, dice, clock, buyInU, bots }: Opts) =>
    run(
      bots ? "Setting up a practice table…" : "Opening a table…",
      async () => {
        if (!signer) throw new Error("choose who you play as first");
        const list = bots ? await makeBots(net, bots) : [];
        const outs = await topUps(net, list, buyInU);
        // Buy-in, bot top-ups, fees, and about 0.7 GNOT of storage deposit for the new table.
        const need = buyInU + outs.reduce((a, o) => a + o.ugnot, 0) + GAS_FEE * (2 + outs.length) + UGNOT;
        if (balance !== null && balance < need) throw new Error(`this needs about ${gnot(need)}, and you have ${gnot(balance)}`);
        if (outs.length) await signer.pay(outs);
        await signer.call("NewTable", [String(seats), String(dice), String(clock), newTip(net, signer.address)], buyInU);
        const mine = (await getPlayer(net, signer.address)).tables;
        const id = Math.max(...mine);
        if (!Number.isFinite(id)) throw new Error("the table opened, but I could not find it: look in the lobby");
        if (list.length) {
          await refreshBots();
          try {
            await seatBots(net, list, id, buyInU);
          } catch (e) {
            // The table is open: go there, where a bot can be seated again.
            onOpened(id);
            throw e;
          }
        }
        onOpened(id);
      },
      bots ? "Practice table ready" : "Table open: share the link",
    );

  return (
    <section className="card new-table">
      <h2>Open a table</h2>
      <div className="form-grid">
        <label>Seats</label>
        <div className="seg compact">
          {[2, 3, 4, 5, 6].map((n) => (
            <button key={n} className={seats === n ? "on" : ""} onClick={() => setSeats(n)}>
              {n}
            </button>
          ))}
        </div>
        <label>Dice each</label>
        <div className="seg compact">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} className={dice === n ? "on" : ""} onClick={() => setDice(n)}>
              {n}
            </button>
          ))}
        </div>
        <label>Turn clock</label>
        <div className="seg compact">
          {CLOCKS.map(([s, l]) => (
            <button key={s} className={clock === s ? "on" : ""} onClick={() => setClock(s)}>
              {l}
            </button>
          ))}
        </div>
        <label htmlFor="buyin">Buy-in</label>
        <div className="buyin">
          <input id="buyin" inputMode="decimal" value={buyIn} onChange={(e) => setBuyIn(e.target.value)} aria-invalid={bad} />
          <span>GNOT, winner takes the pot</span>
        </div>
        <label>Practice bots</label>
        <div className="seg compact">
          {Array.from({ length: seats }, (_, n) => (
            <button key={n} className={bots === n ? "on" : ""} onClick={() => setBotCount(n)}>
              {n === 0 ? "none" : n}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small">
        {bots === seats - 1
          ? `You and ${bots} ${bots === 1 ? "bot" : "bots"}: the game starts as soon as they sit down. This page funds and plays the bots; each one only sees its own cup.`
          : bots
            ? `${bots} ${bots === 1 ? "bot sits" : "bots sit"} down now; ${seats - 1 - bots} ${seats - 1 - bots === 1 ? "seat waits" : "seats wait"} for people you send the link to.`
            : `${seats - 1} ${seats === 2 ? "seat waits" : "seats wait"} for people you send the link to. The game starts when the table is full, or when someone seated presses Start.`}
      </p>
      <button className="primary" disabled={!!busy || !signer || bad} onClick={open}>
        {bots === seats - 1 ? "Play against bots" : "Open the table"}
        {buyInU > 0 && ` · ${gnot(buyInU)} in`}
      </button>
    </section>
  );
}

function SeatDots({ t }: { t: Table }) {
  return (
    <span className="seat-dots">
      {Array.from({ length: t.maxSeats }, (_, i) => {
        const s = t.seats[i];
        return <i key={i} className={s ? "taken" : ""} style={s ? { background: `hsl(${hue(s.player)} 55% 55%)` } : undefined} title={s ? short(s.player) : "empty seat"} />;
      })}
    </span>
  );
}

function TableRow({ t, me }: { t: Table; me?: string }) {
  const { bots } = useApp();
  const mine = me && t.seats.some((s) => s.player === me);
  const winner = t.winner >= 0 ? t.seats[t.winner]?.player : null;
  const who = (a: string) => (a === me ? "you" : bots.has(a) ? botName(bots.get(a)!) : short(a));
  return (
    <a className={"table-row" + (mine ? " mine" : "")} href={`#/table/${t.id}`}>
      <span className="tid">#{t.id}</span>
      <SeatDots t={t} />
      <span className="facts">
        {t.phase === "seating" && `${t.seats.length}/${t.maxSeats} seated`}
        {(t.phase === "shaking" || t.phase === "bidding" || t.phase === "lifting") && `round ${t.round || 1} · ${t.totalDice} dice left`}
        {t.phase === "over" && (winner ? `won by ${who(winner)}` : t.note)}
      </span>
      <span className="facts muted">
        {t.startDice} dice · {clockText(t.turnSecs)} · {t.buyIn ? gnot(t.buyIn) : "free"}
      </span>
      <span className="go">{t.phase === "seating" ? (mine ? "Your table" : "Take a seat") : t.phase === "over" ? "Replay" : mine ? "Your game" : "Watch"}</span>
    </a>
  );
}

export function Lobby() {
  const { net, setNet, signer, epoch } = useApp();
  const [data, setData] = useState<LobbyData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      getLobby(net)
        .then((d) => live && (setData(d), setErr(null)))
        .catch((e) => live && setErr(String(e?.message ?? e)));
    load();
    const t = setInterval(load, 4000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [net, epoch]);

  const me = signer?.address;
  const seating = data?.live.filter((t) => t.phase === "seating") ?? [];
  const playing = data?.live.filter((t) => t.phase !== "seating") ?? [];

  return (
    <>
      <section className="hero">
        <span className="kicker">A tavern game on gno.land</span>
        <h1>
          Liar's dice, <em>under the cup.</em>
        </h1>
        <p>
          Bid on what's hiding under everyone's cups, or call the last bidder a liar. Your dice are rolled from a secret only your browser holds, so nobody
          sees them: not the other players, not the validators, not this page's server. When someone calls, every cup comes up and the realm counts.
        </p>
        <p className="muted">Ones are wild. Lose a die when you're wrong. Last cup standing takes the pot.</p>
        <div className="hero-cta">
          <button className="primary" onClick={() => startPractice(net, setNet)}>
            {net.id === "practice" ? "Deal me in against two bots" : "Try a practice game · no wallet"}
          </button>
          <a className="button ghost" href="#/how">
            How the hidden dice work
          </a>
        </div>
      </section>

      {err && (
        <div className="card warn">
          <b>Can't read the tables on {net.name}.</b> {/fetch|network/i.test(err) ? "The node did not answer." : err}
        </div>
      )}

      <div className="lobby-grid">
        <NewTable onOpened={(id) => go(`table/${id}`)} />
        <section className="card">
          <h2>Waiting for players</h2>
          {seating.length ? seating.map((t) => <TableRow key={t.id} t={t} me={me} />) : <p className="muted">No open seats right now. Open a table and send the link to a friend.</p>}
          <h2>In play</h2>
          {playing.length ? playing.map((t) => <TableRow key={t.id} t={t} me={me} />) : <p className="muted">Nothing in play.</p>}
          {!!data?.done.length && (
            <>
              <h2>Finished</h2>
              {data.done.slice(0, 8).map((t) => (
                <TableRow key={t.id} t={t} me={me} />
              ))}
            </>
          )}
        </section>
      </div>
    </>
  );
}
