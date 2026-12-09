// Where the game lives. The realm path is the same on every network.

export const PKG = "gno.land/r/nym-undercup001/undercup";

export type Network = {
  id: "local" | "onyx" | "practice";
  name: string;
  chainId: string;
  rpc: string;
  gnoweb: string;
  faucet?: string;
  // gnodev's test1 key: its phrase is public and it only exists on a local
  // chain, so the page may use it to top up a table key.
  devFaucet?: string;
};

export const NETWORKS: Record<Network["id"], Network> = {
  onyx: {
    id: "onyx",
    name: "Onyx testnet",
    chainId: "onyx-1",
    rpc: "https://rpc.onyx.testnets.gno.land:443",
    gnoweb: "https://onyx.testnets.gno.land",
    faucet: "https://faucet.gno.land",
  },
  // No chain at all: the realm's rules run in this browser (see practice.ts).
  practice: {
    id: "practice",
    name: "Practice (no wallet)",
    chainId: "practice",
    rpc: "",
    gnoweb: "https://onyx.testnets.gno.land",
  },
  local: {
    id: "local",
    name: "Local gnodev",
    chainId: "dev",
    rpc: "http://127.0.0.1:26657",
    gnoweb: "http://localhost:8888",
    devFaucet:
      "source bonus chronic canvas draft south burst lottery vacant surface solve popular case indicate oppose farm nothing bullet exhibit title speed wink action roast",
  },
};

export function defaultNetwork(): Network {
  const saved = localStorage.getItem("undercup/network");
  if (saved === "onyx" || saved === "local" || saved === "practice") return NETWORKS[saved];
  const host = location.hostname;
  return host === "localhost" || host === "127.0.0.1" ? NETWORKS.local : NETWORKS.onyx;
}

// Gas limits. At a full 6-seat table the heaviest call measured was the
// last Join (14.2M gas, since it also starts the game) and a settling Reveal
// used 12.5M. Nudge can settle a round and put several players out, so it
// gets more room. The testnet charges 1ugnot per 1000 gas.
export const GAS_PRICE = 1 / 1000; // ugnot per gas
export function gasFor(func: string): number {
  return func === "Nudge" ? 30_000_000 : 20_000_000;
}
export function feeFor(func: string): number {
  return Math.ceil(gasFor(func) * GAS_PRICE);
}
export const GAS_FEE = feeFor("Bid"); // a typical move: 0.02 GNOT

export const UGNOT = 1_000_000;

export function gnot(ugnot: number): string {
  const v = ugnot / UGNOT;
  return (Number.isInteger(v) ? v.toString() : v.toFixed(v < 1 ? 3 : 2).replace(/0+$/, "").replace(/\.$/, "")) + " GNOT";
}
