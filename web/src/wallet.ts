// Two ways to sign a move:
//
// - A table key: a key this page makes and keeps in localStorage. Moves go
//   out with no popup, and the page lifts your cup for you when the round
//   asks for it. You fund it from Adena, the faucet, or (on a local chain)
//   the dev key.
// - Adena: every move is a wallet popup, including lifting your cup.

import { GnoJSONRPCProvider, GnoWallet } from "@gnolang/gno-js-client";
import { TransactionEndpoint, generateEntropy } from "@gnolang/tm2-js-client";
import { Bip39, EnglishMnemonic } from "@cosmjs/crypto";
import { feeFor, gasFor, PKG, type Network } from "./config";
import { getSequence } from "./gno";
import { practiceCall, practicePay } from "./practice";

export interface Signer {
  kind: "key" | "adena";
  address: string;
  /** Calls a realm function; send is the ugnot attached to the call. */
  call(func: string, args: string[], send?: number): Promise<void>;
  /** Sends ugnot to each address, in one transaction where the signer can. */
  pay(outs: { to: string; ugnot: number }[]): Promise<void>;
}

/** Gives up on a request the chain never answers, so one stalled request can't hang the page. */
export function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what}: the chain did not answer in ${Math.round(ms / 1000)}s`)), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

const providers = new Map<string, Promise<GnoJSONRPCProvider>>();

function provider(net: Network): Promise<GnoJSONRPCProvider> {
  let p = providers.get(net.rpc);
  if (!p) {
    p = within(GnoJSONRPCProvider.create(net.rpc), 15_000, "connecting");
    p.catch(() => providers.delete(net.rpc));
    providers.set(net.rpc, p);
  }
  return p;
}

const fee = (func: string) => ({ gas_wanted: BigInt(gasFor(func)), gas_fee: `${feeFor(func)}ugnot` });

/** Pulls the realm's own message ("undercup: ...") out of a failed transaction. */
export function errText(e: unknown): string {
  const any = e as { message?: string; log?: string } | undefined;
  const text = `${any?.message ?? ""}\n${any?.log ?? ""}\n${String(e)}`;
  const own = /undercup: [^\n"\\]*/.exec(text);
  if (own) return own[0].replace(/^undercup: /, "");
  if (/insufficient funds|InsufficientFunds|insufficient coins|storage deposit|not enough deposit/i.test(text)) return "not enough GNOT in this account";
  if (/unknown address|UnknownAddress|account not found/i.test(text)) return "this account has no GNOT yet";
  if (/out of gas|OutOfGas/i.test(text)) return "the move ran out of gas";
  if (/Failed to fetch|NetworkError|TimeoutError|signal timed out/i.test(text)) return "could not reach the chain";
  const first = (any?.log || any?.message || String(e)).split("\n")[0];
  return first.length > 160 ? first.slice(0, 160) + "…" : first;
}

export class KeySigner implements Signer {
  kind = "key" as const;
  private constructor(
    public address: string,
    private wallet: GnoWallet,
    /** True for a key that plays only at practice tables, in this browser. */
    public readonly practice: boolean,
  ) {}

  static async fromMnemonic(net: Network, mnemonic: string): Promise<KeySigner> {
    const wallet = await GnoWallet.fromMnemonic(mnemonic);
    const practice = net.id === "practice";
    if (!practice) wallet.connect(await provider(net));
    return new KeySigner(await wallet.getAddress(), wallet, practice);
  }

  async call(func: string, args: string[], send = 0) {
    if (this.practice) return practiceCall(this.address, func, args, send);
    const funds = send > 0 ? new Map([["ugnot", send]]) : undefined;
    await within(this.wallet.callMethod(PKG, func, args, TransactionEndpoint.BROADCAST_TX_COMMIT, funds, undefined, fee(func)), 60_000, func);
  }

  async pay(outs: { to: string; ugnot: number }[]) {
    if (this.practice) return practicePay(this.address, outs);
    for (const o of outs) {
      if (o.ugnot <= 0) continue;
      await within(this.wallet.transferFunds(o.to, new Map([["ugnot", o.ugnot]]), TransactionEndpoint.BROADCAST_TX_COMMIT, fee("send")), 60_000, "sending GNOT");
    }
  }
}

export function newMnemonic(): string {
  return Bip39.encode(generateEntropy()).toString();
}

export function validMnemonic(m: string): boolean {
  try {
    new EnglishMnemonic(m.trim());
    return true;
  } catch {
    return false;
  }
}

/** The table key for one network, made on first use and kept in this browser. */
export function tableKeyPhrase(net: Network): string {
  const k = `undercup/key/${net.chainId}`;
  let m = localStorage.getItem(k);
  if (!m) {
    m = newMnemonic();
    localStorage.setItem(k, m);
  }
  return m;
}

export function setTableKeyPhrase(net: Network, m: string) {
  localStorage.setItem(`undercup/key/${net.chainId}`, m.trim());
}

// ---- Adena ----

type AdenaResult<T = any> = { code?: number; status: string; type?: string; message?: string; data?: T };
type Adena = {
  AddEstablish(name: string): Promise<AdenaResult>;
  GetAccount(): Promise<AdenaResult<{ address: string; chainId: string; coins?: string }>>;
  SwitchNetwork(chainId: string): Promise<AdenaResult>;
  AddNetwork(n: { chainId: string; chainName: string; rpcUrl: string }): Promise<AdenaResult>;
  DoContract(tx: AdenaTx): Promise<AdenaResult>;
  On?(event: string, cb: (v: unknown) => void): void;
};

type AdenaTx = {
  messages: { type: string; value: Record<string, unknown> }[];
  gasFee: number;
  gasWanted: number;
  memo?: string;
  networkInfo?: { chainId: string; rpcUrl: string };
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function adena(): Adena | undefined {
  return (window as unknown as { adena?: Adena }).adena;
}

export function hasAdena(): boolean {
  return !!adena();
}

function ok<T>(r: AdenaResult<T>, what: string): T {
  if (r?.status !== "success") throw new Error(`Adena: ${r?.message || r?.type || what + " failed"}`);
  // A transaction that reached the chain but failed comes back as success
  // with the chain's error inside, depending on the Adena version.
  const d = r.data as any;
  const log = d?.deliverTx?.ResponseBase?.Log || d?.deliver_tx?.ResponseBase?.Log;
  if (d?.deliverTx?.ResponseBase?.Error || d?.deliver_tx?.ResponseBase?.Error) throw Object.assign(new Error(log || what), { log });
  return r.data as T;
}

export class AdenaSigner implements Signer {
  kind = "adena" as const;
  private constructor(
    public address: string,
    private net: Network,
  ) {}

  static async connect(net: Network): Promise<AdenaSigner> {
    const a = adena();
    if (!a) throw new Error("Adena is not installed in this browser");
    const est = await a.AddEstablish("Undercup");
    if (est.status !== "success" && est.type !== "ALREADY_CONNECTED") ok(est, "connecting");
    let acct = ok(await a.GetAccount(), "reading the account");
    if (acct.chainId !== net.chainId) {
      let sw = await a.SwitchNetwork(net.chainId);
      if (sw.status !== "success" && sw.type === "UNADDED_NETWORK") {
        await a.AddNetwork({ chainId: net.chainId, chainName: net.name, rpcUrl: net.rpc });
        sw = await a.SwitchNetwork(net.chainId);
      }
      if (sw.status !== "success" && sw.type !== "REDUNDANT_CHANGE_REQUEST") ok(sw, `switching to ${net.chainId}`);
      acct = ok(await a.GetAccount(), "reading the account");
    }
    return new AdenaSigner(acct.address, net);
  }

  /** Picks up a connection Adena already approved for this site, with no popup. */
  static async resume(net: Network): Promise<AdenaSigner | null> {
    const r = await adena()?.GetAccount();
    if (r?.status !== "success") return null;
    const acct = r.data as { address: string; chainId: string };
    return acct.chainId === net.chainId ? new AdenaSigner(acct.address, net) : null;
  }

  async call(func: string, args: string[], send = 0) {
    await this.send(
      {
        messages: [
          {
            type: "/vm.m_call",
            value: { caller: this.address, send: send > 0 ? `${send}ugnot` : "", pkg_path: PKG, func, args },
          },
        ],
        gasFee: feeFor(func),
        gasWanted: gasFor(func),
        networkInfo: this.where(),
      },
      func,
    );
  }

  /**
   * Adena does not always settle DoContract's promise once the transaction
   * lands, which would leave the page waiting for good. So the page also
   * watches this account's sequence on the chain: when it goes up, the
   * transaction is in, and Adena gets a few seconds more to say how it went.
   * If Adena stays quiet, the next read of the table shows the outcome.
   */
  private async send(tx: AdenaTx, what: string) {
    const before = await within(getSequence(this.net, this.address), 15_000, "reading your account").catch(() => null);
    const asked = adena()!.DoContract(tx).then((r) => ({ r }));
    if (before === null) return void ok((await asked).r, what);
    let done = false;
    const landed = (async () => {
      const until = Date.now() + 5 * 60_000;
      while (!done && Date.now() < until) {
        await sleep(3000);
        const now = await getSequence(this.net, this.address).catch(() => before);
        if (now > before) return true;
      }
      return false;
    })();
    try {
      const first = await Promise.race([asked, landed]);
      if (typeof first === "object") return void ok(first.r, what);
      if (!first) throw new Error(`${what}: Adena did not answer`);
      const late = await Promise.race([asked, sleep(6000)]);
      if (late) ok(late.r, what);
    } finally {
      done = true;
    }
  }

  async pay(outs: { to: string; ugnot: number }[]) {
    const messages = outs
      .filter((o) => o.ugnot > 0)
      .map((o) => ({ type: "/bank.MsgSend", value: { from_address: this.address, to_address: o.to, amount: `${o.ugnot}ugnot` } }));
    if (!messages.length) return;
    await this.send({ messages, gasFee: feeFor("send"), gasWanted: gasFor("send"), networkInfo: this.where() }, "sending GNOT");
  }

  // Adena switches to this chain before the approval if the wallet has moved to another.
  private where() {
    return { chainId: this.net.chainId, rpcUrl: this.net.rpc };
  }
}
