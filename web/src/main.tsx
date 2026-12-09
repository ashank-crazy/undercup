import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AppProvider, short, startPractice, useApp, useRoute } from "./app";
import { NETWORKS, gnot } from "./config";
import { realmDeployed } from "./gno";
import { Backdrop } from "./ui/Backdrop";
import { How } from "./ui/How";
import { Leaders } from "./ui/Leaders";
import { Lobby } from "./ui/Lobby";
import { TableView } from "./ui/TableView";
import { WalletPanel } from "./ui/Wallet";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./styles.css";

function Header() {
  const { net, setNet, signer, mode, balance, busy } = useApp();
  const [open, setOpen] = useState(false);
  const route = useRoute();
  return (
    <>
      <header className="top">
        <a className="brand" href="#/">
          <img src="./cup.svg" alt="" width={30} height={30} />
          <span>Undercup</span>
        </a>
        <nav>
          <a href="#/" className={route[0] !== "how" && route[0] !== "leaders" ? "on" : ""}>
            Tables
          </a>
          <a href="#/leaders" className={route[0] === "leaders" ? "on" : ""}>
            Leaders
          </a>
          <a href="#/how" className={route[0] === "how" ? "on" : ""}>
            How it works
          </a>
        </nav>
        <div className="spacer" />
        <select aria-label="Network" value={net.id} onChange={(e) => setNet(e.target.value as "local" | "onyx")}>
          {Object.values(NETWORKS).map((n) => (
            <option key={n.id} value={n.id}>
              {n.name}
            </option>
          ))}
        </select>
        <button className={"account" + (open ? " on" : "")} onClick={() => setOpen(!open)} aria-expanded={open}>
          {signer ? (
            <>
              <span className="mode">{net.id === "practice" ? "Practice" : mode === "key" ? "Table key" : "Adena"}</span>
              <span className="who">{short(signer.address)}</span>
              <b>{balance === null ? "…" : gnot(balance)}</b>
            </>
          ) : mode === "adena" ? (
            "Connect Adena"
          ) : (
            "…"
          )}
        </button>
      </header>
      {busy && (
        <div className="busy" role="status">
          <span className="spinner" /> {busy}
        </div>
      )}
      {open && <WalletPanel onClose={() => setOpen(false)} />}
    </>
  );
}

function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={"toast " + t.kind}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

function NotHere() {
  const { net } = useApp();
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let live = true;
    realmDeployed(net).then((ok) => live && setMissing(!ok));
    return () => {
      live = false;
    };
  }, [net]);
  if (!missing) return null;
  return (
    <div className="card warn">
      Undercup can't be read on {net.name} right now.{" "}
      {net.id === "local" ? "Start gnodev with the undercup packages loaded." : "Try again in a moment, or switch networks above."}
    </div>
  );
}

function Shell() {
  const route = useRoute();
  const { net, setNet, signer, balance } = useApp();
  const page =
    route[0] === "table" && route[1] ? (
      <TableView key={route[1]} id={Number(route[1])} />
    ) : route[0] === "how" ? (
      <How />
    ) : route[0] === "leaders" ? (
      <Leaders />
    ) : (
      <Lobby />
    );
  const broke = signer && balance === 0 && signer.kind === "key" && net.id !== "practice";
  const scene = route[0] === "table" && route[1] ? "table" : route[0] === "how" || route[0] === "leaders" ? "how" : "lobby";
  return (
    <>
      <Backdrop scene={scene} />
      <Header />
      <main>
        <NotHere />
        {broke && route[0] !== "how" && (
          <div className="card hint">
            Your table key on {net.name} has no GNOT yet. Open the account menu at the top right to fund it
            {net.devFaucet ? " (there's a dev top-up on this local chain)" : " from Adena or the faucet"}.{" "}
            <button className="link" onClick={() => startPractice(net, setNet)}>
              Or play a practice game now, no wallet needed.
            </button>
          </div>
        )}
        {net.id === "practice" && route[0] !== "how" && (
          <div className="card hint practice-note">
            <span>
              <b>Practice.</b> The realm's rules run in this browser with play money: the same hash-chained dice and the same checks, with nothing sent to a
              chain.
            </span>
            <button className="ghost small" onClick={() => setNet("onyx")}>
              Play on Onyx
            </button>
          </div>
        )}
        {page}
      </main>
      <footer>
        <span>
          Undercup runs on{" "}
          <a href="https://gno.land" target="_blank" rel="noreferrer">
            gno.land
          </a>
          . Realm:{" "}
          <a href={`${net.gnoweb}/r/nym-undercup001/undercup`} target="_blank" rel="noreferrer">
            r/nym-undercup001/undercup
          </a>
          .
        </span>
        <span className="muted">Testnet GNOT only; it has no value.</span>
      </footer>
      <Toasts />
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppProvider>
      <Shell />
    </AppProvider>
  </StrictMode>,
);
