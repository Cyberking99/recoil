"use client";

import { useEffect, useState } from "react";

import { IntentCard } from "./intent-card";
import { ChainStrip, HealthPanel, Hero } from "./overview";
import { DashboardSkeleton, EmptyIntents, ErrorPanel } from "./states";
import { useDashboardState } from "./use-dashboard-state";

export function Dashboard() {
  const { data, error, loading, retry } = useDashboardState();
  const now = useNow(5_000);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-4 py-6">
        <div className="flex items-center gap-3">
          <span aria-hidden className="size-7 rounded-md bg-brand-accent" />
          <div>
            <p className="text-lg font-semibold tracking-tight">Recoil</p>
            <p className="text-xs text-muted-foreground">Cross-chain intents, settled by Reactive Network</p>
          </div>
        </div>
        {data && <ChainStrip data={data} />}
      </header>

      {error && data && (
        <p role="status" className="mb-4 rounded-lg border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
          Lost connection to the indexer. Showing the last snapshot and retrying.
        </p>
      )}

      <main className="space-y-10">
        {!data && loading && <DashboardSkeleton />}
        {!data && !loading && error && <ErrorPanel message={error} onRetry={retry} />}

        {data && (
          <>
            <Hero data={data} />
            <div className="grid gap-6 lg:grid-cols-[1fr_320px] lg:items-start">
              <section aria-labelledby="intents-title" className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <h2 id="intents-title" className="text-xl font-semibold">
                    Intents
                  </h2>
                  <p className="text-xs text-muted-foreground">Newest first · updates every 4s</p>
                </div>
                {data.intents.length === 0 ? (
                  <EmptyIntents indexing={data.chains.some((c) => c.key === "origin" && c.progress < 0.999)} />
                ) : (
                  data.intents.map((i) => <IntentCard key={i.hash} intent={i} now={now} />)
                )}
              </section>
              <aside className="lg:sticky lg:top-6">
                <HealthPanel data={data} />
              </aside>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

/**
 * Re-renders periodically so relative times ("2m ago") stay fresh.
 * Starts undefined: reading the clock during render would be frozen into the prerender (Cache Components).
 */
function useNow(intervalMs: number): number | undefined {
  const [now, setNow] = useState<number>();
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, intervalMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [intervalMs]);
  return now;
}
