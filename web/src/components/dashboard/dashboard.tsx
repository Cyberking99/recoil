"use client";

import { useEffect, useRef, useState } from "react";

import { FooterWordmark } from "@/components/site/decor";
import { Nav } from "@/components/site/nav";
import { SectionHeading } from "@/components/site/primitives";

import { IntentCard } from "./intent-card";
import { OpenIntentSection } from "./open-intent";
import { Footer, HealthSection, Hero, HowItWorks, LatencySection, LiveStats, NetworkStrip } from "./sections";
import { DashboardSkeleton, EmptyIntents, ErrorPanel } from "./states";
import { useDashboardState } from "./use-dashboard-state";

export function Dashboard() {
  const { data, error, loading, retry } = useDashboardState();
  const now = useNow(5_000);
  useScrollToHashOnce(Boolean(data));

  return (
    <>
      <Nav />
      <main>
        <Hero data={data} />
        <NetworkStrip data={data} />
        <HowItWorks />
        {data && <LatencySection data={data} />}
        {data && <OpenIntentSection data={data} now={now} />}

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
                <div className="space-y-4">
                  {data.intents.length === 0 ? (
                    <EmptyIntents indexing={data.chains.some((c) => c.progress < 0.999)} />
                  ) : (
                    data.intents.map((i) => <IntentCard key={i.hash} intent={i} now={now} />)
                  )}
                </div>
              </>
            )}
          </div>
        </section>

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
