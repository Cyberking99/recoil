import {
  createPublicClient,
  createWalletClient,
  http,
  maxUint256,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { FillSettlerAbi, IntentEscrowAbi, TestTokenAbi } from "../../shared/abis/index.js";
import { buildPairs, chainById, CHAINS, config, type RouteChain } from "./config.js";
import { evaluate, type Intent } from "./evaluate.js";

const STATUS = ["None", "Open", "Settled", "Refunded"] as const;

const log = (tag: string, msg: string) => console.log(`${new Date().toISOString()} [${tag}] ${msg}`);
const short = (h: string) => `${h.slice(0, 10)}…`;
const errMsg = (err: unknown) => (err as Error).message.split("\n")[0];

const account = privateKeyToAccount(config.solverKey);
const repayTo = config.repayTo ?? account.address;

interface Clients {
  rc: RouteChain;
  pub: PublicClient; // reads + receipts
  logs: PublicClient; // eth_getLogs scans
  wallet: WalletClient;
  cursor: bigint;
  /** current eth_getLogs span; halves on RPC errors, grows back to rc.logChunk */
  chunk: bigint;
}

const clients = new Map<number, Clients>();
for (const rc of CHAINS) {
  clients.set(rc.id, {
    rc,
    pub: createPublicClient({ chain: rc.chain, transport: http(rc.rpc) }) as PublicClient,
    logs: createPublicClient({ chain: rc.chain, transport: http(rc.logsRpc) }) as PublicClient,
    wallet: createWalletClient({ account, chain: rc.chain, transport: http(rc.rpc) }),
    cursor: 0n,
    chunk: rc.logChunk,
  });
}
const c = (id: number | bigint) => {
  const x = clients.get(Number(id));
  if (!x) throw new Error(`no client for chain ${id}`);
  return x;
};

const pairs = buildPairs();
const decimals: Record<string, number> = {};
const seen = new Set<Hex>();
/** Intents whose fill attempt failed transiently (RPC error, race): retried every loop until their deadline. */
const retries = new Map<Hex, { intent: Intent; openedAt: number; attempts: number }>();
const pending = new Map<Hex, { originChainId: number; openedAt: number; filledAt: number }>();

async function loadDecimals() {
  for (const rc of CHAINS) {
    for (const token of [rc.weth, rc.usdc]) {
      if (!token) continue;
      decimals[`${rc.id}:${token.toLowerCase()}`] = await c(rc.id).pub.readContract({
        address: token,
        abi: TestTokenAbi,
        functionName: "decimals",
      });
    }
  }
}

async function ensureLiquidity(dest: Clients, token: Address, amount: bigint) {
  const settler = dest.rc.settler!;
  const balance = await dest.pub.readContract({ address: token, abi: TestTokenAbi, functionName: "balanceOf", args: [account.address] });
  if (balance < amount) {
    if (!config.demoMint) throw new Error(`insufficient ${token} balance on ${dest.rc.name}: have ${balance}, need ${amount}`);
    const hash = await dest.wallet.writeContract({ account, chain: dest.rc.chain, address: token, abi: TestTokenAbi, functionName: "mint", args: [account.address, amount * 10n] });
    await dest.pub.waitForTransactionReceipt({ hash });
    log("liquidity", `minted ${amount * 10n} test tokens on ${dest.rc.name} (${short(hash)})`);
  }
  const allowance = await dest.pub.readContract({ address: token, abi: TestTokenAbi, functionName: "allowance", args: [account.address, settler] });
  if (allowance < amount) {
    const hash = await dest.wallet.writeContract({ account, chain: dest.rc.chain, address: token, abi: TestTokenAbi, functionName: "approve", args: [settler, maxUint256] });
    await dest.pub.waitForTransactionReceipt({ hash });
    log("liquidity", `approved settler on ${dest.rc.name} (${short(hash)})`);
  }
}

async function handleIntent(intentHash: Hex, intent: Intent, openedAt: number, isRetry = false) {
  if (seen.has(intentHash) && !isRetry) return;
  seen.add(intentHash);
  const origin = c(intent.originChainId);
  const destRc = chainById(intent.destChainId);
  log("intent", `${short(intentHash)} ${origin.rc.name} -> ${destRc?.name ?? intent.destChainId}: ${intent.inputAmount} in, min ${intent.minOutput} out`);
  if (!destRc) return log("skip", `${short(intentHash)} destination chain ${intent.destChainId} not served`);
  const dest = c(destRc.id);

  const [status] = await origin.pub.readContract({ address: origin.rc.escrow!, abi: IntentEscrowAbi, functionName: "orders", args: [intentHash] });
  if (status !== 1) return log("skip", `${short(intentHash)} status ${STATUS[status]}`);

  if (!dest.rc.settler) return log("skip", `${short(intentHash)} no settler on ${dest.rc.name}`);
  const filledBy = await dest.pub.readContract({ address: dest.rc.settler, abi: FillSettlerAbi, functionName: "filledBy", args: [intentHash] });
  if (filledBy !== zeroAddress) return log("skip", `${short(intentHash)} already filled by ${filledBy}`);

  const decision = evaluate(intent, {
    escrows: Object.fromEntries(CHAINS.filter((x) => x.escrow).map((x) => [x.id, x.escrow!])),
    settlers: Object.fromEntries(CHAINS.filter((x) => x.settler).map((x) => [x.id, x.settler!])),
    pairs,
    decimals,
    price: config.price,
    minEdgeBps: config.minEdgeBps,
    deadlineBufferSec: config.deadlineBufferSec,
    nowSec: BigInt(Math.floor(Date.now() / 1000)),
  });
  if (!decision.fill) return log("skip", `${short(intentHash)} ${decision.reason}`);

  await ensureLiquidity(dest, intent.outputToken, decision.amountOut);

  // Simulate first so a lost race (someone else filled) fails cheaply.
  const { request } = await dest.pub.simulateContract({
    account,
    address: dest.rc.settler,
    abi: FillSettlerAbi,
    functionName: "fill",
    args: [intent, repayTo, decision.amountOut],
  });
  const hash = await dest.wallet.writeContract(request);
  const receipt = await dest.pub.waitForTransactionReceipt({ hash, pollingInterval: 250 });
  if (receipt.status !== "success") return log("error", `${short(intentHash)} fill reverted (${hash})`);

  pending.set(intentHash, { originChainId: origin.rc.id, openedAt, filledAt: Date.now() });
  log("fill", `${short(intentHash)} filled on ${dest.rc.name}, ${decision.amountOut} out (max ${decision.maxOutput}) tx ${hash}`);
}

async function checkSettlements() {
  for (const [intentHash, p] of pending) {
    const origin = c(p.originChainId);
    const [status] = await origin.pub.readContract({ address: origin.rc.escrow!, abi: IntentEscrowAbi, functionName: "orders", args: [intentHash] });
    const waited = ((Date.now() - p.filledAt) / 1000).toFixed(1);
    if (status === 2) {
      pending.delete(intentHash);
      log("settled", `${short(intentHash)} repaid on ${origin.rc.name} ~${waited}s after fill confirmed ✅`);
    } else if (Date.now() - p.filledAt > config.settleTimeoutMs) {
      pending.delete(intentHash);
      log("warn", `${short(intentHash)} not settled after ${waited}s (status ${STATUS[status]}). Check reactive/escrow funding.`);
    }
  }
}

/** Scans one origin chain's escrow for new IntentOpened events. */
async function pollOrigin(o: Clients) {
  const head = await o.logs.getBlockNumber();
  while (o.cursor <= head) {
    const to = o.cursor + o.chunk - 1n < head ? o.cursor + o.chunk - 1n : head;
    let events;
    try {
      events = await o.logs.getContractEvents({
        address: o.rc.escrow!,
        abi: IntentEscrowAbi,
        eventName: "IntentOpened",
        fromBlock: o.cursor,
        toBlock: to,
      });
    } catch (err) {
      // Range rejected or flaky RPC: shrink the span and try again next loop.
      if (o.chunk > 1n) o.chunk = o.chunk / 2n;
      throw err;
    }
    if (o.chunk < o.rc.logChunk) o.chunk = o.chunk * 2n > o.rc.logChunk ? o.rc.logChunk : o.chunk * 2n;
    for (const ev of events) {
      const { intentHash, intent } = ev.args;
      if (!intentHash || !intent) continue;
      await attempt(intentHash, intent as Intent, Date.now(), false);
    }
    o.cursor = to + 1n; // only advance once the chunk was fully processed
  }
}

/** Runs handleIntent; transient failures go to the retry queue instead of being dropped. */
async function attempt(intentHash: Hex, intent: Intent, openedAt: number, isRetry: boolean) {
  try {
    await handleIntent(intentHash, intent, openedAt, isRetry);
    retries.delete(intentHash);
  } catch (err) {
    const r = retries.get(intentHash) ?? { intent, openedAt, attempts: 0 };
    r.attempts++;
    const expired = BigInt(intent.fillDeadline) <= BigInt(Math.floor(Date.now() / 1000)) + config.deadlineBufferSec;
    if (expired || r.attempts > config.maxRetries) {
      retries.delete(intentHash);
      log("error", `${short(intentHash)} giving up after ${r.attempts} attempt(s): ${errMsg(err)}`);
    } else {
      retries.set(intentHash, r);
      log("retry", `${short(intentHash)} attempt ${r.attempts} failed (${errMsg(err)}); will retry`);
    }
  }
}

async function runRetries() {
  for (const [intentHash, r] of retries) await attempt(intentHash, r.intent, r.openedAt, true);
}

/** Converts the lookback window from seconds to blocks using the chain's recent block time. */
async function startBlock(o: Clients): Promise<bigint> {
  const head = await o.pub.getBlock();
  const past = await o.pub.getBlock({ blockNumber: head.number > 100n ? head.number - 100n : 0n });
  const secPerBlock = Math.max(0.05, Number(head.timestamp - past.timestamp) / Number(head.number - past.number || 1n));
  const back = BigInt(Math.ceil(config.lookbackSec / secPerBlock));
  return head.number > back ? head.number - back : 0n;
}

async function main() {
  const origins = [...clients.values()].filter((x) => x.rc.escrow);
  if (origins.length === 0) throw new Error("No IntentEscrow found in shared/deployments for Unichain Sepolia / Base Sepolia. Deploy first.");

  await loadDecimals();
  log("boot", `solver ${account.address}, repay to ${repayTo}, price ${config.price}, edge ${config.minEdgeBps}bps`);
  for (const [k, v] of Object.entries(pairs)) {
    const [oid] = k.split(":");
    log("boot", `route ${chainById(Number(oid))?.name} -> ${chainById(v.destChainId)?.name}`);
  }
  for (const o of origins) o.cursor = await startBlock(o);

  for (;;) {
    await Promise.all(
      origins.map((o) => pollOrigin(o).catch((err) => log("error", `${o.rc.name} poll failed, retrying: ${errMsg(err)}`))),
    );
    await runRetries();
    await checkSettlements().catch((err) => log("error", `settlement check failed: ${errMsg(err)}`));
    await new Promise((r) => setTimeout(r, config.pollMs));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
