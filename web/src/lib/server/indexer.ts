import "server-only";

import {
  createPublicClient,
  decodeAbiParameters,
  numberToHex,
  http,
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
import type { ChainKey, ChainSync, DashboardState, Health, IntentStatus, IntentView, Step, TokenInfo } from "../types";
import { chains, contracts, SYSTEM_CONTRACT } from "./config";

/*
 * In-memory, incremental indexer for the three Recoil chains.
 *
 *  - Sepolia (origin): full history from the escrow's deploy block. IntentOpened / IntentSettled /
 *    SettlementRejected / IntentRefunded, plus callback-proxy logs carrying our settle() payload.
 *  - Reactive Lasna: full history of RecoilReactive.SettlementRequested (large chunks are fine there).
 *  - Base Sepolia: free-tier RPCs cap eth_getLogs at 10 blocks and Base makes ~5 blocks/s, so a history
 *    backfill is impractical. Instead, every Reactive reaction carries the fill's LogRecord (block number, tx
 *    hash, topics, data) in the Lasna transaction input, so fills are recovered exactly from Lasna. A live tail
 *    on Base also shows fills that Reactive hasn't reacted to yet.
 *
 * Request spans adapt: they halve when an RPC rejects a range and grow back on success.
 */

const TICK_MS = 2_500;
const REQUESTS_PER_TICK = 24;
const HEALTH_EVERY_MS = 15_000;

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

type Client = PublicClient;

interface Cursor {
  next: bigint;
  chunk: bigint;
  maxChunk: bigint;
  head: bigint;
  error?: string;
}

interface Record_ {
  hash: Hex;
  opened?: IntentView["opened"];
  filled?: IntentView["filled"];
  reacted?: Step;
  callbackFailed?: Step;
  settled?: IntentView["settled"];
}

class Indexer {
  private clients: Record<ChainKey, Client>;
  private cursors: Record<ChainKey, Cursor>;
  private records = new Map<Hex, Record_>();
  private blockTimes = new Map<string, number>();
  private tokens = new Map<string, TokenInfo>();
  private health?: Health;
  private lastHealth = 0;
  private destTailStart?: bigint;
  private running = false;
  private budget = 0;

  constructor() {
    const mk = (rpc: string) => createPublicClient({ transport: http(rpc, { retryCount: 1, timeout: 15_000 }) }) as Client;
    this.clients = { origin: mk(chains.origin.rpc), dest: mk(chains.dest.rpc), reactive: mk(chains.reactive.rpc) };
    const cur = (start: bigint, max: bigint): Cursor => ({ next: start, chunk: max, maxChunk: max, head: start });
    this.cursors = {
      origin: cur(chains.origin.startBlock, chains.origin.maxChunk),
      dest: cur(0n, chains.dest.maxChunk), // set on first tick (tail from head)
      reactive: cur(chains.reactive.startBlock, chains.reactive.maxChunk),
    };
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
    if (this.tokens.size < 2) await this.loadTokens(); // retried every tick until both tokens resolve

    await Promise.all([this.refreshHead("origin"), this.refreshHead("dest"), this.refreshHead("reactive")]);
    if (this.destTailStart === undefined && this.cursors.dest.head > 0n) {
      this.destTailStart = this.cursors.dest.head;
      this.cursors.dest.next = this.destTailStart;
    }

    // Reactive first (cheap, big chunks; also recovers fills), then origin history, then the Base live tail.
    await this.scan("reactive", (logs) => this.onReactiveLogs(logs), [contracts.reactive]);
    await this.scan("origin", (logs) => this.onOriginLogs(logs), [contracts.escrow, contracts.callbackProxy]);
    await this.scan("dest", (logs) => this.onDestLogs(logs), [contracts.settler]);

    if (Date.now() - this.lastHealth > HEALTH_EVERY_MS) await this.refreshHealth();
  }

  private async refreshHead(key: ChainKey) {
    try {
      this.cursors[key].head = await this.clients[key].getBlockNumber();
    } catch (err) {
      this.cursors[key].error = short(err);
    }
  }

  /** Scans forward from the cursor in adaptive chunks until head or the request budget runs out. */
  private async scan(key: ChainKey, onLogs: (logs: Log[]) => Promise<void>, address: Address[]) {
    const c = this.cursors[key];
    while (c.next <= c.head && this.budget > 0) {
      const to = minB(c.next + c.chunk - 1n, c.head);
      this.budget--;
      try {
        const logs = await this.clients[key].getLogs({ address, fromBlock: c.next, toBlock: to });
        await onLogs(logs);
        c.next = to + 1n;
        c.error = undefined;
        if (c.chunk < c.maxChunk) c.chunk = minB(c.chunk * 2n, c.maxChunk);
      } catch (err) {
        c.error = short(err);
        if (c.chunk > 1n) c.chunk = c.chunk / 2n;
        else break; // even a single block failed: give up until next tick
      }
    }
  }

  // ------------------------------------------------------------------ chain handlers

  private async onOriginLogs(logs: Log[]) {
    const escrowLogs = logs.filter((l) => eqAddr(l.address, contracts.escrow));
    for (const ev of parseEventLogs({
      abi: IntentEscrowAbi,
      logs: escrowLogs,
      eventName: ["IntentOpened", "IntentSettled", "SettlementRejected", "IntentRefunded"],
    })) {
      const step = await this.step("origin", ev);
      const hash = ev.args.intentHash as Hex;
      const r = this.record(hash);
      if (ev.eventName === "IntentOpened") {
        const i = ev.args.intent;
        r.opened = {
          ...step,
          user: i.user,
          inputAmount: i.inputAmount.toString(),
          input: this.token(i.inputToken),
          minOutput: i.minOutput.toString(),
          output: this.token(i.outputToken),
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
      if (!eqAddr(l.address, contracts.callbackProxy)) continue;
      const data = l.data.toLowerCase();
      const at = data.indexOf(SETTLE_SELECTOR);
      if (at < 0) continue;
      const hash = `0x${data.slice(at + 8 + 64, at + 8 + 128)}` as Hex;
      const r = this.records.get(hash);
      if (r && !r.callbackFailed) r.callbackFailed = await this.step("origin", l);
    }
  }

  private async onReactiveLogs(logs: Log[]) {
    for (const ev of parseEventLogs({ abi: RecoilReactiveAbi, logs, eventName: "SettlementRequested" })) {
      const r = this.record(ev.args.intentHash as Hex);
      r.reacted = await this.step("reactive", ev);
      if (!r.filled && ev.transactionHash) await this.recoverFill(r, ev.transactionHash);
    }
  }

  /** Decodes the Base fill's LogRecord from the Lasna transaction that delivered it to react(). */
  private async recoverFill(r: Record_, lasnaTx: Hex) {
    try {
      const tx = await this.clients.reactive.getTransaction({ hash: lasnaTx });
      const [, rec] = decodeAbiParameters(reactInputParams, `0x${tx.input.slice(10)}`);
      if (Number(rec.chainId) !== chains.dest.chainId || !eqAddr(rec.contractAddress, contracts.settler)) return;
      const [, , amountOut] = decodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint256" }], rec.data);
      const fillTx = numberToHex(rec.txHash, { size: 32 });
      const step = await this.step("dest", { transactionHash: fillTx, blockNumber: rec.blockNumber });
      r.filled = { ...step, solver: numberToHex(rec.topic3, { size: 32 }).replace(/^0x0{24}/, "0x"), amountOut: amountOut.toString() };
    } catch (err) {
      console.warn("[indexer] could not recover fill from Lasna tx", lasnaTx, short(err));
    }
  }

  private async onDestLogs(logs: Log[]) {
    for (const ev of parseEventLogs({ abi: FillSettlerAbi, logs, eventName: "Filled" })) {
      const r = this.record(ev.args.intentHash as Hex);
      r.filled = { ...(await this.step("dest", ev)), solver: ev.args.solver, amountOut: ev.args.amountOut.toString() };
    }
  }

  // ------------------------------------------------------------------ health

  private async refreshHealth() {
    this.lastHealth = Date.now();
    try {
      const [reactiveBalance, reactiveDebt, escrowBalance, escrowDebt, callbackGasLimit] = await Promise.all([
        this.clients.reactive.getBalance({ address: contracts.reactive }),
        this.clients.reactive.readContract({ address: SYSTEM_CONTRACT, abi: systemAbi, functionName: "debt", args: [contracts.reactive] }),
        this.clients.origin.getBalance({ address: contracts.escrow }),
        this.clients.origin.readContract({ address: contracts.callbackProxy, abi: systemAbi, functionName: "debt", args: [contracts.escrow] }),
        this.clients.reactive.readContract({ address: contracts.reactive, abi: RecoilReactiveAbi, functionName: "callbackGasLimit" }),
      ]);
      this.health = {
        reactiveBalance: reactiveBalance.toString(),
        reactiveDebt: reactiveDebt.toString(),
        escrowBalance: escrowBalance.toString(),
        escrowDebt: escrowDebt.toString(),
        callbackGasLimit: callbackGasLimit.toString(),
        checkedAt: Date.now(),
      };
    } catch (err) {
      console.error("[indexer] health check failed", short(err));
    }
  }

  // ------------------------------------------------------------------ helpers

  private async loadTokens() {
    const load = async (client: Client, address: Address) => {
      const [symbol, decimals] = await Promise.all([
        client.readContract({ address, abi: TestTokenAbi, functionName: "symbol" }),
        client.readContract({ address, abi: TestTokenAbi, functionName: "decimals" }),
      ]);
      this.tokens.set(address.toLowerCase(), { address, symbol, decimals });
    };
    try {
      await Promise.all([load(this.clients.origin, contracts.inputToken), load(this.clients.dest, contracts.outputToken)]);
    } catch (err) {
      console.error("[indexer] token metadata failed", short(err));
    }
  }

  private token(address: string): TokenInfo {
    return this.tokens.get(address.toLowerCase()) ?? { address, symbol: "?", decimals: 18 };
  }

  private record(hash: Hex): Record_ {
    let r = this.records.get(hash);
    if (!r) this.records.set(hash, (r = { hash }));
    return r;
  }

  private async step(key: ChainKey, log: { transactionHash: Hex | null; blockNumber: bigint | null }): Promise<Step> {
    const block = log.blockNumber ?? 0n;
    const id = `${key}:${block}`;
    let ts = this.blockTimes.get(id);
    if (ts === undefined) {
      const b = await this.clients[key].getBlock({ blockNumber: block });
      ts = Number(b.timestamp);
      this.blockTimes.set(id, ts);
    }
    return { tx: log.transactionHash ?? "", block: Number(block), ts, url: `${chains[key].explorer}/tx/${log.transactionHash}` };
  }

  // ------------------------------------------------------------------ snapshot

  snapshot(): DashboardState {
    const now = Math.floor(Date.now() / 1000);
    const intents: IntentView[] = [...this.records.values()]
      .filter((r) => r.opened)
      .map((r) => {
        // Resolve token metadata at read time so a failed early lookup doesn't stick as "?".
        const opened = r.opened && { ...r.opened, input: this.token(r.opened.input.address), output: this.token(r.opened.output.address) };
        r = { ...r, opened };
        const settleSeconds = r.filled && r.settled?.kind === "settled" ? r.settled.ts - r.filled.ts : undefined;
        return { ...r, status: statusOf(r, now), settleSeconds };
      })
      .sort((a, b) => (b.opened?.block ?? 0) - (a.opened?.block ?? 0));

    const times = intents.flatMap((i) => (i.settleSeconds !== undefined ? [i.settleSeconds] : [])).sort((a, b) => a - b);
    const chainSync = (key: ChainKey): ChainSync => {
      const c = this.cursors[key];
      const start = key === "dest" ? (this.destTailStart ?? c.head) : chains[key].startBlock;
      const span = Number(c.head - start);
      const done = Number(minB(c.next, c.head + 1n) - start);
      return {
        key,
        name: chains[key].name,
        head: Number(c.head),
        synced: Number(c.next - 1n),
        startBlock: Number(start),
        progress: key === "dest" ? (this.destTailStart === undefined ? 0 : 1) : span <= 0 ? 1 : Math.min(1, Math.max(0, done / span)),
        lag: Math.max(0, Number(c.head - (c.next - 1n))),
        tailOnly: key === "dest",
        error: c.error,
      };
    };

    return {
      intents,
      chains: [chainSync("origin"), chainSync("dest"), chainSync("reactive")],
      health: this.health,
      stats: {
        total: intents.length,
        settled: intents.filter((i) => i.status === "settled").length,
        inFlight: intents.filter((i) => ["open", "filled", "reacted"].includes(i.status)).length,
        failed: intents.filter((i) => ["rejected", "callback_failed"].includes(i.status)).length,
        medianSettleSec: times.length ? times[Math.floor((times.length - 1) / 2)] : undefined,
        fastestSettleSec: times[0],
      },
      contracts: {
        escrow: { address: contracts.escrow, url: `${chains.origin.explorer}/address/${contracts.escrow}` },
        settler: { address: contracts.settler, url: `${chains.dest.explorer}/address/${contracts.settler}` },
        reactive: { address: contracts.reactive, url: `${chains.reactive.explorer}/address/${contracts.reactive}` },
      },
      updatedAt: Date.now(),
    };
  }
}

function statusOf(r: Record_, now: number): IntentStatus {
  if (r.settled) return r.settled.kind;
  if (r.callbackFailed) return "callback_failed";
  if (r.reacted) return "reacted";
  if (r.filled) return "filled";
  if (r.opened && now > r.opened.fillDeadline) return "expired";
  return "open";
}

const minB = (a: bigint, b: bigint) => (a < b ? a : b);
const eqAddr = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const short = (err: unknown) => (err instanceof Error ? err.message : String(err)).split("\n")[0].slice(0, 200);

// One indexer per server process (survives dev hot reloads).
const g = globalThis as unknown as { __recoilIndexer?: Indexer };
export function getIndexer(): Indexer {
  if (!g.__recoilIndexer) {
    g.__recoilIndexer = new Indexer();
    g.__recoilIndexer.start();
  }
  return g.__recoilIndexer;
}
