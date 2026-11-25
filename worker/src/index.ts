import type { DashboardState } from "../../web/src/lib/types";
import { IndexerDO } from "./indexer-do";

export { IndexerDO };

/**
 * Per-isolate snapshot cache. Many browsers polling /api/state collapse into at most one Durable Object call
 * per isolate per CACHE_MS (DO requests count toward the free 100k/day). The Cache API is unavailable on
 * workers.dev, so this lives in memory.
 */
const CACHE_MS = 2_000;
let cached: { at: number; body: string } | undefined;

const CORS = { "Access-Control-Allow-Origin": "*" }; // public data; lets `next dev` call `wrangler dev`

function indexer(env: Env) {
  return env.INDEXER.getByName("main") as DurableObjectStub<IndexerDO>;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/state") {
      if (request.method === "OPTIONS") return new Response(null, { headers: { ...CORS, "Access-Control-Allow-Methods": "GET" } });
      try {
        if (!cached || Date.now() - cached.at > CACHE_MS) {
          const state: DashboardState = await indexer(env).snapshot();
          cached = { at: Date.now(), body: JSON.stringify(state) };
        }
        return new Response(cached.body, {
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Indexer unavailable";
        return Response.json({ error: message }, { status: 500, headers: CORS });
      }
    }

    if (url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    return env.ASSETS.fetch(request);
  },

  /** Cron safety net: restart the indexer's alarm chain if it ever stopped. */
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    await indexer(env).ensureRunning();
  },
} satisfies ExportedHandler<Env>;
