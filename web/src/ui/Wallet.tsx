import { useEffect, useState } from "react";
import { useApp, short } from "../app";
import { allBots, sweep } from "../bots";
import { UGNOT, gnot } from "../config";
import { getBalance } from "../gno";
import { PRACTICE_PURSE, practiceRefill, practiceReset } from "../practice";
import {
  AdenaSigner,
  KeySigner,
  hasAdena,
  setTableKeyPhrase,
  tableKeyPhrase,
  validMnemonic,
} from "../wallet";

function Copy({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="ghost small"
      onClick={() => {
        navigator.clipboard?.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

export function WalletPanel({ onClose }: { onClose(): void }) {
  const {
    net,
    setNet,
    mode,
    setMode,
    signer,
    keySigner,
    connectAdena,
    balance,
    refreshBalance,
    run,
    busy,
    bots,
  } = useApp();
  const [phraseShown, setPhraseShown] = useState(false);
  const [importing, setImporting] = useState("");
  const [botGnot, setBotGnot] = useState<number | null>(null);
  const adena = hasAdena();

  useEffect(() => {
    if (!bots.size) return setBotGnot(null);
    let live = true;
    Promise.all(
      [...bots.keys()].map((a) => getBalance(net, a).catch(() => 0)),
    ).then((bs) => live && setBotGnot(bs.reduce((a, b) => a + b, 0)));
    return () => {
      live = false;
    };
  }, [bots, net, busy]);

  const fromAdena = (amount: number) =>
    run(
      `Asking Adena to send ${gnot(amount)}…`,
      async () => {
        const a = await AdenaSigner.connect(net);
        await a.pay([{ to: keySigner!.address, ugnot: amount }]);
      },
      `${gnot(amount)} is on your table key`,
    );

  const backToAdena = () =>
    run(
      "Sending your table key's GNOT back to Adena…",
      async () => {
        const a = await AdenaSigner.connect(net);
        const have = await getBalance(net, keySigner!.address);
        const keep = 0.05 * UGNOT;
        if (have <= keep) throw new Error("nothing to send back");
        await keySigner!.pay([{ to: a.address, ugnot: have - keep }]);
      },
      "Sent back to Adena",
    );

  const devTopUp = () =>
    run(
      "Topping up from the dev key…",
      async () => {
        const dev = await KeySigner.fromMnemonic(net, net.devFaucet!);
        await dev.pay([{ to: keySigner!.address, ugnot: 50 * UGNOT }]);
      },
      "50 GNOT added",
    );

  const bringBotsHome = () =>
    run(
      "Bringing the bots' GNOT home…",
      async () => {
        const n = await sweep(net, signer!.address, await allBots(net));
        if (!n) throw new Error("the bots hold nothing worth sending");
      },
      "The bots' GNOT is back with you",
    );

  return (
    <div className="panel wallet" role="dialog" aria-label="Your account">
      <div className="panel-head">
        <h3>Who you play as</h3>
        <button className="ghost small" onClick={onClose} aria-label="Close">
          Close
        </button>
      </div>
      {net.id === "practice" ? (
        <>
          <p className="muted">
            You're at a practice table: the realm's rules run in this browser,
            with play money and no wallet. Nothing goes on chain, and your dice
            still come from a hash chain only this browser holds.
          </p>
          <p className="big-balance">
            {balance === null ? "…" : gnot(balance)}
          </p>
          <div className="row">
            <button
              className="ghost small"
              disabled={balance !== null && balance >= PRACTICE_PURSE}
              onClick={() => {
                if (keySigner) practiceRefill(keySigner.address);
                refreshBalance();
              }}
            >
              Top up to {gnot(PRACTICE_PURSE)}
            </button>
            <button
              className="ghost small"
              onClick={() => {
                practiceReset();
                refreshBalance();
                location.hash = "#/";
              }}
            >
              Clear practice tables
            </button>
          </div>
          <button className="primary" onClick={() => setNet("onyx")}>
            Play for real on Onyx testnet
          </button>
        </>
      ) : (
        <>
          <div className="seg" role="tablist">
            <button
              role="tab"
              aria-selected={mode === "key"}
              className={mode === "key" ? "on" : ""}
              onClick={() => setMode("key")}
            >
              Table key <small>no popups</small>
            </button>
            <button
              role="tab"
              aria-selected={mode === "adena"}
              className={mode === "adena" ? "on" : ""}
              onClick={() => setMode("adena")}
            >
              Adena <small>a popup per move</small>
            </button>
          </div>

          {mode === "key" && keySigner && (
            <>
              <p className="muted">
                A key this page made for you on {net.name}. It signs your moves
                straight away and lifts your cup when a round asks for it. Keep
                only what you mean to play with on it.
              </p>
              <div className="addr-row">
                <code>{keySigner.address}</code>
                <Copy text={keySigner.address} />
              </div>
              <p className="big-balance">
                {balance === null ? "…" : gnot(balance)}
              </p>
              <div className="fund">
                {adena ? (
                  <>
                    <span>Fund it from Adena:</span>
                    {[5, 10, 25].map((n) => (
                      <button
                        key={n}
                        disabled={!!busy}
                        onClick={() => fromAdena(n * UGNOT)}
                      >
                        {n} GNOT
                      </button>
                    ))}
                  </>
                ) : (
                  <span className="muted">
                    With{" "}
                    <a
                      href="https://www.adena.app"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Adena
                    </a>{" "}
                    installed you can fund it in one click.
                  </span>
                )}
              </div>
              <div className="fund">
                {net.faucet && (
                  <a
                    className="button ghost"
                    href={net.faucet}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() =>
                      navigator.clipboard?.writeText(keySigner.address)
                    }
                  >
                    Open the faucet (address copied)
                  </a>
                )}
                {net.devFaucet && (
                  <button disabled={!!busy} onClick={devTopUp}>
                    Dev top-up: 50 GNOT
                  </button>
                )}
                {adena && (
                  <button
                    className="ghost"
                    disabled={!!busy || !balance}
                    onClick={backToAdena}
                  >
                    Send it back to Adena
                  </button>
                )}
              </div>
              <details>
                <summary>Back up or replace this key</summary>
                <p className="muted">
                  Your dice secrets are kept in this browser too, so a backup of
                  the key alone will not let you finish a game somewhere else.
                </p>
                {phraseShown ? (
                  <div className="addr-row">
                    <code className="phrase">{tableKeyPhrase(net)}</code>
                    <Copy text={tableKeyPhrase(net)} />
                  </div>
                ) : (
                  <button
                    className="ghost small"
                    onClick={() => setPhraseShown(true)}
                  >
                    Show the recovery phrase
                  </button>
                )}
                <div className="import">
                  <input
                    placeholder="Paste a 24-word phrase to use instead"
                    value={importing}
                    onChange={(e) => setImporting(e.target.value)}
                  />
                  <button
                    className="ghost small"
                    disabled={!validMnemonic(importing)}
                    onClick={() => {
                      setTableKeyPhrase(net, importing);
                      location.reload();
                    }}
                  >
                    Use it
                  </button>
                </div>
              </details>
            </>
          )}

          {mode === "adena" && (
            <>
              <p className="muted">
                Every move is an Adena popup, and so is lifting your cup at the
                end of each round: be quick, the table clock keeps running.
              </p>
              {signer ? (
                <>
                  <div className="addr-row">
                    <code>{signer.address}</code>
                    <Copy text={signer.address} />
                  </div>
                  <p className="big-balance">
                    {balance === null ? "…" : gnot(balance)}
                  </p>
                </>
              ) : adena ? (
                <button className="primary" onClick={connectAdena}>
                  Connect Adena
                </button>
              ) : (
                <p>
                  Adena is not installed here.{" "}
                  <a
                    href="https://www.adena.app"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Get Adena
                  </a>{" "}
                  or play with a table key.
                </p>
              )}
            </>
          )}
        </>
      )}

      {botGnot !== null && signer && net.id !== "practice" && (
        <div className="bots-row">
          <span>
            Your {bots.size} practice{" "}
            {bots.size === 1 ? "bot holds" : "bots hold"} {gnot(botGnot)}.
          </span>
          <button
            className="ghost small"
            disabled={!!busy || botGnot < 0.2 * UGNOT}
            onClick={bringBotsHome}
          >
            Bring it home
          </button>
        </div>
      )}
      {signer && (
        <p className="muted small">Signed in as {short(signer.address)}.</p>
      )}
    </div>
  );
}
