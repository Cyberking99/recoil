import { DurableObject } from "cloudflare:workers";

import type { DashboardState, Health, SolverActivity } from "../../web/src/lib/types";
import { loadConfig, type Config } from "./config";
import { IndexerCore, short, type PersistedState, type Rec } from "./core";

/** Wake every few seconds: ~29k alarms/day stays well inside the free 100k Durable Object requests/day. */
const ALARM_MS = 3_000;
/** Each alarm invocation may make at most this many outbound requests (Free plan: 50 subrequests). */
const FETCHES_PER_TICK = 40;
/** Cursor/health persistence is throttled to keep rows written under the free 100k/day. */
const SAVE_CURSORS_EVERY_MS = 30_000;

/**
 * The single Recoil indexer. State lives in this object's SQLite storage, so evictions and redeploys resume
 * where they left off. A saved index for different contracts (new deployment) is discarded automatically.
 */
export class IndexerDO extends DurableObject<Env> {
  private cfg: Config;
  private core!: IndexerCore;
  private lastCursorSave = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.cfg = loadConfig(env);
    ctx.blockConcurrencyWhile(async () => {
      const sql = this.ctx.storage.sql;
      sql.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
      sql.exec(`CREATE TABLE IF NOT EXISTS records (hash TEXT PRIMARY KEY, json TEXT NOT NULL)`);
      sql.exec(`CREATE TABLE IF NOT EXISTS block_times (id TEXT PRIMARY KEY, ts INTEGER NOT NULL)`);

      const key = sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'deploymentKey'`).toArray()[0]?.value;
      if (key !== this.cfg.deploymentKey) {
        // Contracts changed: start a fresh index.
        sql.exec(`DELETE FROM records`);
        sql.exec(`DELETE FROM block_times`);
        sql.exec(`DELETE FROM meta`);
        sql.exec(`INSERT INTO meta (key, value) VALUES ('deploymentKey', ?)`, this.cfg.deploymentKey);
      }

      const meta = (k: string) => sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = ?`, k).toArray()[0]?.value;
      const saved: PersistedState = {
        records: sql.exec<{ json: string }>(`SELECT json FROM records`).toArray().map((r) => JSON.parse(r.json) as Rec),
        blockTimes: sql.exec<{ id: string; ts: number }>(`SELECT id, ts FROM block_times`).toArray().map((r) => [r.id, r.ts]),
        cursors: JSON.parse(meta("cursors") ?? "{}") as Record<string, string>,
        health: meta("health") ? (JSON.parse(meta("health")!) as Health) : undefined,
        activity: meta("activity") ? (JSON.parse(meta("activity")!) as SolverActivity[]) : undefined,
      };

      this.core = new IndexerCore(
        this.cfg,
        {
          saveRecord: (r) => sql.exec(`INSERT OR REPLACE INTO records (hash, json) VALUES (?, ?)`, r.hash, JSON.stringify(r)),
          saveBlockTime: (id, ts) => sql.exec(`INSERT OR REPLACE INTO block_times (id, ts) VALUES (?, ?)`, id, ts),
          // Only written when the solver acts (fills, skips, refunds), so row writes stay low.
          saveActivity: (a) => sql.exec(`INSERT OR REPLACE INTO meta (key, value) VALUES ('activity', ?)`, JSON.stringify(a)),
        },
        saved,
        env.SOLVER_PRIVATE_KEY
          ? {
              key: env.SOLVER_PRIVATE_KEY as `0x${string}`,
              price: Number(env.SOLVER_PRICE ?? 2600),
              minEdgeBps: BigInt(env.SOLVER_MIN_EDGE_BPS ?? 50),
            }
          : undefined,
      );
    });
  }

  /** Called by the Worker (requests and the cron safety net): make sure the alarm chain is running. */
  async ensureRunning(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 100);
  }

  async snapshot(): Promise<DashboardState> {
    await this.ensureRunning();
    return this.core.snapshot();
  }

  async alarm(): Promise<void> {
    // Schedule the next wake-up first, so an error below can't break the chain.
    await this.ctx.storage.setAlarm(Date.now() + ALARM_MS);
    try {
      const fetches = await this.core.tick(FETCHES_PER_TICK);
      if (Date.now() - this.lastCursorSave > SAVE_CURSORS_EVERY_MS) this.saveCursors();
      if (fetches >= FETCHES_PER_TICK) console.log(`[indexer] tick used its budget (${fetches} requests); continuing next tick`);
    } catch (err) {
      console.error("[indexer] tick failed", short(err));
    }
  }

  private saveCursors() {
    const sql = this.ctx.storage.sql;
    sql.exec(`INSERT OR REPLACE INTO meta (key, value) VALUES ('cursors', ?)`, JSON.stringify(this.core.cursorState()));
    const h = this.core.healthState();
    if (h) sql.exec(`INSERT OR REPLACE INTO meta (key, value) VALUES ('health', ?)`, JSON.stringify(h));
    this.lastCursorSave = Date.now();
  }
}
