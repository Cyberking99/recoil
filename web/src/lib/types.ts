// JSON-safe shapes shared by the API route and the client. Big integers travel as decimal strings.

export interface Step {
  tx: string;
  block: number;
  /** unix seconds (block timestamp) */
  ts: number;
  url: string;
}

export interface TokenInfo {
  address: string;
  symbol: string;
  decimals: number;
}

export interface ChainRef {
  id: number;
  name: string;
  short: string;
}

/** One live route, with everything a wallet needs to open an intent on it. */
export interface RouteView {
  origin: ChainRef;
  dest: ChainRef;
  escrow: string;
  settler: string;
  input: TokenInfo;
  output: TokenInfo;
  originExplorer: string;
}

/** One thing the hosted solver/keeper did (or decided not to do), newest first. */
export interface SolverActivity {
  /** ms epoch */
  at: number;
  kind: "fill" | "skip" | "refund" | "liquidity" | "error";
  intent?: string;
  chainId?: number;
  detail: string;
  tx?: string;
  url?: string;
}

export interface SolverStats {
  /** intents this solver filled (all time, from the index) */
  fills: number;
  /** of those, repaid on the origin chain by the Reactive callback */
  repaid: number;
  /** expired, unfilled intents refunded to their users (the keeper triggers these) */
  refunds: number;
  /** total delivered, per output token */
  volume: { symbol: string; decimals: number; amount: string }[];
  openToFill: LatencyStat;
}

/** The hosted solver (runs inside the indexer). Its quote lets the UI pick a fillable minOutput. */
export interface SolverInfo {
  address: string;
  /** output units per 1 input unit */
  price: number;
  minEdgeBps: number;
  lastError?: string;
  stats?: SolverStats;
  activity?: SolverActivity[];
}

export type IntentStatus =
  | "open"
  | "filled"
  | "reacted"
  | "settled"
  | "rejected"
  | "refunded"
  | "expired"
  | "callback_failed";

/** Seconds between loop stages, from block timestamps (1s resolution). */
export interface Latency {
  openToFill?: number;
  fillToReact?: number;
  reactToRepay?: number;
  /** the full Reactive loop: destination event -> origin callback */
  fillToRepay?: number;
}

export interface IntentView {
  hash: string;
  status: IntentStatus;
  origin: ChainRef;
  dest?: ChainRef;
  opened?: Step & {
    user: string;
    inputAmount: string;
    input: TokenInfo;
    minOutput: string;
    output: TokenInfo;
    fillDeadline: number;
  };
  filled?: Step & { solver: string; amountOut: string };
  reacted?: Step;
  /** The callback proxy logged a failed settle() delivery (e.g. out of gas). */
  callbackFailed?: Step;
  settled?: Step & { kind: "settled" | "rejected" | "refunded"; reason?: string };
  latency: Latency;
}

export interface ChainSync {
  key: string;
  name: string;
  head: number;
  synced: number;
  /** 0..1 history indexed */
  progress: number;
  /** blocks between head and the last indexed block */
  lag: number;
  error?: string;
}

export interface LatencyStat {
  n: number;
  p50?: number;
  p90?: number;
  min?: number;
}

export interface EscrowHealth {
  chain: ChainRef;
  address: string;
  url: string;
  balance: string; // wei of native ETH (callback fee budget)
  debt: string;
}

export interface Health {
  reactiveBalance: string; // wei of lREACT
  reactiveDebt: string;
  callbackGasLimit: string;
  escrows: EscrowHealth[];
  checkedAt: number;
}

export interface ContractRef {
  name: string;
  chain: string;
  address: string;
  url: string;
}

export interface DashboardState {
  intents: IntentView[];
  chains: ChainSync[];
  health?: Health;
  stats: {
    total: number;
    settled: number;
    inFlight: number;
    failed: number;
  };
  latency: {
    openToFill: LatencyStat;
    fillToReact: LatencyStat;
    reactToRepay: LatencyStat;
    fillToRepay: LatencyStat;
  };
  routes: RouteView[];
  solver?: SolverInfo;
  contracts: ContractRef[];
  updatedAt: number;
}
