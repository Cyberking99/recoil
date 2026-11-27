"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useEffect, useRef } from "react";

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
import { useNow } from "./use-now";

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
                  <div className="space-y-4">
                    {data.intents.slice(0, 3).map((i) => (
                      <IntentCard key={i.hash} intent={i} now={now} />
                    ))}
                    <div className="flex justify-center pt-4">
                      <Link
                        href="/intents"
                        className="glass inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-medium transition-transform hover:-translate-y-px focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        View all {data.intents.length} intents <ArrowRight className="size-4" aria-hidden />
                      </Link>
                    </div>
                  </div>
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
