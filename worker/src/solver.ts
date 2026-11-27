import { createWalletClient, maxUint256, type Address, type Chain, type Hex, type PublicClient, type Transport } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { baseSepolia, unichainSepolia } from "viem/chains";

import { FillSettlerAbi } from "../../shared/abis/FillSettler";
import { IntentEscrowAbi } from "../../shared/abis/IntentEscrow";
import { TestTokenAbi } from "../../shared/abis/TestToken";
import { evaluate, type Intent } from "../../solver/src/evaluate";
import type { SolverActivity, SolverInfo } from "../../web/src/lib/types";
import type { Config } from "./config";

/*
 * Hosted solver: fills open intents from inside the indexer's alarm loop, so anyone opening an intent from the
 * dashboard gets filled without a separate bot. Same decision logic as solver/ (evaluate.ts).
 *
 * Built around the per-tick subrequest budget: it never waits for receipts. A fill is sent and then left to
 * the indexer, which sees the Filled event (or, if it never lands, the solver retries after FILL_RETRY_MS).
 * Test-token liquidity (mint + approve) is topped up in one tick and used from the next.
 *
 * It is also the keeper: an intent nobody filled is refunded to its user (IntentEscrow.refund is permissionless)
 * as soon as fillDeadline + SETTLEMENT_GRACE has passed, so users never have to come back for their tokens.
 */

const VIEM_CHAINS: Record<number, Chain> = { [unichainSepolia.id]: unichainSepolia, [baseSepolia.id]: baseSepolia };

/** Wait this long for the indexer to see a sent fill before trying again. */
const FILL_RETRY_MS = 45_000;
const MAX_ATTEMPTS = 4;
/** Skip intents expiring within this many seconds (the fill must land before fillDeadline). */
const DEADLINE_BUFFER_SEC = 20n;
/** Re-read on-chain balances at least this often; in between, track them locally. */
const BALANCE_TTL_MS = 5 * 60_000;
/** Give a mint/approve this long to be mined before relying on it. */
const LIQUIDITY_SETTLE_MS = 4_000;
/** Mint this multiple of the needed amount, so top-ups are rare. */
const MINT_MULTIPLE = 1_000n;
/** Retry a refund that hasn't shown up in the index after this long. */
const REFUND_RETRY_MS = 60_000;
const MAX_REFUND_ATTEMPTS = 3;
/** Recent decisions kept for the dashboard / API. */
const ACTIVITY_SIZE = 40;

export interface FillJob {
  hash: Hex;
  intent: Intent;
}

export interface RefundJob {
  hash: Hex;
  originChainId: number;
}

interface Attempt {
  at: number;
  attempts: number;
  tx?: Hex;
}

interface Liquidity {
  balance: bigint;
  approved: boolean;
  checkedAt: number;
  /** a mint/approve was just sent: wait before filling */
  busyUntil: number;
}

export class Solver {
  readonly account: PrivateKeyAccount;
  private attempts = new Map<Hex, Attempt>();
  private refunds = new Map<Hex, Attempt>();
  private activity: SolverActivity[] = [];
  private liquidity = new Map<string, Liquidity>();
  private lastError?: string;

  constructor(
    key: Hex,
    private cfg: Config,
    private pub: (chainId: number) => PublicClient | undefined,
    private transport: (rpc: string) => Transport,
    private price: number,
    private minEdgeBps: bigint,
    saved: SolverActivity[] = [],
    private persist: (activity: SolverActivity[]) => void = () => {},
  ) {
    this.account = privateKeyToAccount(key);
    this.activity = saved.slice(0, ACTIVITY_SIZE);
  }

  info(): SolverInfo {
    return {
      address: this.account.address,
      price: this.price,
      minEdgeBps: Number(this.minEdgeBps),
      lastError: this.lastError,
      activity: this.activity,
    };
  }

  private log(a: Omit<SolverActivity, "at" | "url">) {
    const explorer = a.tx && a.chainId ? this.cfg.routeChains.find((c) => c.id === a.chainId)?.explorer : undefined;
    this.activity.unshift({ at: Date.now(), ...a, url: explorer ? `${explorer}/tx/${a.tx}` : undefined });
    if (this.activity.length > ACTIVITY_SIZE) this.activity.length = ACTIVITY_SIZE;
    this.persist(this.activity);
  }

  /** Keeper: refund expired, unfilled intents on their origin chain. Budget errors propagate. */
  async refund(jobs: RefundJob[], isBudget: (e: unknown) => boolean) {
    const now = Date.now();
    for (const job of jobs) {
      const prev = this.refunds.get(job.hash);
      if (prev && (prev.attempts >= MAX_REFUND_ATTEMPTS || now - prev.at < REFUND_RETRY_MS)) continue;
      const origin = this.cfg.routeChains.find((c) => c.id === job.originChainId);
      const chain = VIEM_CHAINS[job.originChainId];
      if (!origin?.escrow || !chain) continue;
      const attempts = (prev?.attempts ?? 0) + 1;
      try {
        const wallet = createWalletClient({ account: this.account, chain, transport: this.transport(origin.rpc) });
        // estimateGas doubles as the simulation: NotRefundable (already settled/refunded) throws here.
        const tx = await wallet.writeContract({
          account: this.account,
          chain,
          address: origin.escrow,
          abi: IntentEscrowAbi,
          functionName: "refund",
          args: [job.hash],
        });
        this.refunds.set(job.hash, { at: now, attempts, tx });
        this.log({ kind: "refund", intent: job.hash, chainId: job.originChainId, detail: `Expired unfilled: refunded on ${origin.short}`, tx });
        console.log(`[keeper] refund sent ${job.hash} on ${origin.name}: ${tx}`);
      } catch (err) {
        if (isBudget(err)) throw err;
        this.refunds.set(job.hash, { at: now, attempts });
        const msg = (err as { shortMessage?: string }).shortMessage ?? String(err).slice(0, 200);
        this.log({ kind: "error", intent: job.hash, chainId: job.originChainId, detail: `Refund failed: ${msg}` });
        console.warn("[keeper] refund failed", job.hash, msg);
      }
    }
    const live = new Set(jobs.map((j) => j.hash));
    for (const h of this.refunds.keys()) if (!live.has(h)) this.refunds.delete(h);
  }

  /** Tries each job once; budget errors propagate so the caller can stop the tick. */
  async run(jobs: FillJob[], decimals: Record<string, number>, isBudget: (e: unknown) => boolean) {
    const now = Date.now();
    for (const job of jobs) {
      const prev = this.attempts.get(job.hash);
      if (prev && (prev.attempts >= MAX_ATTEMPTS || now - prev.at < FILL_RETRY_MS)) continue;
      try {
        const sent = await this.fill(job, decimals);
        if (sent) this.attempts.set(job.hash, { at: now, attempts: (prev?.attempts ?? 0) + 1, tx: sent });
      } catch (err) {
        if (isBudget(err)) throw err;
        this.attempts.set(job.hash, { at: now, attempts: (prev?.attempts ?? 0) + 1 });
        this.lastError = (err as { shortMessage?: string }).shortMessage ?? String(err).slice(0, 200);
        console.warn("[solver] fill failed", job.hash, this.lastError);
        this.log({ kind: "error", intent: job.hash, chainId: Number(job.intent.destChainId), detail: `Fill failed: ${this.lastError}` });
        // Balances may be stale after a failure: re-read next time.
        const l = this.liquidity.get(`${Number(job.intent.destChainId)}:${job.intent.outputToken.toLowerCase()}`);
        if (l) l.checkedAt = 0;
      }
    }
    // Forget attempts for intents that are no longer pending.
    const live = new Set(jobs.map((j) => j.hash));
    for (const h of this.attempts.keys()) if (!live.has(h)) this.attempts.delete(h);
  }

  /** Returns the fill tx hash, or undefined if the intent was skipped or liquidity is being topped up. */
  private async fill({ hash, intent }: FillJob, decimals: Record<string, number>): Promise<Hex | undefined> {
    const destId = Number(intent.destChainId);
    const routes = this.cfg.routeChains;
    const decision = evaluate(intent, {
      escrows: Object.fromEntries(routes.filter((c) => c.escrow).map((c) => [c.id, c.escrow!])),
      settlers: Object.fromEntries(routes.filter((c) => c.settler).map((c) => [c.id, c.settler!])),
      pairs: pairs(this.cfg),
      decimals,
      price: this.price,
      minEdgeBps: this.minEdgeBps,
      deadlineBufferSec: DEADLINE_BUFFER_SEC,
      nowSec: BigInt(Math.floor(Date.now() / 1000)),
    });
    if (!decision.fill) {
      this.attempts.set(hash, { at: Date.now(), attempts: MAX_ATTEMPTS }); // permanent skip
      console.log("[solver] skip", hash, decision.reason);
      this.log({ kind: "skip", intent: hash, chainId: destId, detail: `Skipped: ${decision.reason}` });
      return;
    }

    const dest = routes.find((c) => c.id === destId)!;
    const client = this.pub(destId);
    const chain = VIEM_CHAINS[destId];
    if (!client || !chain || !dest.settler) return;
    const wallet = createWalletClient({ account: this.account, chain, transport: this.transport(dest.rpc) });

    if (!(await this.ensureLiquidity(client, wallet, chain, dest.settler, intent.outputToken, decision.amountOut))) return;

    // estimateGas inside writeContract doubles as the simulation: a lost race (AlreadyFilled) throws here.
    const tx = await wallet.writeContract({
      account: this.account,
      chain,
      address: dest.settler,
      abi: FillSettlerAbi,
      functionName: "fill",
      args: [intent, this.account.address, decision.amountOut],
    });
    const l = this.liquidity.get(`${destId}:${intent.outputToken.toLowerCase()}`)!;
    l.balance -= decision.amountOut;
    this.lastError = undefined;
    console.log(`[solver] fill sent ${hash} on ${dest.name}: ${decision.amountOut} out, tx ${tx}`);
    this.log({ kind: "fill", intent: hash, chainId: destId, detail: `Filled on ${dest.short}`, tx });
    return tx;
  }

  /** True when the solver can fill now; otherwise sends a mint/approve and returns false (fill next tick). */
  private async ensureLiquidity(
    client: PublicClient,
    wallet: ReturnType<typeof createWalletClient>,
    chain: Chain,
    settler: Address,
    token: Address,
    amount: bigint,
  ): Promise<boolean> {
    const key = `${chain.id}:${token.toLowerCase()}`;
    let l = this.liquidity.get(key);
    if (l && Date.now() < l.busyUntil) return false;
    if (!l || Date.now() - l.checkedAt > BALANCE_TTL_MS || l.balance < amount || !l.approved) {
      const [balance, allowance] = await Promise.all([
        client.readContract({ address: token, abi: TestTokenAbi, functionName: "balanceOf", args: [this.account.address] }),
        client.readContract({ address: token, abi: TestTokenAbi, functionName: "allowance", args: [this.account.address, settler] }),
      ]);
      l = { balance, approved: allowance >= amount * MINT_MULTIPLE, checkedAt: Date.now(), busyUntil: 0 };
      this.liquidity.set(key, l);
    }
    if (l.balance >= amount && l.approved) return true;

    // Testnet TestToken only: mint and approve, then fill on a later tick once they're mined.
    // Explicit nonces: the second tx is sent before the first is mined.
    let nonce = await client.getTransactionCount({ address: this.account.address, blockTag: "pending" });
    if (l.balance < amount) {
      const tx = await wallet.writeContract({ account: this.account, chain, nonce: nonce++, address: token, abi: TestTokenAbi, functionName: "mint", args: [this.account.address, amount * MINT_MULTIPLE] });
      console.log(`[solver] minted test liquidity on chain ${chain.id}`);
      this.log({ kind: "liquidity", chainId: chain.id, detail: "Minted test liquidity", tx });
    }
    if (!l.approved) {
      const tx = await wallet.writeContract({ account: this.account, chain, nonce, address: token, abi: TestTokenAbi, functionName: "approve", args: [settler, maxUint256] });
      console.log(`[solver] approved settler on chain ${chain.id}`);
      this.log({ kind: "liquidity", chainId: chain.id, detail: "Approved the FillSettler", tx });
    }
    l.checkedAt = 0; // re-read once mined
    l.busyUntil = Date.now() + LIQUIDITY_SETTLE_MS;
    return false;
  }
}

/** origin input token -> destination output token, like solver/src/config.ts buildPairs(). */
function pairs(cfg: Config): Record<string, { destChainId: number; outputToken: Address }> {
  const out: Record<string, { destChainId: number; outputToken: Address }> = {};
  for (const o of cfg.routeChains) {
    if (!o.escrow || !o.inputToken) continue;
    for (const d of cfg.routeChains) {
      if (d.id === o.id || !d.settler || !d.outputToken) continue;
      out[`${o.id}:${o.inputToken.toLowerCase()}`] = { destChainId: d.id, outputToken: d.outputToken };
    }
  }
  return out;
}
