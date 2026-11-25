import type { Address } from "viem";

// Deployments are bundled at build time (wrangler/esbuild inlines JSON imports).
import unichain from "../../shared/deployments/1301.json";
import base from "../../shared/deployments/84532.json";
import lasna from "../../shared/deployments/5318007.json";

export const SYSTEM_CONTRACT = "0x8888888888888888888888888888888888888888" as Address;

export interface RouteChainConfig {
  id: number;
  name: string;
  short: string;
  rpc: string;
  /** max eth_getLogs span (adaptive: halves on errors) */
  maxChunk: bigint;
  explorer: string;
  callbackProxy: Address;
  escrow?: Address;
  settler?: Address;
  inputToken?: Address;
  outputToken?: Address;
  escrowStartBlock?: bigint;
}

export interface ReactiveChainConfig {
  id: number;
  name: string;
  short: string;
  rpc: string;
  explorer: string;
  maxChunk: bigint;
  reactive: Address;
  startBlock: bigint;
}

type Deployment = Partial<Record<"IntentEscrow" | "FillSettler" | "TestWETH" | "TestUSDC", string>> & {
  escrowStartBlock?: number;
  startBlock?: number;
};

function routeChain(
  d: Deployment,
  id: number,
  name: string,
  short: string,
  rpc: string,
  maxChunk: bigint,
  explorer: string,
  callbackProxy: Address,
): RouteChainConfig {
  const start = d.escrowStartBlock ?? d.startBlock;
  return {
    id,
    name,
    short,
    rpc,
    maxChunk,
    explorer,
    callbackProxy,
    escrow: d.IntentEscrow as Address | undefined,
    settler: d.FillSettler as Address | undefined,
    inputToken: d.TestWETH as Address | undefined,
    outputToken: d.TestUSDC as Address | undefined,
    escrowStartBlock: d.IntentEscrow && start !== undefined ? BigInt(start) : undefined,
  };
}

export interface Config {
  routeChains: RouteChainConfig[];
  reactive: ReactiveChainConfig;
  deploymentKey: string;
}

export function loadConfig(env: Env): Config {
  const routeChains = [
    routeChain(unichain as Deployment, 1301, "Unichain Sepolia", "Unichain", env.UNICHAIN_RPC_URL, BigInt(env.UNICHAIN_LOG_CHUNK),
      "https://sepolia.uniscan.xyz", "0x775c9B990ADe401060B78D0e98684eEf8d2466C1"),
    routeChain(base as Deployment, 84532, "Base Sepolia", "Base", env.BASE_RPC_URL, BigInt(env.BASE_LOG_CHUNK),
      "https://sepolia.basescan.org", "0x476F44b11F5C942c58f4c8E3d0300E5710743585"),
  ];
  const reactive: ReactiveChainConfig = {
    id: 5318007,
    name: "Reactive Lasna",
    short: "Lasna",
    rpc: env.LASNA_RPC_URL,
    explorer: "https://lasna.reactscan.net",
    maxChunk: BigInt(env.LASNA_LOG_CHUNK ?? "5000"),
    reactive: (lasna as { RecoilReactive: string }).RecoilReactive as Address,
    startBlock: BigInt((lasna as { startBlock: number }).startBlock),
  };
  const deploymentKey = JSON.stringify([reactive.reactive, ...routeChains.map((c) => [c.id, c.escrow, c.settler])]);
  return { routeChains, reactive, deploymentKey };
}
