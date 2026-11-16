import "server-only";

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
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
} from "viem";

// Import the generated ABI modules directly (Turbopack doesn't map the index's NodeNext ".js" specifiers).
import { FillSettlerAbi } from "../../../../shared/abis/FillSettler";
import { IntentEscrowAbi } from "../../../../shared/abis/IntentEscrow";
import { RecoilReactiveAbi } from "../../../../shared/abis/RecoilReactive";
import { TestTokenAbi } from "../../../../shared/abis/TestToken";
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
  Step,
  TokenInfo,
} from "../types";
import { DATA_DIR, deploymentKey, reactiveChain, routeChainById, routeChains, SYSTEM_CONTRACT } from "./config";

/*
 * In-memory, incremental indexer for Recoil's routes (Unichain Sepolia <-> Base Sepolia, settled on Lasna),
 * persisted to web/.data so restarts resume instead of rescanning.
 *
 *  - Each route chain: from its escrow's deploy block, scan IntentEscrow (opened / settled / rejected / refunded),
 *    FillSettler (Filled) and the Reactive callback proxy (payload logs = failed callbacks) in one getLogs call.
 *  - Reactive Lasna: RecoilReactive.SettlementRequested. Each Lasna system tx carries the destination fill's
 *    LogRecord (block, tx hash, data), so fills that happened before a chain's scan window are recovered exactly.
 *  - Spans adapt per RPC: halve when a range is rejected, grow back on success.
 */

const TICK_MS = 2_000;
const REQUESTS_PER_TICK = 30;
const HEALTH_EVERY_MS = 15_000;
const SAVE_EVERY_MS = 10_000;
const PERSIST_VERSION = 2;

const SETTLE_SELECTOR = "529e69c2"; // settle(address,bytes32,uint256,address,address,uint256)
const REJECT_REASONS = ["Intent not open", "Wrong fill chain", "Wrong settler", "Insufficient output"];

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

interface Cursor {
  start: bigint;
  next: bigint;
  head: bigint;
  chunk: bigint;
  maxChunk: bigint;
  error?: string;
}

interface Rec {
  hash: Hex;
  originChainId?: number;
  destChainId?: number;
  opened?: IntentView["opened"];
  filled?: IntentView["filled"];
  reacted?: Step;
  callbackFailed?: Step;
  settled?: IntentView["settled"];
}

interface Persisted {
  version: number;
  deploymentKey: string;
  cursors: Record<string, string>;
  records: Rec[];
  blockTimes: [string, number][];
}

const ref = (id: number | undefined): ChainRef | undefined => {
  if (id === reactiveChain.id) return { id, name: reactiveChain.name, short: reactiveChain.short };
  const c = id === undefined ? undefined : routeChainById(id);
  return c && { id: c.id, name: c.name, short: c.short };
};

class Indexer {
  private pub = new Map<string, PublicClient>();
  private logs = new Map<string, PublicClient>();
  private cursors = new Map<string, Cursor>();
  private records = new Map<Hex, Rec>();
  private blockTimes = new Map<string, number>();
  private tokens = new Map<string, TokenInfo>();
  private health?: Health;
  private lastHealth = 0;
  private lastSave = 0;
  private dirty = false;
  private running = false;
  private budget = 0;
  private file = path.join(DATA_DIR, "indexer.json");

  constructor() {
    const mk = (rpc: string) => createPublicClient({ transport: http(rpc, { retryCount: 1, timeout: 15_000 }) }) as PublicClient;
    for (const c of routeChains) {
      if (!c.escrow && !c.settler) continue;
      const pub = mk(c.rpc);
      this.pub.set(String(c.id), pub);
      this.logs.set(String(c.id), c.logsRpc === c.rpc ? pub : mk(c.logsRpc));
    }
    const lasna = mk(reactiveChain.rpc);
    this.pub.set("reactive", lasna);
    this.logs.set("reactive", lasna);
    this.load();
  }

  start() {
    if (this.running) return;
    this.running = true;
    const loop = async () => {
      try {
        await this.tick();
      } catch (err) {
        console.error("[indexer] tick failed", err);
      }
      setTimeout(loop, TICK_MS);
    };
    void loop();
  }

  // ------------------------------------------------------------------ tick

  private async tick() {
    this.budget = REQUESTS_PER_TICK;
    // Retried every tick until every route token's metadata has loaded (RPCs fail transiently).
    const expected = routeChains.reduce((n, c) => n + (c.inputToken ? 1 : 0) + (c.outputToken ? 1 : 0), 0);
    if (this.tokens.size < expected) await this.loadTokens();

    await Promise.all([...this.pub.keys()].map((k) => this.refreshHead(k)));

    await this.scan("reactive", [reactiveChain.reactive], (l) => this.onReactiveLogs(l));
    for (const c of routeChains) {
      const addrs = [c.escrow, c.settler, c.escrow ? c.callbackProxy : undefined].filter(Boolean) as Address[];
      if (addrs.length) await this.scan(String(c.id), addrs, (l) => this.onRouteLogs(c.id, l));
    }

    if (Date.now() - this.lastHealth > HEALTH_EVERY_MS) await this.refreshHealth();
    if (this.dirty && Date.now() - this.lastSave > SAVE_EVERY_MS) this.save();
  }

  private async refreshHead(key: string) {
    try {
      const head = await this.logs.get(key)!.getBlockNumber();
      let c = this.cursors.get(key);
      if (!c) {
        const cfg = key === "reactive" ? undefined : routeChainById(Number(key));
        const max = key === "reactive" ? reactiveChain.maxChunk : cfg!.maxChunk;
        const start = key === "reactive" ? reactiveChain.startBlock : (cfg!.escrowStartBlock ?? head);
        c = { start, next: start, head, chunk: max, maxChunk: max };
        this.cursors.set(key, c);
      }
      c.head = head;
    } catch (err) {
      const c = this.cursors.get(key);
      if (c) c.error = short(err);
    }
  }

  /** Scans forward from the cursor in adaptive chunks until head or the request budget runs out. */
  private async scan(key: string, address: Address[], onLogs: (logs: Log[]) => Promise<void>) {
    const c = this.cursors.get(key);
    if (!c) return;
    while (c.next <= c.head && this.budget > 0) {
      const to = minB(c.next + c.chunk - 1n, c.head);
      this.budget--;
      try {
        const logs = await this.logs.get(key)!.getLogs({ address, fromBlock: c.next, toBlock: to });
        await onLogs(logs);
        c.next = to + 1n;
        c.error = undefined;
        this.dirty = true;
        if (c.chunk < c.maxChunk) c.chunk = minB(c.chunk * 2n, c.maxChunk);
      } catch (err) {
        c.error = short(err);
        if (c.chunk > 1n) c.chunk = c.chunk / 2n;
        else break; // even a single block failed: give up until next tick
      }
    }
  }

  // ------------------------------------------------------------------ handlers

  private async onRouteLogs(chainId: number, logs: Log[]) {
    const cfg = routeChainById(chainId)!;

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
        } else if (ev.eventName === "IntentRefunded") {
          r.settled = { ...step, kind: "refunded" };
        }
      }

      // The callback proxy only logs the payload when a callback FAILS (e.g. settle() ran out of gas).
      for (const l of logs) {
        if (!eqAddr(l.address, cfg.callbackProxy)) continue;
        const data = l.data.toLowerCase();
        const at = data.indexOf(SETTLE_SELECTOR);
        if (at < 0) continue;
        const r = this.records.get(`0x${data.slice(at + 8 + 64, at + 8 + 128)}` as Hex);
        if (r && !r.callbackFailed) r.callbackFailed = await this.step(chainId, l);
      }
    }

    if (cfg.settler) {
      const settlerLogs = logs.filter((l) => eqAddr(l.address, cfg.settler!));
      for (const ev of parseEventLogs({ abi: FillSettlerAbi, logs: settlerLogs, eventName: "Filled" })) {
        const r = this.record(ev.args.intentHash as Hex);
        r.destChainId = chainId;
        r.originChainId ??= Number(ev.args.originChainId);
        r.filled = { ...(await this.step(chainId, ev)), solver: ev.args.solver, amountOut: ev.args.amountOut.toString() };
      }
    }
  }

  private async onReactiveLogs(logs: Log[]) {
    for (const ev of parseEventLogs({ abi: RecoilReactiveAbi, logs, eventName: "SettlementRequested" })) {
      const r = this.record(ev.args.intentHash as Hex);
      r.originChainId ??= Number(ev.args.originChainId);
      r.destChainId ??= Number(ev.args.fillChainId);
      r.reacted = await this.step(reactiveChain.id, ev);
      if (!r.filled && ev.transactionHash) await this.recoverFill(r, ev.transactionHash);
    }
  }

  /** Decodes the destination fill's LogRecord from the Lasna transaction that delivered it to react(). */
  private async recoverFill(r: Rec, lasnaTx: Hex) {
    try {
      const tx = await this.pub.get("reactive")!.getTransaction({ hash: lasnaTx });
      const [, rec] = decodeAbiParameters(reactInputParams, `0x${tx.input.slice(10)}`);
      const dest = routeChainById(Number(rec.chainId));
      if (!dest?.settler || !eqAddr(rec.contractAddress, dest.settler) || !this.pub.has(String(dest.id))) return;
      const [, , amountOut] = decodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint256" }], rec.data);
      const step = await this.step(dest.id, { transactionHash: numberToHex(rec.txHash, { size: 32 }), blockNumber: rec.blockNumber });
      r.filled = { ...step, solver: numberToHex(rec.topic3, { size: 32 }).replace(/^0x0{24}/, "0x"), amountOut: amountOut.toString() };
    } catch (err) {
      console.warn("[indexer] could not recover fill from Lasna tx", lasnaTx, short(err));
    }
  }

  // ------------------------------------------------------------------ health

  private async refreshHealth() {
    this.lastHealth = Date.now();
    try {
      const lasna = this.pub.get("reactive")!;
      const [reactiveBalance, reactiveDebt, callbackGasLimit] = await Promise.all([
        lasna.getBalance({ address: reactiveChain.reactive }),
        lasna.readContract({ address: SYSTEM_CONTRACT, abi: systemAbi, functionName: "debt", args: [reactiveChain.reactive] }),
        lasna.readContract({ address: reactiveChain.reactive, abi: RecoilReactiveAbi, functionName: "callbackGasLimit" }),
      ]);
      const escrows = await Promise.all(
        routeChains
          .filter((c) => c.escrow && this.pub.has(String(c.id)))
          .map(async (c) => {
            const client = this.pub.get(String(c.id))!;
            const [balance, debt] = await Promise.all([
              client.getBalance({ address: c.escrow! }),
              client.readContract({ address: c.callbackProxy, abi: systemAbi, functionName: "debt", args: [c.escrow!] }),
            ]);
            return {
              chain: ref(c.id)!,
              address: c.escrow!,
              url: `${c.explorer}/address/${c.escrow}`,
              balance: balance.toString(),
              debt: debt.toString(),
            };
          }),
      );
      this.health = {
        reactiveBalance: reactiveBalance.toString(),
        reactiveDebt: reactiveDebt.toString(),
        callbackGasLimit: callbackGasLimit.toString(),
        escrows,
        checkedAt: Date.now(),
      };
    } catch (err) {
      console.error("[indexer] health check failed", short(err));
    }
  }

  // ------------------------------------------------------------------ persistence

  private load() {
    try {
      if (!existsSync(this.file)) return;
      const p = JSON.parse(readFileSync(this.file, "utf8")) as Persisted;
      if (p.version !== PERSIST_VERSION || p.deploymentKey !== deploymentKey) {
        console.log("[indexer] saved index is for other contracts; starting fresh");
        return;
      }
      for (const r of p.records) this.records.set(r.hash, r);
      for (const [k, v] of p.blockTimes) this.blockTimes.set(k, v);
      for (const [k, next] of Object.entries(p.cursors)) {
        const cfg = k === "reactive" ? undefined : routeChainById(Number(k));
        const max = k === "reactive" ? reactiveChain.maxChunk : (cfg?.maxChunk ?? 10n);
        const start = k === "reactive" ? reactiveChain.startBlock : (cfg?.escrowStartBlock ?? BigInt(next));
        this.cursors.set(k, { start, next: BigInt(next), head: BigInt(next), chunk: max, maxChunk: max });
      }
      console.log(`[indexer] resumed: ${this.records.size} intents, ${this.cursors.size} cursors`);
    } catch (err) {
      console.warn("[indexer] could not load saved index; starting fresh", short(err));
    }
  }

  private save() {
    try {
      mkdirSync(DATA_DIR, { recursive: true });
      const p: Persisted = {
        version: PERSIST_VERSION,
        deploymentKey,
        cursors: Object.fromEntries([...this.cursors].map(([k, c]) => [k, c.next.toString()])),
        records: [...this.records.values()],
        blockTimes: [...this.blockTimes],
      };
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(p));
      renameSync(tmp, this.file); // atomic replace
      this.lastSave = Date.now();
      this.dirty = false;
    } catch (err) {
      console.warn("[indexer] save failed", short(err));
    }
  }

  // ------------------------------------------------------------------ helpers

  private async loadTokens() {
    await Promise.all(
      routeChains.flatMap((c) =>
        [c.inputToken, c.outputToken]
          .filter((a): a is Address => Boolean(a))
          .map(async (address) => {
            const client = this.pub.get(String(c.id));
            if (!client || this.tokens.has(`${c.id}:${address.toLowerCase()}`)) return;
            try {
              const [symbol, decimals] = await Promise.all([
                client.readContract({ address, abi: TestTokenAbi, functionName: "symbol" }),
                client.readContract({ address, abi: TestTokenAbi, functionName: "decimals" }),
              ]);
              this.tokens.set(`${c.id}:${address.toLowerCase()}`, { address, symbol, decimals });
            } catch (err) {
              console.error("[indexer] token metadata failed", short(err));
            }
          }),
      ),
    );
  }

  private token(chainId: number, address: string): TokenInfo {
    return this.tokens.get(`${chainId}:${address.toLowerCase()}`) ?? { address, symbol: "?", decimals: 18 };
  }

  private record(hash: Hex): Rec {
    let r = this.records.get(hash);
    if (!r) this.records.set(hash, (r = { hash }));
    return r;
  }

  private explorer(chainId: number) {
    return chainId === reactiveChain.id ? reactiveChain.explorer : routeChainById(chainId)!.explorer;
  }

  private async step(chainId: number, log: { transactionHash: Hex | null; blockNumber: bigint | null }): Promise<Step> {
    const block = log.blockNumber ?? 0n;
    const id = `${chainId}:${block}`;
    let ts = this.blockTimes.get(id);
    if (ts === undefined) {
      const key = chainId === reactiveChain.id ? "reactive" : String(chainId);
      const b = await this.pub.get(key)!.getBlock({ blockNumber: block });
      ts = Number(b.timestamp);
      this.blockTimes.set(id, ts);
    }
    return { tx: log.transactionHash ?? "", block: Number(block), ts, url: `${this.explorer(chainId)}/tx/${log.transactionHash}` };
  }

  // ------------------------------------------------------------------ snapshot

  snapshot(): DashboardState {
    const now = Math.floor(Date.now() / 1000);
    const intents: IntentView[] = [...this.records.values()]
      .filter((r) => r.opened && r.originChainId !== undefined && ref(r.originChainId))
      .map((r) => ({
        hash: r.hash,
        status: statusOf(r, now),
        origin: ref(r.originChainId)!,
        dest: ref(r.destChainId),
        // Resolve token metadata at read time so a failed early lookup doesn't stick as "?".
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
    for (const c of routeChains) {
      if (c.escrow) contracts.push({ name: "IntentEscrow", chain: c.name, address: c.escrow, url: `${c.explorer}/address/${c.escrow}` });
      if (c.settler) contracts.push({ name: "FillSettler", chain: c.name, address: c.settler, url: `${c.explorer}/address/${c.settler}` });
    }
    contracts.push({
      name: "RecoilReactive",
      chain: reactiveChain.name,
      address: reactiveChain.reactive,
      url: `${reactiveChain.explorer}/address/${reactiveChain.reactive}`,
    });

    const routes = routeChains.flatMap((o) =>
      o.escrow ? routeChains.filter((d) => d.id !== o.id && d.settler).map((d) => ({ origin: ref(o.id)!, dest: ref(d.id)! })) : [],
    );

    return {
      intents,
      chains: [
        ...routeChains.filter((c) => this.cursors.has(String(c.id))).map((c) => chainSync(String(c.id), c.name)),
        chainSync("reactive", reactiveChain.name),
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
const short = (err: unknown) => {
  if (!(err instanceof Error)) return String(err).slice(0, 200);
  // viem puts the useful part (status, URL, RPC message) in `details` / later lines, not the first line.
  const e = err as Error & { shortMessage?: string; details?: string; status?: number };
  const head = e.shortMessage ?? e.message.split("\n")[0];
  return [head, e.status ? `status ${e.status}` : "", e.details ?? ""].filter(Boolean).join(" | ").slice(0, 300);
};

// One indexer per server process (survives dev hot reloads).
const g = globalThis as unknown as { __recoilIndexer?: Indexer };
export function getIndexer(): Indexer {
  if (!g.__recoilIndexer) {
    g.__recoilIndexer = new Indexer();
    g.__recoilIndexer.start();
  }
  return g.__recoilIndexer;
}
