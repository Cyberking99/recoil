import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Address, Chain, Hex } from "viem";
import { baseSepolia, unichainSepolia } from "viem/chains";

const root = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url)); // recoil/<p>

const envPath = root(".env");
if (existsSync(envPath)) process.loadEnvFile(envPath);

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var ${name} (see .env.example)`);
  return v;
}

export interface RouteChain {
  id: number;
  name: string;
  chain: Chain;
  /** RPC for reads and transactions */
  rpc: string;
  /** RPC for eth_getLogs scans (often a different provider with a wider block-range limit) */
  logsRpc: string;
  /** max eth_getLogs span on logsRpc */
  logChunk: bigint;
  escrow?: Address;
  settler?: Address;
  weth?: Address; // intent input token
  usdc?: Address; // intent output token
}

function deployment(chainId: number): Record<string, string> {
  const p = root(`shared/deployments/${chainId}.json`);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {};
}

function routeChain(chain: Chain, rpc: string, logsRpc: string, logChunk: bigint): RouteChain {
  const d = deployment(chain.id);
  return {
    id: chain.id,
    name: chain.name,
    chain,
    rpc,
    logsRpc,
    logChunk,
    escrow: d.IntentEscrow as Address | undefined,
    settler: d.FillSettler as Address | undefined,
    weth: d.TestWETH as Address | undefined,
    usdc: d.TestUSDC as Address | undefined,
  };
}

const unichainRpc = process.env.UNICHAIN_SEPOLIA_RPC_URL ?? "https://sepolia.unichain.org";

/** The track routes: Unichain Sepolia <-> Base Sepolia. */
export const CHAINS: RouteChain[] = [
  routeChain(
    unichainSepolia,
    unichainRpc,
    // Log scans stay on the public RPC (1000-block ranges) even if a private RPC is set for reads/txs.
    process.env.UNICHAIN_SEPOLIA_LOGS_RPC_URL ?? "https://sepolia.unichain.org",
    BigInt(process.env.UNICHAIN_SEPOLIA_LOG_CHUNK ?? 1000),
  ),
  routeChain(
    baseSepolia,
    required("BASE_SEPOLIA_RPC_URL"),
    process.env.BASE_SEPOLIA_LOGS_RPC_URL ?? "https://sepolia.base.org",
    BigInt(process.env.BASE_SEPOLIA_LOG_CHUNK ?? 100),
  ),
];

export const chainById = (id: number | bigint) => CHAINS.find((c) => c.id === Number(id));

/**
 * What this solver will fill: origin input token -> destination output token, keyed by
 * `${originChainId}:${inputToken}` (lowercase). Every origin with an escrow pairs with every other chain's settler.
 */
export function buildPairs(): Record<string, { destChainId: number; outputToken: Address }> {
  const pairs: Record<string, { destChainId: number; outputToken: Address }> = {};
  for (const o of CHAINS) {
    if (!o.escrow || !o.weth) continue;
    for (const d of CHAINS) {
      if (d.id === o.id || !d.settler || !d.usdc) continue;
      pairs[`${o.id}:${o.weth.toLowerCase()}`] = { destChainId: d.id, outputToken: d.usdc };
    }
  }
  return pairs;
}

export const config = {
  solverKey: (process.env.SOLVER_PRIVATE_KEY ?? required("PRIVATE_KEY")) as Hex,
  repayTo: process.env.SOLVER_REPAY_TO as Address | undefined,

  /** output units per 1 input unit (human units), e.g. 2600 tUSDC per tWETH */
  price: Number(process.env.SOLVER_PRICE ?? 2600),
  /** minimum edge kept by the solver, in basis points of the quoted output */
  minEdgeBps: BigInt(process.env.SOLVER_MIN_EDGE_BPS ?? 50),
  /** skip intents expiring within this many seconds (fill must land before fillDeadline) */
  deadlineBufferSec: BigInt(process.env.SOLVER_DEADLINE_BUFFER_SEC ?? 30),
  /** mint test tokens when the solver's balance is short (testnet TestToken only) */
  demoMint: (process.env.SOLVER_DEMO_MINT ?? "true") === "true",

  /** poll interval; Unichain makes 1s blocks and Base 200ms ones. Public RPCs rate-limit below ~1s. */
  pollMs: Number(process.env.SOLVER_POLL_MS ?? 1500),
  /** transient fill failures are retried this many times (until the deadline) */
  maxRetries: Number(process.env.SOLVER_MAX_RETRIES ?? 20),
  /** on boot, scan this many seconds back for intents opened while the solver was down */
  lookbackSec: Number(process.env.SOLVER_LOOKBACK_SEC ?? 120),
  settleTimeoutMs: Number(process.env.SOLVER_SETTLE_TIMEOUT_MS ?? 5 * 60_000),
};
