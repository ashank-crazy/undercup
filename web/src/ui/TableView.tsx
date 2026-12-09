import { useEffect, useMemo, useRef, useState } from "react";
import { go, hue, short, startPractice, useApp } from "../app";
import { allBots, botMove, botName, bots as makeBots, crew, playMove, topUps } from "../bots";
import { UGNOT, gnot } from "../config";
import { getTable, type RoundLog, type Table } from "../gno";
import { check, count } from "../rules";
import { linksFor, myHand, newTip, nextLink } from "../seeds";
import { atLeast, verifyRounds } from "../verify";
import { errText, type KeySigner } from "../wallet";
import { Cup, Die, Hand, knock } from "./Dice";
import { clockText } from "./Lobby";

const faceName = (f: number, n = 2) => (n === 1 ? ["", "one", "two", "three", "four", "five", "six"][f] : ["", "1s", "2s", "3s", "4s", "5s", "6s"][f]);

function pct(p: number) {
  if (p > 0.995) return "almost certain";
  if (p < 0.005) return "almost no chance";
  return `${Math.round(p * 100)}%`;
}

function Countdown({ deadline, offset }: { deadline: number; offset: number }) {
  const [now, setNow] = useState(Date.now() / 1000);
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now() / 1000), 500);
    return () => clearInterval(i);
  }, []);
  const left = Math.round(deadline - (now + offset));
  if (left <= 0) return <span className="clock late">time's up</span>;
  const m = Math.floor(left / 60);
  const s = left % 60;
  const text = left >= 3600 ? `${Math.floor(left / 3600)}h ${Math.floor((left % 3600) / 60)}m` : `${m}:${String(s).padStart(2, "0")}`;
  return <span className={"clock" + (left < 15 ? " soon" : "")}>{text}</span>;
}

export function TableView({ id }: { id: number }) {
  const { net, signer, run, busy, bots, epoch, toast } = useApp();
  // The signer, not the saved mode: a practice table always plays with the table key.
  const mode = signer?.kind ?? "key";
  const [t, setT] = useState<Table | null | undefined>(undefined);
  const [offset, setOffset] = useState(0);
  const [tick, setTick] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      getTable(net, id)
        .then((x) => {
          if (!live) return;
          setT(x);
          setErr(null);
          if (x) setOffset(x.now - Date.now() / 1000);
        })
        .catch((e) => live && setErr(String(e?.message ?? e)));
    load();
    const i = setInterval(load, 2000);
    return () => {
      live = false;
      clearInterval(i);
    };
  }, [net, id, epoch, tick]);

  const refresh = () => setTick((n) => n + 1);

  const me = signer?.address;
  const mySeat = t && me ? t.seats.findIndex((s) => s.player === me) : -1;
  const seat = t && mySeat >= 0 ? t.seats[mySeat] : null;
  const hand = t && me && mySeat >= 0 ? myHand(net, me, t, mySeat) : null;
  const live = t && (t.phase === "shaking" || t.phase === "bidding" || t.phase === "lifting");
  const lostSeed = !!(t && me && seat && !seat.out && live && !linksFor(net, me, seat));
  const needsReveal = !!(t && seat && !seat.out && (t.phase === "shaking" || t.phase === "lifting") && !seat.shown);

  const name = (addr: string) => (addr === me ? "You" : bots.has(addr) ? botName(bots.get(addr)!) : short(addr));
  const seatName = (i: number) => (t && t.seats[i] ? name(t.seats[i].player) : `seat ${i + 1}`);

  // ---- my cup: lift it on my own when the page holds the key ----
  const revealed = useRef(new Set<string>());
  const reveal = () => {
    if (!t || !me || !seat) return;
    const link = nextLink(net, me, seat);
    if (!link) return toast("error", "This browser does not hold the secret for your cup.");
    return run(t.phase === "shaking" ? "Shaking your cup…" : "Lifting your cup…", () => signer!.call("Reveal", [String(t.id), link]));
  };
  useEffect(() => {
    if (!t || !needsReveal || mode !== "key" || lostSeed || busy) return;
    const k = `${t.id}:${t.phase}:${seat!.step}`;
    if (revealed.current.has(k)) return;
    revealed.current.add(k);
    reveal()?.then((ok) => {
      if (!ok) setTimeout(() => revealed.current.delete(k), 4000);
    });
  });

  // ---- your turn: say so in the tab title, and knock if the tab is out of sight ----
  const myTurn = !!t && mySeat >= 0 && !seat?.out && ((t.phase === "bidding" && t.turn === mySeat) || (needsReveal && mode === "adena"));
  const turnKey = t ? `${t.id}:${t.phase}:${t.round}:${t.bids?.length ?? 0}` : "";
  useEffect(() => {
    if (!myTurn) return;
    const before = document.title;
    document.title = "● Your turn · Undercup";
    if (document.hidden) knock();
    return () => {
      document.title = before;
    };
  }, [myTurn, turnKey]);

  // ---- practice bots seated here ----
  const botSigners = useRef(new Map<string, KeySigner>());
  const attempted = useRef(new Set<string>());
  const fed = useRef(new Map<string, number>());
  // A bot that runs out of gas money mid-game gets 2 GNOT from your table
  // key (at most every 20s); with Adena you top it up from the account menu.
  const feedBot = async (addr: string) => {
    const n = bots.get(addr);
    if (signer?.kind !== "key") return toast("error", `${botName(n!)} is out of GNOT. Fund your bots from the account menu, or the clock will put them out.`);
    if (Date.now() - (fed.current.get(addr) ?? 0) < 20000) return;
    fed.current.set(addr, Date.now());
    try {
      await signer.pay([{ to: addr, ugnot: 2 * UGNOT }]);
      toast("info", `${botName(n!)} ran low on GNOT, so your table key sent 2 GNOT over.`);
    } catch (e) {
      toast("error", `${botName(n!)} is out of GNOT and the top-up failed: ${errText(e)}`);
    }
  };
  const botSeats = t ? t.seats.map((s, i) => (bots.has(s.player) ? i : -1)).filter((i) => i >= 0) : [];
  useEffect(() => {
    if (!t || !botSeats.length || !live) return;
    let cancelled = false;
    (async () => {
      if (botSigners.current.size < bots.size) for (const b of await allBots(net)) botSigners.current.set(b.address, b);
      for (const i of botSeats) {
        const addr = t.seats[i].player;
        const s = botSigners.current.get(addr);
        const m = s && botMove(net, t, i, addr, crew(bots.get(addr)!));
        if (!s || !m || cancelled) continue;
        const k = `${t.id}:${t.phase}:${t.round}:${t.rounds}:${t.bids?.length ?? 0}:${t.seats[i].step}:${i}`;
        if (attempted.current.has(k)) continue;
        attempted.current.add(k);
        const wait = m.kind === "reveal" ? 600 + Math.random() * 900 : 1400 + Math.random() * 1800;
        setTimeout(() => {
          playMove(s, t.id, m)
            .then(refresh)
            .catch(async (e) => {
              const why = errText(e);
              console.warn(`bot ${bots.get(addr)} ${m.kind} failed:`, why, (e as { log?: string })?.log ?? "");
              if (/not enough GNOT|no GNOT/.test(why)) await feedBot(addr);
              setTimeout(() => attempted.current.delete(k), 3000);
            });
        }, wait);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [t, bots, net]);

  if (t === undefined && !err) return <p className="muted center">Pulling up a chair…</p>;
  if (err && !t) return <div className="card warn">Can't read table {id}: {err}</div>;
  if (!t) return <div className="card warn">There is no table {id} on {net.name}.</div>;

  const turnName = seatName(t.turn);
  // The realm empties the pot when it pays out; every seat paid the buy-in.
  const paid = t.phase === "over" && t.ended && t.note !== "everyone left before the game started" ? t.buyIn * t.seats.length : 0;
  const phaseLine: Record<Table["phase"], string> = {
    seating: `Waiting for players · ${t.seats.length} of ${t.maxSeats} seated`,
    shaking: "Shaking the cups",
    bidding: mySeat === t.turn ? "Your turn" : `${turnName} to bid`,
    lifting: "Cups coming up",
    over: t.winner >= 0 ? `${seatName(t.winner) === "You" ? "You win" : `${seatName(t.winner)} wins`}` : "Game over",
  };

  return (
    <div className="table-page">
      <div className="table-head">
        <div>
          <a href="#/" className="back">
            ← Tables
          </a>
          <h1>
            Table {t.id}
            {t.round > 0 && t.phase !== "over" && <span className="round"> · round {t.round}</span>}
          </h1>
          <p className="muted">
            {t.startDice} dice each · {clockText(t.turnSecs)} per turn · {t.buyIn ? `${gnot(t.buyIn)} buy-in` : "free table"}
            {t.phase === "over" ? (paid > 0 ? ` · ${gnot(paid)} paid out` : "") : ` · pot ${gnot(t.pot)}`}
          </p>
        </div>
        <div className={"phase-badge " + t.phase}>
          <span>{phaseLine[t.phase]}</span>
          {live && <Countdown deadline={t.deadline} offset={offset} />}
        </div>
      </div>

      <Felt t={t} mySeat={mySeat} name={seatName} />


      {lostSeed && (
        <div className="card warn">
          This browser does not hold the secret behind your cup, so it cannot show your dice or lift your cup. Open the game in the browser you joined from.
        </div>
      )}

      {t.phase === "seating" && <Seating t={t} mySeat={mySeat} />}

      {live && (
        <div className="play-grid">
          <section className="card mine-card">
            {mySeat >= 0 && !seat!.out ? (
              <>
                <h3>Your cup</h3>
                {hand ? (
                  <>
                    <Hand dice={hand} size={52} face={t.bid?.qty ? t.bid.face : undefined} />
                    <p className="muted small">
                      Only this browser can see these. The {net.id === "practice" ? "table" : "chain"} holds a hash of the secret they come from.
                    </p>
                  </>
                ) : t.phase === "shaking" ? (
                  <p className="muted">{seat!.shown ? "Shaken. Waiting for the others…" : "Shaking…"}</p>
                ) : (
                  <p className="muted">…</p>
                )}
                {needsReveal && mode === "adena" && !lostSeed && (
                  <button className="primary" disabled={!!busy} onClick={reveal}>
                    {t.phase === "shaking" ? "Shake your cup" : "Lift your cup"}
                  </button>
                )}
              </>
            ) : mySeat >= 0 ? (
              <>
                <h3>You're out</h3>
                <p className="muted">{seat!.why ? `You ${seat!.why}.` : "No dice left."} Stay and watch the rest.</p>
              </>
            ) : (
              <>
                <h3>Watching</h3>
                <p className="muted">Every cup is hidden until someone calls. You'll see them all when they come up.</p>
              </>
            )}
          </section>
          <section className="card bid-card">
            <BidState t={t} name={seatName} />
            {t.phase === "bidding" && mySeat === t.turn && hand && <BidPicker t={t} hand={hand} />}
            {t.phase === "lifting" && <LiftWait t={t} name={seatName} />}
            {t.phase === "shaking" && <ShakeWait t={t} name={seatName} />}
            <Nudge t={t} offset={offset} name={seatName} />
          </section>
        </div>
      )}

      {t.phase === "bidding" && !t.bids?.length && !!t.log?.length && <LastLift t={t} name={seatName} />}

      {t.phase === "over" && <GameOver t={t} name={seatName} mySeat={mySeat} />}

      <Rounds t={t} name={seatName} />
    </div>
  );
}

function Felt({ t, mySeat, name }: { t: Table; mySeat: number; name(i: number): string }) {
  const { bots } = useApp();
  const empty = t.phase === "seating" ? t.maxSeats - t.seats.length : 0;
  return (
    <div className="felt">
      {t.seats.map((s, i) => {
        const turn = t.phase === "bidding" && t.turn === i;
        const status = s.out
          ? `out: ${s.why}`
          : t.phase === "over"
            ? i === t.winner
              ? "winner"
              : ""
            : t.phase === "shaking" || t.phase === "lifting"
              ? s.shown
                ? t.phase === "shaking"
                  ? "shaken"
                  : "lifted"
                : "waiting…"
              : turn
                ? "thinking…"
                : t.bidder === i
                  ? "last bid"
                  : t.caller === i
                    ? "called"
                    : "";
        return (
          <div key={s.player} className={"seat" + (turn ? " turn" : "") + (s.out ? " out" : "") + (i === mySeat ? " me" : "") + (i === t.winner ? " won" : "")}>
            <span className="badge" style={{ background: `hsl(${hue(s.player)} 50% 46%)` }}>
              {i + 1}
            </span>
            <span className="who">
              {name(i)}
              {bots.has(s.player) && <small className="style"> · {crew(bots.get(s.player)!).style}</small>}
            </span>
            {t.phase === "seating" ? <Cup n={t.startDice} size={38} /> : s.out ? <span className="no-cup">—</span> : <Cup n={s.dice} size={38} lifted={s.shown} />}
            <span className="status">{status}</span>
          </div>
        );
      })}
      {Array.from({ length: empty }, (_, i) => (
        <div key={"e" + i} className="seat empty">
          <span className="badge">{t.seats.length + i + 1}</span>
          <span className="who">empty seat</span>
        </div>
      ))}
    </div>
  );
}

function Seating({ t, mySeat }: { t: Table; mySeat: number }) {
  const { net, signer, run, busy, refreshBots } = useApp();
  const id = String(t.id);
  const open = t.maxSeats - t.seats.length;
  const addBot = () =>
    run(
      "Seating a practice bot…",
      async () => {
        const seated = new Set(t.seats.map((s) => s.player));
        const have = await allBots(net);
        const b = have.find((x) => !seated.has(x.address)) ?? (await makeBots(net, have.length + 1))[have.length];
        const outs = await topUps(net, [b], t.buyIn);
        if (outs.length) await signer!.pay(outs);
        await refreshBots();
        await b.call("Join", [id, newTip(net, b.address)], t.buyIn);
      },
      "Bot seated",
    );
  const link = `${location.origin}${location.pathname}#/table/${t.id}`;
  const [copied, setCopied] = useState(false);
  return (
    <section className="card seating">
      {mySeat >= 0 ? (
        <>
          <p>
            You're seated. The game starts when all {t.maxSeats} seats are taken, or when someone seated presses Start (with at least two players).
          </p>
          <div className="row">
            <button
              className="ghost"
              onClick={() => {
                navigator.clipboard?.writeText(link);
                setCopied(true);
              }}
            >
              {copied ? "Link copied" : "Copy the invite link"}
            </button>
            <button className="primary" disabled={!!busy || t.seats.length < 2} onClick={() => run("Starting the game…", () => signer!.call("Start", [id]))}>
              Start with {t.seats.length}
            </button>
            {open > 0 && (
              <button className="ghost" disabled={!!busy || !signer} onClick={addBot}>
                Add a practice bot
              </button>
            )}
            <button className="ghost" disabled={!!busy} onClick={() => run("Leaving the table…", () => signer!.call("Leave", [id]), t.buyIn ? "Left; buy-in refunded" : "Left")}>
              Leave{t.buyIn ? " and get the buy-in back" : ""}
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            {t.maxSeats - t.seats.length} {t.maxSeats - t.seats.length === 1 ? "seat is" : "seats are"} open. {t.buyIn ? `The buy-in is ${gnot(t.buyIn)}; ` : "It's a free table; "}
            you can leave and get it back until the game starts.
          </p>
          <button
            className="primary"
            disabled={!!busy || !signer}
            onClick={() => run("Taking a seat…", () => signer!.call("Join", [id, newTip(net, signer!.address)], t.buyIn), "You're seated")}
          >
            Take a seat{t.buyIn ? ` · ${gnot(t.buyIn)}` : ""}
          </button>
        </>
      )}
    </section>
  );
}

function BidState({ t, name }: { t: Table; name(i: number): string }) {
  const bid = t.bid ?? { qty: 0, face: 0 };
  return (
    <div className="bid-state">
      {bid.qty ? (
        <>
          <span className="label">On the table</span>
          <div className="big-bid">
            <b>{bid.qty}</b>
            <span>×</span>
            <Die face={bid.face} size={46} />
          </div>
          <span className="muted">
            {name(t.bidder!)} bid {bid.qty} {faceName(bid.face, bid.qty)}
            {bid.face !== 1 && ", ones count"}
          </span>
        </>
      ) : t.phase === "bidding" ? (
        <>
          <span className="label">No bid yet</span>
          <span className="muted">{name(t.turn) === "You" ? "You open" : `${name(t.turn)} opens`}. The opening bid can't be on 1s.</span>
        </>
      ) : null}
      {!!t.bids?.length && (
        <ol className="bid-trail">
          {t.bids.map((b, i) => (
            <li key={i}>
              <span>{name(b.seat)}</span> {b.qty} × <Die face={b.face} size={16} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function BidPicker({ t, hand }: { t: Table; hand: number[] }) {
  const { signer, run, busy } = useApp();
  const lowest = t.lowest ?? [];
  const prev = t.bid ?? { qty: 0, face: 0 };
  const best = useMemo(() => {
    let f = 0;
    for (let x = 2; x <= 6; x++) if (lowest[x] && (!f || count([hand], x) >= count([hand], f))) f = x;
    return f || (lowest[1] ? 1 : 0);
  }, [hand, lowest.join(",")]);
  const [face, setFace] = useState(best);
  const [qty, setQty] = useState(lowest[best] || 1);
  const key = `${t.round}:${t.bids?.length}`;
  useEffect(() => {
    setFace(best);
    setQty(lowest[best] || 1);
  }, [key]);

  const unseen = t.totalDice - hand.length;
  const mine = count([hand], face);
  const p = face === 1 ? 1 / 6 : 1 / 3;
  const holds = atLeast(qty - mine, unseen, p);
  const prevHolds = prev.qty ? atLeast(prev.qty - count([hand], prev.face), unseen, prev.face === 1 ? 1 / 6 : 1 / 3) : null;
  const why = check(prev, { qty, face }, t.totalDice);
  const id = String(t.id);

  return (
    <div className="picker">
      <div className="faces" role="radiogroup" aria-label="Face">
        {[1, 2, 3, 4, 5, 6].map((f) => (
          <button
            key={f}
            role="radio"
            aria-checked={face === f}
            className={"face" + (face === f ? " on" : "")}
            disabled={!lowest[f]}
            onClick={() => {
              setFace(f);
              setQty(Math.max(lowest[f], f === face ? qty : lowest[f]));
            }}
            title={lowest[f] ? `at least ${lowest[f]}` : "not a legal raise"}
          >
            <Die face={f} size={34} />
            <small>{lowest[f] ? `${lowest[f]}+` : "—"}</small>
          </button>
        ))}
      </div>
      <div className="qty">
        <button className="ghost" aria-label="One fewer" disabled={qty <= (lowest[face] || 1)} onClick={() => setQty(qty - 1)}>
          −
        </button>
        <b aria-live="polite">{qty}</b>
        <button className="ghost" aria-label="One more" disabled={qty >= t.totalDice} onClick={() => setQty(qty + 1)}>
          +
        </button>
        <span className="muted">of {t.totalDice} dice on the table</span>
      </div>
      <p className="odds">
        You hold {mine} that count as {faceName(face)}. With {unseen} dice hidden, this bid is true: <b>{pct(holds)}</b>
      </p>
      <div className="row">
        <button
          className="primary"
          disabled={!!busy || !!why}
          title={why ?? ""}
          onClick={() => run("Placing your bid…", () => signer!.call("Bid", [id, String(qty), String(face)]))}
        >
          Bid {qty} × {faceName(face, qty)}
        </button>
        {!!prev.qty && (
          <button className="liar" disabled={!!busy} onClick={() => run("Calling…", () => signer!.call("Call", [id]))}>
            Liar!
          </button>
        )}
      </div>
      {prevHolds !== null && (
        <p className="muted small">
          The bid on the table is true: {pct(prevHolds)}, from what you can see.
        </p>
      )}
      {why && <p className="muted small">{why}</p>}
    </div>
  );
}

function ShakeWait({ t, name }: { t: Table; name(i: number): string }) {
  const waiting = t.seats.map((s, i) => (!s.out && !s.shown ? i : -1)).filter((i) => i >= 0);
  return (
    <div className="wait">
      <span className="label">Shaking</span>
      <p className="muted">
        Each player shows the first link of their hash chain. Together the links set the salt for round 1, and the salt picks who opens.
        {waiting.length > 0 && ` Waiting on ${waiting.map(name).join(", ")}.`}
      </p>
    </div>
  );
}

function LiftWait({ t, name }: { t: Table; name(i: number): string }) {
  const waiting = t.seats.map((s, i) => (!s.out && !s.shown ? i : -1)).filter((i) => i >= 0);
  return (
    <div className="wait">
      <span className="label">{name(t.caller!)} called</span>
      <p className="muted">
        Every cup comes up: each player reveals the next link of their chain, and the realm rolls and counts the dice.
        {waiting.length > 0 && ` Waiting on ${waiting.map(name).join(", ")}.`}
      </p>
    </div>
  );
}

function Nudge({ t, offset, name }: { t: Table; offset: number; name(i: number): string }) {
  const { signer, run, busy } = useApp();
  const [, setTick] = useState(0);
  useEffect(() => {
    const i = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(i);
  }, []);
  const late = Date.now() / 1000 + offset > t.deadline + 2;
  if (!late || !signer) return null;
  const who =
    t.phase === "bidding"
      ? `${name(t.turn)} is out of time.`
      : `Some players never ${t.phase === "shaking" ? "shook" : "lifted"} their cups.`;
  return (
    <div className="nudge">
      <span>{who}</span>
      <button className="ghost small" disabled={!!busy} onClick={() => run("Nudging the table…", () => signer.call("Nudge", [String(t.id)]))}>
        Nudge: count them out
      </button>
    </div>
  );
}

function GameOver({ t, name, mySeat }: { t: Table; name(i: number): string; mySeat: number }) {
  const { net, setNet, bots } = useApp();
  const won = t.winner >= 0 && t.winner === mySeat;
  const practice = t.seats.some((s) => bots.has(s.player));
  return (
    <section className={"card over" + (won ? " won" : "")}>
      <h2>{t.winner >= 0 ? (won ? "Last cup standing: you win" : `${name(t.winner)} wins`) : "Game over"}</h2>
      <p>
        {t.note.charAt(0).toUpperCase() + t.note.slice(1)}
        {t.buyIn > 0 && t.winner >= 0 && ` · ${gnot(t.buyIn * t.seats.length)} paid to ${name(t.winner) === "You" ? "you" : name(t.winner)}`}
      </p>
      <div className="row">
        <button className="primary" onClick={() => (net.id === "practice" ? startPractice(net, setNet) : go(""))}>
          {practice ? "Play again" : "Back to the tables"}
        </button>
        <a className="button ghost" href="#/leaders">
          See the leaderboard
        </a>
      </div>
    </section>
  );
}

function RoundCard({ t, r, check, name, open }: { t: Table; r: RoundLog; check: ReturnType<typeof verifyRounds>[number]; name(i: number): string; open: boolean }) {
  const voidClock = r.note.startsWith("void: a player ran");
  const text = voidClock
    ? ""
    : r.caller >= 0
      ? `${name(r.caller)} called ${name(r.bidder) === "You" ? "your" : `${name(r.bidder)}'s`} ${r.bid.qty} × ${faceName(r.bid.face, r.bid.qty)}. There ${r.count === 1 ? "was" : "were"} ${r.count}.`
      : "";
  const verdict =
    r.loser >= 0
      ? `${r.note.startsWith("the bid held") ? "The bid held" : "It was a lie"}, so ${name(r.loser) === "You" ? "you lose" : `${name(r.loser)} loses`} a die.`
      : r.note.replace(/^void: /, "Void: ") + ".";
  const ok = check.hands && check.links !== false && check.salt !== false;
  return (
    <details className="round-card" open={open}>
      <summary>
        <b>Round {r.round}</b> <span className="muted">{voidClock ? "Void: a player ran out the clock, so the round starts over without them." : `${text} ${verdict}`}</span>
      </summary>
      {!voidClock && (
        <>
          <div className="lifted">
            {r.hands.map((h, i) =>
              h ? (
                <div key={i} className={"lifted-seat" + (i === r.loser ? " loser" : "")}>
                  <span className="who">{name(i)}</span>
                  <Hand dice={h} face={r.bid.face} size={30} />
                  <span className="muted small">{count([h], r.bid.face)}</span>
                </div>
              ) : null,
            )}
          </div>
          <p className={"verify " + (ok ? "ok" : "bad")}>
            {ok ? "✓" : "✗"} Checked in your browser: {check.hands ? "every hand re-rolls from its revealed link" : "a hand does not match its link"}
            {check.links !== null && (check.links ? ", every link hashes to the one before" : ", a link does not follow its chain")}
            {check.salt !== null && (check.salt ? ", and these links make the next round's salt" : ", but the next salt does not match")}.
          </p>
        </>
      )}
      {!!r.bids.length && (
        <ol className="bid-trail">
          {r.bids.map((b, i) => (
            <li key={i}>
              <span>{name(b.seat)}</span> {b.qty} × <Die face={b.face} size={16} />
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

/** Right after a lift, the cups stay up where the play is until the first bid. */
function LastLift({ t, name }: { t: Table; name(i: number): string }) {
  const checks = useMemo(() => verifyRounds(t), [t.log?.length, t.salt]);
  const i = t.log!.length - 1;
  const r = t.log![i];
  if (r.note.startsWith("void: a player ran")) return null;
  return (
    <section className="last-lift">
      <span className="label">Cups up</span>
      <RoundCard t={t} r={r} check={checks[i]} name={name} open />
    </section>
  );
}

function Rounds({ t, name }: { t: Table; name(i: number): string }) {
  const { net } = useApp();
  const checks = useMemo(() => verifyRounds(t), [t.log?.length, t.salt]);
  if (!t.log?.length) return null;
  const log = t.log.map((r, i) => ({ r, c: checks[i], i })).reverse();
  return (
    <section className="rounds">
      <h2>Cups lifted</h2>
      {log.map(({ r, c, i }) => (
        <RoundCard key={i} t={t} r={r} check={c} name={name} open={i === t.log!.length - 1} />
      ))}
      {net.id === "practice" ? (
        <p className="muted small">A practice game: this record lives only in this browser.</p>
      ) : (
        <p className="muted small">
          The same record lives on chain:{" "}
          <a href={`${net.gnoweb}/r/nym-undercup001/undercup:table/${t.id}`} target="_blank" rel="noreferrer">
            table {t.id} on gnoweb
          </a>
          .
        </p>
      )}
    </section>
  );
}
