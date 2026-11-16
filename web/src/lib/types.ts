// JSON-safe shapes shared by the API route and the client. Big integers travel as decimal strings.

export type ChainKey = "origin" | "dest" | "reactive";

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

export type IntentStatus =
  | "open"
  | "filled"
  | "reacted"
  | "settled"
  | "rejected"
  | "refunded"
  | "expired"
  | "callback_failed";

export interface IntentView {
  hash: string;
  status: IntentStatus;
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
  /** filled -> settled, in seconds (block timestamps) */
  settleSeconds?: number;
}

export interface ChainSync {
  key: ChainKey;
  name: string;
  head: number;
  synced: number;
  startBlock: number;
  /** 0..1 history indexed (1 for live-tail chains once started) */
  progress: number;
  /** blocks between head and the last indexed block */
  lag: number;
  /** true for chains we only tail (Base Sepolia): show lag, not history progress */
  tailOnly: boolean;
  error?: string;
}

export interface Health {
  reactiveBalance: string; // wei of lREACT
  reactiveDebt: string;
  escrowBalance: string; // wei of Sepolia ETH
  escrowDebt: string;
  callbackGasLimit: string;
  checkedAt: number;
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
    medianSettleSec?: number;
    fastestSettleSec?: number;
  };
  contracts: {
    escrow: { address: string; url: string };
    settler: { address: string; url: string };
    reactive: { address: string; url: string };
  };
  updatedAt: number;
}
