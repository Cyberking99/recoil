"use client";

import { Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { FooterWordmark } from "@/components/site/decor";
import { Nav } from "@/components/site/nav";
import { SectionHeading } from "@/components/site/primitives";

import { IntentCard } from "./intent-card";
import { IntentFlowProvider } from "./intent-flow";
import { OpenIntentSection } from "./open-intent";
import { SolverSection } from "./solver-panel";
import { Footer, HealthSection, Hero, HowItWorks, LatencySection, LiveStats, NetworkStrip } from "./sections";
import { DashboardSkeleton, EmptyIntents, ErrorPanel } from "./states";
import { useDashboardState } from "./use-dashboard-state";
import type { IntentStatus, IntentView } from "@/lib/types";
import { cn } from "@/lib/utils";

export function Dashboard() {
  const { data, error, loading, retry } = useDashboardState();
  const now = useNow(5_000);
  useScrollToHashOnce(Boolean(data));

  return (
    <>
      <Nav />
      <main>
        <IntentFlowProvider data={data}>
          <Hero data={data} />
          <NetworkStrip data={data} />
          <HowItWorks />
          {data && <LatencySection data={data} />}
          {data && <OpenIntentSection data={data} now={now} />}
        </IntentFlowProvider>

        <section id="intents" aria-labelledby="intents-title" className="scroll-mt-20 py-24">
          <div className="mx-auto max-w-6xl space-y-10 px-4 sm:px-6">
            <SectionHeading
              id="intents-title"
              tag="Live"
              lead="Every intent,"
              accent="end to end."
              sub="Opened on one chain, filled on the other, reacted on Lasna, repaid where it started. Updates every 2 seconds."
            />

            {error && data && (
              <p role="status" className="glass mx-auto max-w-md rounded-full px-4 py-2 text-center text-xs text-muted-foreground">
                Lost connection to the indexer. Showing the last snapshot and retrying.
              </p>
            )}

            {!data && loading && <DashboardSkeleton />}
            {!data && !loading && error && <ErrorPanel message={error} onRetry={retry} />}

            {data && (
              <>
                <LiveStats data={data} />
                {data.intents.length === 0 ? (
                  <EmptyIntents indexing={data.chains.some((c) => c.progress < 0.999)} />
                ) : (
                  <IntentList intents={data.intents} now={now} />
                )}
              </>
            )}
          </div>
        </section>

        {data && <SolverSection data={data} now={now} />}
        {data && <HealthSection data={data} />}
        <FooterWordmark />
      </main>
      <Footer data={data} />
    </>
  );
}

/**
 * Sections below the hero render only once data arrives, so a deep link like /#try has nothing to scroll to on
 * load. Scroll to it once, after the first snapshot renders.
 */
function useScrollToHashOnce(ready: boolean) {
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
  }, [ready]);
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

const FILTERS: { key: string; label: string; statuses?: IntentStatus[] }[] = [
  { key: "all", label: "All" },
  { key: "live", label: "In flight", statuses: ["open", "filled", "reacted"] },
  { key: "settled", label: "Settled", statuses: ["settled"] },
  { key: "refunded", label: "Refunded", statuses: ["refunded", "expired"] },
  { key: "failed", label: "Failed", statuses: ["rejected", "callback_failed"] },
];
const PAGE = 20;

/** Intents with lookup (intent hash, any tx hash, user or solver address) and status filters. */
function IntentList({ intents, now }: { intents: IntentView[]; now?: number }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [shown, setShown] = useState(PAGE);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const statuses = FILTERS.find((f) => f.key === filter)?.statuses;
    return intents.filter((i) => {
      if (statuses && !statuses.includes(i.status)) return false;
      if (!q) return true;
      const fields = [
        i.hash,
        i.opened?.user,
        i.filled?.solver,
        i.opened?.tx,
        i.filled?.tx,
        i.reacted?.tx,
        i.callbackFailed?.tx,
        i.settled?.tx,
      ];
      return fields.some((f) => f?.toLowerCase().includes(q));
    });
  }, [intents, query, filter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="glass flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full px-4 focus-within:ring-2 focus-within:ring-ring">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="sr-only">Search intents</span>
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShown(PAGE);
            }}
            placeholder="Intent hash, tx hash or address"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent font-mono text-sm outline-none placeholder:font-sans placeholder:text-muted-foreground"
          />
        </label>
        <div role="radiogroup" aria-label="Filter by status" className="flex gap-1 overflow-x-auto">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              role="radio"
              aria-checked={filter === f.key}
              onClick={() => {
                setFilter(f.key);
                setShown(PAGE);
              }}
              className={cn(
                "h-9 shrink-0 rounded-full border px-3 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                filter === f.key
                  ? "border-transparent bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="glass rounded-2xl px-5 py-6 text-center text-sm text-muted-foreground">No intents match.</p>
      ) : (
        visible.slice(0, shown).map((i) => <IntentCard key={i.hash} intent={i} now={now} />)
      )}
      {visible.length > shown && (
        <div className="flex justify-center">
          <button
            onClick={() => setShown((n) => n + PAGE)}
            className="glass h-10 rounded-full px-5 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            Show more ({visible.length - shown} left)
          </button>
        </div>
      )}
    </div>
  );
}
