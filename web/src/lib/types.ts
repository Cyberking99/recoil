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
  routes: { origin: ChainRef; dest: ChainRef }[];
  contracts: ContractRef[];
  updatedAt: number;
}
