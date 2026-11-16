import {
  createPublicClient,
  createWalletClient,
  http,
  maxUint256,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia, sepolia } from "viem/chains";

import { FillSettlerAbi, IntentEscrowAbi, TestTokenAbi } from "../../shared/abis/index.js";
import { config, DEST_CHAIN_ID, ORIGIN_CHAIN_ID } from "./config.js";
import { evaluate, type Intent } from "./evaluate.js";

const STATUS = ["None", "Open", "Settled", "Refunded"] as const;

const log = (tag: string, msg: string) => console.log(`${new Date().toISOString()} [${tag}] ${msg}`);
const short = (h: string) => `${h.slice(0, 10)}…`;

const account = privateKeyToAccount(config.solverKey);
const repayTo = config.repayTo ?? account.address;

const origin = createPublicClient({ chain: sepolia, transport: http(config.originRpc) });
const dest = createPublicClient({ chain: baseSepolia, transport: http(config.destRpc) });
const destWallet = createWalletClient({ account, chain: baseSepolia, transport: http(config.destRpc) });

const seen = new Set<Hex>();
const pending = new Map<Hex, { filledAt: number }>();
const decimals: Record<string, number> = {};

async function loadDecimals() {
  for (const [input, output] of Object.entries(config.pairs)) {
    decimals[input] = await origin.readContract({ address: input as Address, abi: TestTokenAbi, functionName: "decimals" });
    decimals[output.toLowerCase()] = await dest.readContract({ address: output, abi: TestTokenAbi, functionName: "decimals" });
  }
}

async function ensureLiquidity(token: Address, amount: bigint) {
  const balance = await dest.readContract({ address: token, abi: TestTokenAbi, functionName: "balanceOf", args: [account.address] });
  if (balance < amount) {
    if (!config.demoMint) throw new Error(`insufficient ${token} balance: have ${balance}, need ${amount}`);
    const hash = await destWallet.writeContract({ address: token, abi: TestTokenAbi, functionName: "mint", args: [account.address, amount * 10n] });
    await dest.waitForTransactionReceipt({ hash });
    log("liquidity", `minted ${amount * 10n} test tokens (${short(hash)})`);
  }
  const allowance = await dest.readContract({ address: token, abi: TestTokenAbi, functionName: "allowance", args: [account.address, config.settler] });
  if (allowance < amount) {
    const hash = await destWallet.writeContract({ address: token, abi: TestTokenAbi, functionName: "approve", args: [config.settler, maxUint256] });
    await dest.waitForTransactionReceipt({ hash });
    log("liquidity", `approved settler (${short(hash)})`);
  }
}

async function handleIntent(intentHash: Hex, intent: Intent) {
  if (seen.has(intentHash)) return;
  seen.add(intentHash);
  log("intent", `${short(intentHash)} opened: ${intent.inputAmount} in -> min ${intent.minOutput} out`);

  const [status] = await origin.readContract({ address: config.escrow, abi: IntentEscrowAbi, functionName: "orders", args: [intentHash] });
  if (status !== 1) return log("skip", `${short(intentHash)} status ${STATUS[status]}`);

  const filledBy = await dest.readContract({ address: config.settler, abi: FillSettlerAbi, functionName: "filledBy", args: [intentHash] });
  if (filledBy !== zeroAddress) return log("skip", `${short(intentHash)} already filled by ${filledBy}`);

  const decision = evaluate(intent, {
    originChainId: ORIGIN_CHAIN_ID,
    destChainId: DEST_CHAIN_ID,
    escrow: config.escrow,
    settler: config.settler,
    pairs: config.pairs,
    decimals,
    price: config.price,
    minEdgeBps: config.minEdgeBps,
    deadlineBufferSec: config.deadlineBufferSec,
    nowSec: BigInt(Math.floor(Date.now() / 1000)),
  });
  if (!decision.fill) return log("skip", `${short(intentHash)} ${decision.reason}`);

  await ensureLiquidity(intent.outputToken, decision.amountOut);

  // Simulate first so a lost race (someone else filled) fails cheaply.
  const { request } = await dest.simulateContract({
    account,
    address: config.settler,
    abi: FillSettlerAbi,
    functionName: "fill",
    args: [intent, repayTo, decision.amountOut],
  });
  const hash = await destWallet.writeContract(request);
  const receipt = await dest.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") return log("error", `${short(intentHash)} fill reverted (${hash})`);

  pending.set(intentHash, { filledAt: Date.now() });
  log("fill", `${short(intentHash)} filled on Base Sepolia, ${decision.amountOut} out (max ${decision.maxOutput}) tx ${hash}`);
}

async function checkSettlements() {
  for (const [intentHash, { filledAt }] of pending) {
    const [status] = await origin.readContract({ address: config.escrow, abi: IntentEscrowAbi, functionName: "orders", args: [intentHash] });
    const waited = Math.round((Date.now() - filledAt) / 1000);
    if (status === 2) {
      pending.delete(intentHash);
      log("settled", `${short(intentHash)} repaid on Sepolia ~${waited}s after fill confirmed ✅`);
    } else if (Date.now() - filledAt > config.settleTimeoutMs) {
      pending.delete(intentHash);
      log("warn", `${short(intentHash)} not settled after ${waited}s (status ${STATUS[status]}). Check reactive/escrow funding.`);
    }
  }
}

async function main() {
  await loadDecimals();
  log("boot", `solver ${account.address}, repay to ${repayTo}`);
  log("boot", `escrow ${config.escrow} (Sepolia) -> settler ${config.settler} (Base Sepolia), price ${config.price}, edge ${config.minEdgeBps}bps`);

  let cursor = (await origin.getBlockNumber()) - config.lookback;

  for (;;) {
    try {
      const head = await origin.getBlockNumber();
      while (cursor <= head) {
        const to = cursor + config.logChunk - 1n < head ? cursor + config.logChunk - 1n : head;
        const events = await origin.getContractEvents({
          address: config.escrow,
          abi: IntentEscrowAbi,
          eventName: "IntentOpened",
          fromBlock: cursor,
          toBlock: to,
        });
        for (const ev of events) {
          const { intentHash, intent } = ev.args;
          if (!intentHash || !intent) continue;
          try {
            await handleIntent(intentHash, intent as Intent);
          } catch (err) {
            log("error", `${short(intentHash)} ${(err as Error).message.split("\n")[0]}`);
          }
        }
        cursor = to + 1n; // only advance once the chunk was fully processed
      }
      await checkSettlements();
    } catch (err) {
      log("error", `poll failed, retrying: ${(err as Error).message.split("\n")[0]}`);
    }
    await new Promise((r) => setTimeout(r, config.pollMs));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
