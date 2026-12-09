import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { NETWORKS, defaultNetwork, type Network } from "./config";
import { getBalance } from "./gno";
import { botPhrases, allBots } from "./bots";
import { AdenaSigner, KeySigner, errText, tableKeyPhrase, type Signer } from "./wallet";

export type Mode = "key" | "adena";

type Toast = { id: number; kind: "info" | "error" | "ok"; text: string };

type Ctx = {
  net: Network;
  setNet(id: Network["id"]): void;
  mode: Mode;
  setMode(m: Mode): void;
  signer: Signer | null;
  keySigner: KeySigner | null;
  connectAdena(): Promise<void>;
  balance: number | null;
  refreshBalance(): void;
  bots: Map<string, number>; // address -> bot number (1-based)
  refreshBots(): Promise<void>;
  busy: string | null;
  /** Runs a chain action with a busy label; returns false if it failed. */
  run(label: string, fn: () => Promise<unknown>, done?: string): Promise<boolean>;
  toast(kind: Toast["kind"], text: string): void;
  toasts: Toast[];
  epoch: number; // bumps after every action so views refetch at once
};

const AppCtx = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error("no app context");
  return c;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [net, setNetState] = useState<Network>(defaultNetwork);
  const [mode, setModeState] = useState<Mode>(() => (localStorage.getItem("undercup/mode") === "adena" ? "adena" : "key"));
  const [keySigner, setKeySigner] = useState<KeySigner | null>(null);
  const [adenaSigner, setAdenaSigner] = useState<AdenaSigner | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [bots, setBots] = useState<Map<string, number>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [epoch, setEpoch] = useState(0);
  const toastId = useRef(0);

  const toast = useCallback((kind: Toast["kind"], text: string) => {
    const id = ++toastId.current;
    setToasts((ts) => [...ts.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((ts) => ts.filter((t) => t.id !== id)), kind === "error" ? 9000 : 4500);
  }, []);

  const setNet = useCallback((id: Network["id"]) => {
    localStorage.setItem("undercup/network", id);
    setNetState(NETWORKS[id]);
    setAdenaSigner(null);
    setBalance(null);
  }, []);

  const setMode = useCallback((m: Mode) => {
    localStorage.setItem("undercup/mode", m);
    setModeState(m);
    setBalance(null);
  }, []);

  useEffect(() => {
    let live = true;
    setKeySigner(null);
    KeySigner.fromMnemonic(net, tableKeyPhrase(net)).then((s) => live && setKeySigner(s));
    return () => {
      live = false;
    };
  }, [net]);

  const refreshBots = useCallback(async () => {
    const list = await allBots(net);
    setBots(new Map(list.map((b, i) => [b.address, i + 1])));
  }, [net]);

  useEffect(() => {
    if (botPhrases(net).length) refreshBots();
    else setBots(new Map());
  }, [net, refreshBots]);

  // A practice table has no chain for Adena to sign on, so it always uses the table key.
  const signer: Signer | null = mode === "adena" && net.id !== "practice" ? adenaSigner : keySigner;

  const refreshBalance = useCallback(() => {
    if (!signer) return;
    getBalance(net, signer.address)
      .then(setBalance)
      .catch(() => setBalance(null));
  }, [net, signer]);

  useEffect(() => {
    refreshBalance();
    const t = setInterval(refreshBalance, 15000);
    return () => clearInterval(t);
  }, [refreshBalance]);

  // After a reload, pick up an Adena connection this site already has. Adena
  // adds window.adena a moment after the page starts, so look twice.
  useEffect(() => {
    if (mode !== "adena" || adenaSigner || net.id === "practice") return;
    let live = true;
    const tryResume = () =>
      AdenaSigner.resume(net)
        .then((s) => live && s && setAdenaSigner((cur) => cur ?? s))
        .catch(() => {});
    tryResume();
    const t = setTimeout(tryResume, 1200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [mode, net, adenaSigner]);

  const connectAdena = useCallback(async () => {
    try {
      setAdenaSigner(await AdenaSigner.connect(net));
    } catch (e) {
      toast("error", errText(e));
    }
  }, [net, toast]);

  const run = useCallback(
    async (label: string, fn: () => Promise<unknown>, done?: string) => {
      setBusy(label);
      try {
        await fn();
        if (done) toast("ok", done);
        return true;
      } catch (e) {
        toast("error", errText(e));
        return false;
      } finally {
        setBusy(null);
        setEpoch((n) => n + 1);
        refreshBalance();
      }
    },
    [toast, refreshBalance],
  );

  const value = useMemo<Ctx>(
    () => ({ net, setNet, mode, setMode, signer, keySigner, connectAdena, balance, refreshBalance, bots, refreshBots, busy, run, toast, toasts, epoch }),
    [net, setNet, mode, setMode, signer, keySigner, connectAdena, balance, refreshBalance, bots, refreshBots, busy, run, toast, toasts, epoch],
  );
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

/** The current hash route: "/", "/table/7", "/how". */
export function useRoute(): string[] {
  const read = () => (location.hash.replace(/^#\/?/, "") || "").split("/").filter(Boolean);
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const on = () => {
      setParts(read());
      window.scrollTo(0, 0);
    };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return parts;
}

const QUICK = "undercup/quick-practice";

/** Switches to practice and asks the lobby to deal a game against bots at once. */
export function startPractice(net: Network, setNet: (id: Network["id"]) => void) {
  sessionStorage.setItem(QUICK, "1");
  if (net.id !== "practice") setNet("practice");
  if (location.hash.replace(/^#\/?/, "")) go("");
  dispatchEvent(new Event(QUICK));
}

/** True once, when a practice game was asked for and not yet dealt. */
export function takeQuickPractice(): boolean {
  if (sessionStorage.getItem(QUICK) !== "1") return false;
  sessionStorage.removeItem(QUICK);
  return true;
}

export function onQuickPractice(fn: () => void): () => void {
  addEventListener(QUICK, fn);
  return () => removeEventListener(QUICK, fn);
}

export function go(path: string) {
  location.hash = "#/" + path.replace(/^\//, "");
}

export function short(addr: string): string {
  // The word joiner keeps a short address on one line: browsers may break after "…".
  return addr.length > 14 ? `${addr.slice(0, 7)}…\u2060${addr.slice(-4)}` : addr;
}

/** A steady colour per address, for seat badges. */
export function hue(addr: string): number {
  let h = 0;
  for (const c of addr.slice(2)) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}
