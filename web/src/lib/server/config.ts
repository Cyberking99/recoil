import "server-only";

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Address } from "viem";

const repoRoot = path.resolve(process.cwd(), "..");

// RPC URLs live in recoil/.env and stay on the server (never NEXT_PUBLIC_*).
const envPath = path.join(repoRoot, ".env");
if (!process.env.SEPOLIA_RPC_URL && existsSync(envPath)) process.loadEnvFile(envPath);

function env(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Missing ${name}. Set it in recoil/.env (see .env.example).`);
  return v;
}

function deployment(chainId: number): Record<string, string | number> {
  return JSON.parse(readFileSync(path.join(repoRoot, "shared/deployments", `${chainId}.json`), "utf8"));
}

const origin = deployment(11155111);
const dest = deployment(84532);
const reactive = deployment(5318007);

export const SYSTEM_CONTRACT = "0x8888888888888888888888888888888888888888" as Address;

export const chains = {
  origin: {
    key: "origin" as const,
    name: "Sepolia",
    chainId: 11155111,
    rpc: env("SEPOLIA_RPC_URL"),
    explorer: "https://sepolia.etherscan.io",
    startBlock: BigInt(origin.startBlock as number),
    /** max eth_getLogs span this RPC accepts; the indexer halves on errors */
    maxChunk: BigInt(process.env.SEPOLIA_LOG_CHUNK ?? 10),
  },
  dest: {
    key: "dest" as const,
    name: "Base Sepolia",
    chainId: 84532,
    rpc: env("BASE_SEPOLIA_RPC_URL"),
    explorer: "https://sepolia.basescan.org",
    startBlock: BigInt(dest.startBlock as number),
    maxChunk: BigInt(process.env.BASE_SEPOLIA_LOG_CHUNK ?? 10),
    // ~0.2s blocks on Base Sepolia: fill history is recovered via Lasna; only new blocks are tailed.
  },
  reactive: {
    key: "reactive" as const,
    name: "Reactive Lasna",
    chainId: 5318007,
    rpc: env("LASNA_RPC_URL", "https://lasna-rpc.rnk.dev/"),
    explorer: "https://lasna.reactscan.net",
    startBlock: BigInt(reactive.startBlock as number),
    maxChunk: BigInt(process.env.LASNA_LOG_CHUNK ?? 5000),
  },
};

export const contracts = {
  escrow: origin.IntentEscrow as Address,
  inputToken: origin.TestWETH as Address,
  settler: dest.FillSettler as Address,
  outputToken: dest.TestUSDC as Address,
  reactive: reactive.RecoilReactive as Address,
  callbackProxy: env("SEPOLIA_CALLBACK_PROXY", "0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4") as Address,
};
