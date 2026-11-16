import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Address, Hex } from "viem";

const root = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url)); // recoil/<p>

const envPath = root(".env");
if (existsSync(envPath)) process.loadEnvFile(envPath);

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var ${name} (see .env.example)`);
  return v;
}

function deployment(chainId: number): Record<string, Address> {
  return JSON.parse(readFileSync(root(`shared/deployments/${chainId}.json`), "utf8"));
}

export const ORIGIN_CHAIN_ID = 11155111; // Sepolia
export const DEST_CHAIN_ID = 84532; // Base Sepolia

const origin = deployment(ORIGIN_CHAIN_ID);
const dest = deployment(DEST_CHAIN_ID);

export const config = {
  originRpc: required("SEPOLIA_RPC_URL"),
  destRpc: required("BASE_SEPOLIA_RPC_URL"),
  solverKey: (process.env.SOLVER_PRIVATE_KEY ?? required("PRIVATE_KEY")) as Hex,
  repayTo: process.env.SOLVER_REPAY_TO as Address | undefined,

  escrow: origin.IntentEscrow,
  settler: dest.FillSettler,
  /** origin input token => destination output token the solver is willing to provide */
  pairs: { [origin.TestWETH.toLowerCase()]: dest.TestUSDC } as Record<string, Address>,

  /** output units per 1 input unit (human units), e.g. 2600 tUSDC per tWETH */
  price: Number(process.env.SOLVER_PRICE ?? 2600),
  /** minimum edge kept by the solver, in basis points of the quoted output */
  minEdgeBps: BigInt(process.env.SOLVER_MIN_EDGE_BPS ?? 50),
  /** skip intents expiring within this many seconds (fill must land before fillDeadline) */
  deadlineBufferSec: BigInt(process.env.SOLVER_DEADLINE_BUFFER_SEC ?? 30),
  /** mint test tokens when the solver's balance is short (testnet TestToken only) */
  demoMint: (process.env.SOLVER_DEMO_MINT ?? "true") === "true",

  pollMs: Number(process.env.SOLVER_POLL_MS ?? 6000),
  /** eth_getLogs block span per request (free-tier RPCs often cap at 10) */
  logChunk: BigInt(process.env.SOLVER_LOG_CHUNK ?? 10),
  /** on boot, scan this many blocks back for intents opened while the solver was down */
  lookback: BigInt(process.env.SOLVER_LOOKBACK ?? 30),
  settleTimeoutMs: Number(process.env.SOLVER_SETTLE_TIMEOUT_MS ?? 5 * 60_000),
};
