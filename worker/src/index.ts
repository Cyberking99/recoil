import type { DashboardState } from "../../web/src/lib/types";
import { CORS, handleApi } from "./api";
import { IndexerDO } from "./indexer-do";

export { IndexerDO };

/**
 * Per-isolate snapshot cache. Many browsers polling /api/state collapse into at most one Durable Object call
 * per isolate per CACHE_MS (DO requests count toward the free 100k/day). The Cache API is unavailable on
 * workers.dev, so this lives in memory. Every other /api route is computed from the same snapshot.
 */
const CACHE_MS = 2_000;
let cached: { at: number; body: string; state: DashboardState } | undefined;

function indexer(env: Env) {
  return env.INDEXER.getByName("main") as DurableObjectStub<IndexerDO>;
}

async function snapshot(env: Env) {
  if (!cached || Date.now() - cached.at > CACHE_MS) {
    const state: DashboardState = await indexer(env).snapshot();
    cached = { at: Date.now(), body: JSON.stringify(state), state };
  }
  return cached;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api")) return env.ASSETS.fetch(request);

    if (request.method === "OPTIONS") return new Response(null, { headers: { ...CORS, "Access-Control-Allow-Methods": "GET" } });
    if (request.method !== "GET") return Response.json({ error: "Method not allowed" }, { status: 405, headers: CORS });
    try {
      const snap = await snapshot(env);
      if (url.pathname === "/api/state") {
        return new Response(snap.body, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS } });
      }
      return handleApi(url.pathname, url.searchParams, snap.state, url.origin);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Indexer unavailable";
      return Response.json({ error: message }, { status: 500, headers: CORS });
    }
  },

  /** Cron safety net: restart the indexer's alarm chain if it ever stopped. */
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    await indexer(env).ensureRunning();
  },
} satisfies ExportedHandler<Env>;
