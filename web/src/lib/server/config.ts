import "server-only";

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Address } from "viem";

const repoRoot = path.resolve(process.cwd(), "..");

// RPC URLs live in recoil/.env and stay on the server (never NEXT_PUBLIC_*).
const envPath = path.join(repoRoot, ".env");
if (!process.env.BASE_SEPOLIA_RPC_URL && existsSync(envPath)) process.loadEnvFile(envPath);

function env(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Missing ${name}. Set it in recoil/.env (see .env.example).`);
  return v;
}

function deployment(chainId: number): Record<string, string | number> {
  const p = path.join(repoRoot, "shared/deployments", `${chainId}.json`);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {};
}

export const SYSTEM_CONTRACT = "0x8888888888888888888888888888888888888888" as Address;
export const DATA_DIR = path.join(process.cwd(), ".data");

export interface RouteChainConfig {
  id: number;
  name: string;
  short: string;
  rpc: string;
  logsRpc: string;
  /** max eth_getLogs span on logsRpc; the indexer halves on errors */
  maxChunk: bigint;
  explorer: string;
  callbackProxy: Address;
  escrow?: Address;
  settler?: Address;
  inputToken?: Address;
  outputToken?: Address;
  /** where history scanning starts: the escrow's deploy block (or head, if this chain has no escrow) */
  escrowStartBlock?: bigint;
}

function routeChain(
  id: number,
  name: string,
  short: string,
  rpc: string,
  logsRpc: string,
  maxChunk: bigint,
  explorer: string,
  callbackProxy: Address,
): RouteChainConfig {
  const d = deployment(id);
  const escrowStart = d.escrowStartBlock ?? d.startBlock;
  return {
    id,
    name,
    short,
    rpc,
    logsRpc,
    maxChunk,
    explorer,
    callbackProxy,
    escrow: d.IntentEscrow as Address | undefined,
    settler: d.FillSettler as Address | undefined,
    inputToken: d.TestWETH as Address | undefined,
    outputToken: d.TestUSDC as Address | undefined,
    escrowStartBlock: d.IntentEscrow && escrowStart !== undefined ? BigInt(escrowStart as number) : undefined,
  };
}

const unichainRpc = env("UNICHAIN_SEPOLIA_RPC_URL", "https://sepolia.unichain.org");

/** The track routes: Unichain Sepolia <-> Base Sepolia. */
export const routeChains: RouteChainConfig[] = [
  routeChain(
    1301,
    "Unichain Sepolia",
    "Unichain",
    unichainRpc,
    // Log scans stay on the public RPC (1000-block ranges) even if a private RPC is set for reads.
    process.env.UNICHAIN_SEPOLIA_LOGS_RPC_URL ?? "https://sepolia.unichain.org",
    BigInt(process.env.UNICHAIN_SEPOLIA_LOG_CHUNK ?? 1000),
    "https://sepolia.uniscan.xyz",
    "0x775c9B990ADe401060B78D0e98684eEf8d2466C1",
  ),
  routeChain(
    84532,
    "Base Sepolia",
    "Base",
    env("BASE_SEPOLIA_RPC_URL"),
    process.env.BASE_SEPOLIA_LOGS_RPC_URL ?? "https://sepolia.base.org",
    BigInt(process.env.BASE_SEPOLIA_LOG_CHUNK ?? 100),
    "https://sepolia.basescan.org",
    "0x476F44b11F5C942c58f4c8E3d0300E5710743585",
  ),
];

const reactiveDeployment = deployment(5318007);

export const reactiveChain = {
  id: 5318007,
  name: "Reactive Lasna",
  short: "Lasna",
  rpc: env("LASNA_RPC_URL", "https://lasna-rpc.rnk.dev/"),
  explorer: "https://lasna.reactscan.net",
  maxChunk: BigInt(process.env.LASNA_LOG_CHUNK ?? 5000),
  reactive: reactiveDeployment.RecoilReactive as Address,
  startBlock: BigInt(reactiveDeployment.startBlock as number),
};

export const routeChainById = (id: number) => routeChains.find((c) => c.id === id);

/** Changes when any deployed address changes; a persisted index for other contracts is discarded. */
export const deploymentKey = JSON.stringify([
  reactiveChain.reactive,
  ...routeChains.map((c) => [c.id, c.escrow, c.settler]),
]);
