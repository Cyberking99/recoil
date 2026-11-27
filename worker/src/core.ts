import {
  createPublicClient,
  decodeAbiParameters,
  http,
  numberToHex,
  parseAbi,
  parseEventLogs,
  type Address,
  type Hex,
  type Log,
  type PublicClient,
  type Transport,
} from "viem";

import { FillSettlerAbi } from "../../shared/abis/FillSettler";
import { IntentEscrowAbi } from "../../shared/abis/IntentEscrow";
import { RecoilReactiveAbi } from "../../shared/abis/RecoilReactive";
import { TestTokenAbi } from "../../shared/abis/TestToken";
import type {
  ChainRef,
  ChainSync,
  ContractRef,
  DashboardState,
  Health,
  IntentStatus,
  IntentView,
  Latency,
  LatencyStat,
  RouteView,
  SolverActivity,
  SolverStats,
  Step,
  TokenInfo,
} from "../../web/src/lib/types";
import type { Intent } from "../../solver/src/evaluate";
import { SYSTEM_CONTRACT, type Config } from "./config";
import { Solver, type FillJob, type RefundJob } from "./solver";

/*
 * Platform-neutral Recoil indexer (runs inside a Durable Object).
 *
 *  - Route chains (Unichain Sepolia, Base Sepolia): from each escrow's deploy block, one eth_getLogs per range
 *    covers IntentEscrow, FillSettler and the Reactive callback proxy (payload logs = failed callbacks).
 *  - Reactive Lasna: RecoilReactive.SettlementRequested; each Lasna system tx carries the fill's LogRecord, so
 *    fills are recovered exactly even outside a chain's scan window.
 *
 * Built for the Workers Free plan: every tick has a hard cap on outbound requests (50 subrequests per
 * invocation) and only does a slice of work, so CPU per invocation stays small; the rest continues next tick.
 */

const SETTLE_SELECTOR = "529e69c2"; // settle(address,bytes32,uint256,address,address,uint256)
const REJECT_REASONS = ["Intent not open", "Wrong fill chain", "Wrong settler", "Insufficient output"];
const HEALTH_EVERY_MS = 30_000;

const systemAbi = parseAbi(["function debt(address) view returns (uint256)"]);

/** Lasna system tx input (after the 4-byte selector): (reactive contract, LogRecord being delivered). */
const reactInputParams = [
  { type: "address" },
  {
    type: "tuple",
    components: [
      { name: "chainId", type: "uint256" },
      { name: "contractAddress", type: "address" },
      { name: "topic0", type: "uint256" },
      { name: "topic1", type: "uint256" },
      { name: "topic2", type: "uint256" },
      { name: "topic3", type: "uint256" },
      { name: "data", type: "bytes" },
      { name: "blockNumber", type: "uint256" },
      { name: "opCode", type: "uint256" },
      { name: "blockHash", type: "uint256" },
      { name: "txHash", type: "uint256" },
      { name: "logIndex", type: "uint256" },
    ],
  },
] as const;

/** The raw Intent struct, JSON-safe (big integers as decimal strings). Kept so the hosted solver can fill it. */
export type StoredIntent = { [K in keyof Intent]: string | number };

export interface Rec {
  hash: Hex;
  intent?: StoredIntent;
  originChainId?: number;
  destChainId?: number;
  opened?: IntentView["opened"];
  filled?: IntentView["filled"];
  reacted?: Step;
  callbackFailed?: Step;
  settled?: IntentView["settled"];
}

interface Cursor {
  start: bigint;
  next: bigint;
  head: bigint;
  chunk: bigint;
  maxChunk: bigint;
  error?: string;
  /** after an HTTP 429, skip this chain until then (ms epoch) instead of shrinking the range */
  backoffUntil?: number;
}

/** What the Durable Object persists. Writes are synchronous SQLite calls. */
export interface Store {
  saveRecord(r: Rec): void;
  saveBlockTime(id: string, ts: number): void;
  saveActivity(a: SolverActivity[]): void;
}

export interface PersistedState {
  records: Rec[];
  blockTimes: [string, number][];
  cursors: Record<string, string>;
  health?: Health;
  activity?: SolverActivity[];
}

export interface SolverOptions {
  key: Hex;
  price: number;
  minEdgeBps: bigint;
}

/** Outbound requests kept back each tick for the hosted solver (a fill costs ~6: nonce, fees, gas, send). */
const SOLVER_RESERVE = 10;

/** Thrown when a tick has used its subrequest budget; the tick stops and continues next time. */
class BudgetExhausted extends Error {}

/** viem wraps errors thrown by fetchFn (e.g. in HttpRequestError), so walk the cause chain. */
function isBudget(err: unknown): boolean {
  for (let e = err as { cause?: unknown; message?: string } | undefined, i = 0; e && i < 8; e = e.cause as typeof e, i++) {
    if (e instanceof BudgetExhausted || e.message?.includes("subrequest budget used")) return true;
  }
  return false;
}

export class IndexerCore {
  private pub = new Map<string, PublicClient>();
  private cursors = new Map<string, Cursor>();
  private records = new Map<Hex, Rec>();
  private blockTimes = new Map<string, number>();
  private tokens = new Map<string, TokenInfo>();
  /** chainId -> IntentEscrow.SETTLEMENT_GRACE (seconds after fillDeadline before refunds open) */
  private grace = new Map<number, number>();
  private health?: Health;
  private lastHealth = 0;
  private fetches = 0;
  private fetchLimit = 0;
  private solver?: Solver;

  constructor(
    private cfg: Config,
    private store: Store,
    saved?: PersistedState,
    solver?: SolverOptions,
  ) {
    // Counting fetch: every RPC call goes through it, so a tick can't exceed its subrequest budget.
    const fetchFn = (input: string | URL | Request, init?: RequestInit) => {
      if (this.fetches >= this.fetchLimit) throw new BudgetExhausted("subrequest budget used");
      this.fetches++;
      return fetch(input, init);
    };
    const transport = (rpc: string): Transport => http(rpc, { retryCount: 0, timeout: 10_000, fetchFn });
    const mk = (rpc: string) => createPublicClient({ transport: transport(rpc) }) as PublicClient;
    for (const c of cfg.routeChains) if (c.escrow || c.settler) this.pub.set(String(c.id), mk(c.rpc));
    this.pub.set("reactive", mk(cfg.reactive.rpc));

    if (saved) {
      for (const r of saved.records) this.records.set(r.hash, r);
      for (const [k, v] of saved.blockTimes) this.blockTimes.set(k, v);
      for (const [k, next] of Object.entries(saved.cursors)) {
        const { start, max } = this.cursorDefaults(k, BigInt(next));
        this.cursors.set(k, { start, next: BigInt(next), head: BigInt(next), chunk: max, maxChunk: max });
      }
      this.health = saved.health;
    }

    if (solver) {
      this.solver = new Solver(solver.key, cfg, (id) => this.pub.get(String(id)), transport, solver.price, solver.minEdgeBps,
        saved?.activity, (a) => store.saveActivity(a));
    }
  }

  private cursorDefaults(key: string, fallbackStart: bigint) {
    if (key === "reactive") return { start: this.cfg.reactive.startBlock, max: this.cfg.reactive.maxChunk };
    const c = this.routeChain(Number(key));
    return { start: c?.escrowStartBlock ?? fallbackStart, max: c?.maxChunk ?? 1000n };
  }

  private routeChain(id: number) {
    return this.cfg.routeChains.find((c) => c.id === id);
  }

  cursorState(): Record<string, string> {
    return Object.fromEntries([...this.cursors].map(([k, c]) => [k, c.next.toString()]));
  }

  healthState() {
    return this.health;
  }

  // ------------------------------------------------------------------ tick

  /** One slice of work. Returns the number of RPC calls made. */
  async tick(maxFetches: number): Promise<number> {
    this.fetches = 0;
    this.fetchLimit = maxFetches;
    try {
      const expected = this.cfg.routeChains.reduce((n, c) => n + (c.inputToken ? 1 : 0) + (c.outputToken ? 1 : 0), 0);
      if (this.tokens.size < expected) await this.loadTokens();
      if (this.solver && this.grace.size < this.cfg.routeChains.filter((c) => c.escrow).length) await this.loadGrace();

      await Promise.all([...this.pub.keys()].map((k) => this.refreshHead(k)));
      if (Date.now() - this.lastHealth > HEALTH_EVERY_MS) await this.refreshHealth();

      // Split what's left fairly, so one chain's backfill can't starve the others.
      const scans: [string, Address[], (l: Log[]) => Promise<void>][] = [
        ["reactive", [this.cfg.reactive.reactive], (l) => this.onReactiveLogs(l)],
      ];
      for (const c of this.cfg.routeChains) {
        const addrs = [c.escrow, c.settler, c.escrow ? c.callbackProxy : undefined].filter(Boolean) as Address[];
        if (addrs.length) scans.push([String(c.id), addrs, (l) => this.onRouteLogs(c.id, l)]);
      }
      const reserve = this.solver ? SOLVER_RESERVE : 0;
      const scanBudget = () => this.fetchLimit - reserve - this.fetches;
      const share = Math.max(2, Math.floor(scanBudget() / scans.length));
      for (const [key, addrs, handler] of scans) await this.scan(key, addrs, handler, Math.min(share, scanBudget()));
      // Any budget left (e.g. other chains are caught up) goes to whoever still has history to scan.
      for (const [key, addrs, handler] of scans) await this.scan(key, addrs, handler, scanBudget());

      // Fill what the scans just found (the reserve guarantees room for at least one fill).
      if (this.solver) {
        await this.solver.run(this.fillJobs(), this.decimals(), isBudget);
        await this.solver.refund(this.refundJobs(), isBudget);
      }
    } catch (err) {
      if (!isBudget(err)) throw err;
    }
    return this.fetches;
  }

  private async refreshHead(key: string) {
    try {
      const head = await this.pub.get(key)!.getBlockNumber();
      let c = this.cursors.get(key);
      if (!c) {
        const { start, max } = this.cursorDefaults(key, head);
        c = { start, next: start, head, chunk: max, maxChunk: max };
        this.cursors.set(key, c);
      }
      c.head = head;
    } catch (err) {
      if (isBudget(err)) throw new BudgetExhausted();
      const c = this.cursors.get(key);
      if (c) c.error = short(err);
    }
  }

  private async scan(key: string, address: Address[], onLogs: (logs: Log[]) => Promise<void>, maxCalls: number) {
    const c = this.cursors.get(key);
    if (!c) return;
    if (c.backoffUntil && Date.now() < c.backoffUntil) return;
    const stopAt = this.fetches + maxCalls;
    while (c.next <= c.head && this.fetches < stopAt && this.fetches < this.fetchLimit) {
      const to = minB(c.next + c.chunk - 1n, c.head);
      try {
        const logs = await this.pub.get(key)!.getLogs({ address, fromBlock: c.next, toBlock: to });
        await onLogs(logs);
        c.next = to + 1n;
        c.error = undefined;
        if (c.chunk < c.maxChunk) c.chunk = minB(c.chunk * 2n, c.maxChunk);
      } catch (err) {
        if (isBudget(err)) throw new BudgetExhausted();
        c.error = short(err);
        if ((err as { status?: number }).status === 429 || c.error.includes("status 429")) {
          c.backoffUntil = Date.now() + 10_000; // rate-limited: wait, don't shrink the range
          break;
        }
        if (c.chunk > 1n) c.chunk = c.chunk / 2n;
        else break;
      }
    }
  }

  // ------------------------------------------------------------------ handlers

  private async onRouteLogs(chainId: number, logs: Log[]) {
    const cfg = this.routeChain(chainId)!;

    if (cfg.escrow) {
      const escrowLogs = logs.filter((l) => eqAddr(l.address, cfg.escrow!));
      for (const ev of parseEventLogs({
        abi: IntentEscrowAbi,
        logs: escrowLogs,
        eventName: ["IntentOpened", "IntentSettled", "SettlementRejected", "IntentRefunded"],
      })) {
        const step = await this.step(chainId, ev);
        const r = this.record(ev.args.intentHash as Hex);
        r.originChainId = chainId;
        if (ev.eventName === "IntentOpened") {
          const i = ev.args.intent;
          r.intent = Object.fromEntries(Object.entries(i).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v])) as StoredIntent;
          r.destChainId = Number(i.destChainId);
          r.opened = {
            ...step,
            user: i.user,
            inputAmount: i.inputAmount.toString(),
            input: this.token(chainId, i.inputToken),
            minOutput: i.minOutput.toString(),
            output: this.token(Number(i.destChainId), i.outputToken),
            fillDeadline: Number(i.fillDeadline),
          };
        } else if (ev.eventName === "IntentSettled") {
          r.settled = { ...step, kind: "settled" };
        } else if (ev.eventName === "SettlementRejected") {
          r.settled = { ...step, kind: "rejected", reason: REJECT_REASONS[Number(ev.args.reason)] ?? "Rejected" };
        } else {
          r.settled = { ...step, kind: "refunded" };
        }
        this.store.saveRecord(r);
      }

      // The callback proxy only logs the payload when a callback FAILS (e.g. settle() ran out of gas).
      for (const l of logs) {
        if (!eqAddr(l.address, cfg.callbackProxy)) continue;
        const data = l.data.toLowerCase();
        const at = data.indexOf(SETTLE_SELECTOR);
        if (at < 0) continue;
        const r = this.records.get(`0x${data.slice(at + 8 + 64, at + 8 + 128)}` as Hex);
        if (r && !r.callbackFailed) {
          r.callbackFailed = await this.step(chainId, l);
          this.store.saveRecord(r);
        }
      }
    }

    if (cfg.settler) {
      const settlerLogs = logs.filter((l) => eqAddr(l.address, cfg.settler!));
      for (const ev of parseEventLogs({ abi: FillSettlerAbi, logs: settlerLogs, eventName: "Filled" })) {
        const r = this.record(ev.args.intentHash as Hex);
        r.destChainId = chainId;
        r.originChainId ??= Number(ev.args.originChainId);
        r.filled = { ...(await this.step(chainId, ev)), solver: ev.args.solver, amountOut: ev.args.amountOut.toString() };
        this.store.saveRecord(r);
      }
    }
  }

  private async onReactiveLogs(logs: Log[]) {
    for (const ev of parseEventLogs({ abi: RecoilReactiveAbi, logs, eventName: "SettlementRequested" })) {
      const r = this.record(ev.args.intentHash as Hex);
      r.originChainId ??= Number(ev.args.originChainId);
      r.destChainId ??= Number(ev.args.fillChainId);
      r.reacted = await this.step(this.cfg.reactive.id, ev);
      if (!r.filled && ev.transactionHash) await this.recoverFill(r, ev.transactionHash);
      this.store.saveRecord(r);
    }
  }

  private async recoverFill(r: Rec, lasnaTx: Hex) {
    try {
      const tx = await this.pub.get("reactive")!.getTransaction({ hash: lasnaTx });
      const [, rec] = decodeAbiParameters(reactInputParams, `0x${tx.input.slice(10)}`);
      const dest = this.routeChain(Number(rec.chainId));
      if (!dest?.settler || !eqAddr(rec.contractAddress, dest.settler) || !this.pub.has(String(dest.id))) return;
      const [, , amountOut] = decodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint256" }], rec.data);
      const step = await this.step(dest.id, { transactionHash: numberToHex(rec.txHash, { size: 32 }), blockNumber: rec.blockNumber });
      r.filled = { ...step, solver: numberToHex(rec.topic3, { size: 32 }).replace(/^0x0{24}/, "0x"), amountOut: amountOut.toString() };
    } catch (err) {
      if (isBudget(err)) throw new BudgetExhausted();
      console.warn("[indexer] could not recover fill from Lasna tx", lasnaTx, short(err));
    }
  }

  // ------------------------------------------------------------------ health

  private async refreshHealth() {
    try {
      const lasna = this.pub.get("reactive")!;
      const r = this.cfg.reactive.reactive;
      const [reactiveBalance, reactiveDebt, callbackGasLimit] = await Promise.all([
        lasna.getBalance({ address: r }),
        lasna.readContract({ address: SYSTEM_CONTRACT, abi: systemAbi, functionName: "debt", args: [r] }),
        lasna.readContract({ address: r, abi: RecoilReactiveAbi, functionName: "callbackGasLimit" }),
      ]);
      const escrows = await Promise.all(
        this.cfg.routeChains
          .filter((c) => c.escrow && this.pub.has(String(c.id)))
          .map(async (c) => {
            const client = this.pub.get(String(c.id))!;
            const [balance, debt] = await Promise.all([
              client.getBalance({ address: c.escrow! }),
              client.readContract({ address: c.callbackProxy, abi: systemAbi, functionName: "debt", args: [c.escrow!] }),
            ]);
            return { chain: this.ref(c.id)!, address: c.escrow!, url: `${c.explorer}/address/${c.escrow}`, balance: balance.toString(), debt: debt.toString() };
          }),
      );
      this.health = {
        reactiveBalance: reactiveBalance.toString(),
        reactiveDebt: reactiveDebt.toString(),
        callbackGasLimit: callbackGasLimit.toString(),
        escrows,
        checkedAt: Date.now(),
      };
      this.lastHealth = Date.now();
    } catch (err) {
      if (isBudget(err)) throw new BudgetExhausted();
      console.warn("[indexer] health check failed", short(err));
    }
  }

  // ------------------------------------------------------------------ solver

  /** Open, unfilled intents the hosted solver should look at. */
  private fillJobs(): FillJob[] {
    const now = Math.floor(Date.now() / 1000);
    const jobs: FillJob[] = [];
    for (const r of this.records.values()) {
      if (!r.intent || r.filled || r.reacted || r.settled || !r.opened || r.opened.fillDeadline <= now) continue;
      const s = r.intent;
      jobs.push({
        hash: r.hash,
        intent: {
          user: s.user as Address,
          inputToken: s.inputToken as Address,
          inputAmount: BigInt(s.inputAmount),
          originChainId: BigInt(s.originChainId),
          originEscrow: s.originEscrow as Address,
          destChainId: BigInt(s.destChainId),
          destSettler: s.destSettler as Address,
          outputToken: s.outputToken as Address,
          minOutput: BigInt(s.minOutput),
          recipient: s.recipient as Address,
          fillDeadline: Number(s.fillDeadline),
          nonce: BigInt(s.nonce),
        },
      });
    }
    return jobs;
  }

  /** Expired intents nobody filled, whose refund window (fillDeadline + SETTLEMENT_GRACE) is open. */
  private refundJobs(): RefundJob[] {
    const now = Math.floor(Date.now() / 1000);
    const jobs: RefundJob[] = [];
    for (const r of this.records.values()) {
      if (!r.opened || r.filled || r.reacted || r.settled || r.callbackFailed || r.originChainId === undefined) continue;
      const grace = this.grace.get(r.originChainId);
      // +15s: let the origin chain's block time pass the boundary before simulating.
      if (grace === undefined || now <= r.opened.fillDeadline + grace + 15) continue;
      jobs.push({ hash: r.hash, originChainId: r.originChainId });
    }
    return jobs;
  }

  private async loadGrace() {
    for (const c of this.cfg.routeChains) {
      const client = this.pub.get(String(c.id));
      if (!c.escrow || !client || this.grace.has(c.id)) continue;
      try {
        const g = await client.readContract({ address: c.escrow, abi: IntentEscrowAbi, functionName: "SETTLEMENT_GRACE" });
        this.grace.set(c.id, Number(g));
      } catch (err) {
        if (isBudget(err)) throw new BudgetExhausted();
        console.warn("[indexer] SETTLEMENT_GRACE read failed", short(err));
      }
    }
  }

  private solverStats(intents: IntentView[], address: string): SolverStats {
    const mine = intents.filter((i) => i.filled && eqAddr(i.filled.solver, address));
    const volume = new Map<string, { symbol: string; decimals: number; amount: bigint }>();
    for (const i of mine) {
      const t = i.opened?.output;
      if (!t) continue;
      const v = volume.get(t.symbol) ?? { symbol: t.symbol, decimals: t.decimals, amount: 0n };
      v.amount += BigInt(i.filled!.amountOut);
      volume.set(t.symbol, v);
    }
    return {
      fills: mine.length,
      repaid: mine.filter((i) => i.status === "settled").length,
      refunds: intents.filter((i) => i.status === "refunded").length,
      volume: [...volume.values()].map((v) => ({ ...v, amount: v.amount.toString() })),
      openToFill: summarize(mine.map((i) => i.latency.openToFill)),
    };
  }

  private decimals(): Record<string, number> {
    return Object.fromEntries([...this.tokens].map(([k, t]) => [k, t.decimals]));
  }

  // ------------------------------------------------------------------ helpers

  private async loadTokens() {
    for (const c of this.cfg.routeChains) {
      const client = this.pub.get(String(c.id));
      if (!client) continue;
      for (const address of [c.inputToken, c.outputToken]) {
        if (!address || this.tokens.has(`${c.id}:${address.toLowerCase()}`)) continue;
        try {
          const [symbol, decimals] = await Promise.all([
            client.readContract({ address, abi: TestTokenAbi, functionName: "symbol" }),
            client.readContract({ address, abi: TestTokenAbi, functionName: "decimals" }),
          ]);
          this.tokens.set(`${c.id}:${address.toLowerCase()}`, { address, symbol, decimals });
        } catch (err) {
          if (isBudget(err)) throw new BudgetExhausted();
          console.warn("[indexer] token metadata failed", short(err));
        }
      }
    }
  }

  private token(chainId: number, address: string): TokenInfo {
    return this.tokens.get(`${chainId}:${address.toLowerCase()}`) ?? { address, symbol: "?", decimals: 18 };
  }

  private record(hash: Hex): Rec {
    let r = this.records.get(hash);
    if (!r) this.records.set(hash, (r = { hash }));
    return r;
  }

  private ref(id: number | undefined): ChainRef | undefined {
    if (id === this.cfg.reactive.id) return { id, name: this.cfg.reactive.name, short: this.cfg.reactive.short };
    const c = id === undefined ? undefined : this.routeChain(id);
    return c && { id: c.id, name: c.name, short: c.short };
  }

  private explorer(chainId: number) {
    return chainId === this.cfg.reactive.id ? this.cfg.reactive.explorer : this.routeChain(chainId)!.explorer;
  }

  private async step(chainId: number, log: { transactionHash: Hex | null; blockNumber: bigint | null }): Promise<Step> {
    const block = log.blockNumber ?? 0n;
    const id = `${chainId}:${block}`;
    let ts = this.blockTimes.get(id);
    if (ts === undefined) {
      const key = chainId === this.cfg.reactive.id ? "reactive" : String(chainId);
      const b = await this.pub.get(key)!.getBlock({ blockNumber: block });
      ts = Number(b.timestamp);
      this.blockTimes.set(id, ts);
      this.store.saveBlockTime(id, ts);
    }
    return { tx: log.transactionHash ?? "", block: Number(block), ts, url: `${this.explorer(chainId)}/tx/${log.transactionHash}` };
  }

  // ------------------------------------------------------------------ snapshot

  snapshot(): DashboardState {
    const now = Math.floor(Date.now() / 1000);
    const intents: IntentView[] = [...this.records.values()]
      .filter((r) => r.opened && r.originChainId !== undefined && this.ref(r.originChainId))
      .map((r) => ({
        hash: r.hash,
        status: statusOf(r, now),
        origin: this.ref(r.originChainId)!,
        dest: this.ref(r.destChainId),
        opened: r.opened && {
          ...r.opened,
          input: this.token(r.originChainId!, r.opened.input.address),
          output: this.token(r.destChainId ?? 0, r.opened.output.address),
        },
        filled: r.filled,
        reacted: r.reacted,
        callbackFailed: r.callbackFailed,
        settled: r.settled,
        latency: latencyOf(r),
      }))
      .sort((a, b) => (b.opened?.ts ?? 0) - (a.opened?.ts ?? 0));

    const settled = intents.filter((i) => i.status === "settled");
    const stat = (k: keyof Latency) => summarize(settled.map((i) => i.latency[k]));

    const chainSync = (key: string, name: string): ChainSync => {
      const c = this.cursors.get(key);
      if (!c) return { key, name, head: 0, synced: 0, progress: 0, lag: 0 };
      const span = Number(c.head - c.start);
      const done = Number(minB(c.next, c.head + 1n) - c.start);
      return {
        key,
        name,
        head: Number(c.head),
        synced: Number(c.next - 1n),
        progress: span <= 0 ? 1 : Math.min(1, Math.max(0, done / span)),
        lag: Math.max(0, Number(c.head - (c.next - 1n))),
        error: c.error,
      };
    };

    const contracts: ContractRef[] = [];
    for (const c of this.cfg.routeChains) {
      if (c.escrow) contracts.push({ name: "IntentEscrow", chain: c.name, address: c.escrow, url: `${c.explorer}/address/${c.escrow}` });
      if (c.settler) contracts.push({ name: "FillSettler", chain: c.name, address: c.settler, url: `${c.explorer}/address/${c.settler}` });
    }
    const rc = this.cfg.reactive;
    contracts.push({ name: "RecoilReactive", chain: rc.name, address: rc.reactive, url: `${rc.explorer}/address/${rc.reactive}` });

    const routes: RouteView[] = this.cfg.routeChains.flatMap((o) =>
      o.escrow && o.inputToken
        ? this.cfg.routeChains
            .filter((d) => d.id !== o.id && d.settler && d.outputToken)
            .map((d) => ({
              origin: this.ref(o.id)!,
              dest: this.ref(d.id)!,
              escrow: o.escrow!,
              settler: d.settler!,
              input: this.token(o.id, o.inputToken!),
              output: this.token(d.id, d.outputToken!),
              originExplorer: o.explorer,
            }))
        : [],
    );

    return {
      intents,
      chains: [
        ...this.cfg.routeChains.filter((c) => this.cursors.has(String(c.id))).map((c) => chainSync(String(c.id), c.name)),
        chainSync("reactive", rc.name),
      ],
      health: this.health,
      stats: {
        total: intents.length,
        settled: settled.length,
        inFlight: intents.filter((i) => ["open", "filled", "reacted"].includes(i.status)).length,
        failed: intents.filter((i) => ["rejected", "callback_failed"].includes(i.status)).length,
      },
      latency: {
        openToFill: stat("openToFill"),
        fillToReact: stat("fillToReact"),
        reactToRepay: stat("reactToRepay"),
        fillToRepay: stat("fillToRepay"),
      },
      routes,
      solver: this.solver && { ...this.solver.info(), stats: this.solverStats(intents, this.solver.account.address) },
      contracts,
      updatedAt: Date.now(),
    };
  }
}

function statusOf(r: Rec, now: number): IntentStatus {
  if (r.settled) return r.settled.kind;
  if (r.callbackFailed) return "callback_failed";
  if (r.reacted) return "reacted";
  if (r.filled) return "filled";
  if (r.opened && now > r.opened.fillDeadline) return "expired";
  return "open";
}

function latencyOf(r: Rec): Latency {
  const d = (a?: Step, b?: Step) => (a && b ? Math.max(0, b.ts - a.ts) : undefined);
  const repaid = r.settled?.kind === "settled" ? r.settled : undefined;
  return {
    openToFill: d(r.opened, r.filled),
    fillToReact: d(r.filled, r.reacted),
    reactToRepay: d(r.reacted, repaid),
    fillToRepay: d(r.filled, repaid),
  };
}

function summarize(values: (number | undefined)[]): LatencyStat {
  const v = values.filter((x): x is number => x !== undefined).sort((a, b) => a - b);
  if (v.length === 0) return { n: 0 };
  const q = (p: number) => v[Math.min(v.length - 1, Math.ceil(p * v.length) - 1)];
  return { n: v.length, p50: q(0.5), p90: q(0.9), min: v[0] };
}

const minB = (a: bigint, b: bigint) => (a < b ? a : b);
const eqAddr = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const short = (err: unknown) => {
  if (!(err instanceof Error)) return String(err).slice(0, 200);
  const e = err as Error & { shortMessage?: string; details?: string; status?: number };
  const head = e.shortMessage ?? e.message.split("\n")[0];
  return [head, e.status ? `status ${e.status}` : "", e.details ?? ""].filter(Boolean).join(" | ").slice(0, 300);
};
