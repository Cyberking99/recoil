"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { Nav } from "@/components/site/nav";
import { SectionHeading } from "@/components/site/primitives";

import { IntentList } from "./intent-list";
import { Footer, LiveStats } from "./sections";
import { DashboardSkeleton, EmptyIntents, ErrorPanel } from "./states";
import { useDashboardState } from "./use-dashboard-state";
import { useNow } from "./use-now";

/** /intents: every indexed intent, searchable, filterable and paginated. */
export function AllIntents() {
  const { data, error, loading, retry } = useDashboardState();
  const now = useNow(5_000);

  return (
    <>
      <Nav />
      <main className="flex-1">
        <section aria-labelledby="all-title" className="py-16 sm:py-20">
          <div className="mx-auto max-w-6xl space-y-10 px-4 sm:px-6">
            <Link
              href="/#intents"
              className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <ArrowLeft className="size-4" aria-hidden /> Back to the dashboard
            </Link>
            <SectionHeading
              id="all-title"
              tag="Explorer"
              lead="All intents,"
              accent="every hop."
              sub="Search by intent hash, any transaction hash, or a user or solver address. Live: updates every 2 seconds. Also available as JSON at /api/intents."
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
      </main>
      <Footer data={data} />
    </>
  );
}
