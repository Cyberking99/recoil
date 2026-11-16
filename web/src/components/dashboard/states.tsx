import { AlertCircle, RefreshCw, Terminal } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading intents">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
      {Array.from({ length: 3 }).map((_, i) => (
        <Skeleton key={i} className="h-48 rounded-3xl" />
      ))}
    </div>
  );
}

export function EmptyIntents({ indexing }: { indexing: boolean }) {
  if (indexing) {
    return (
      <div className="glass rounded-3xl p-8 text-center">
        <p className="text-sm font-medium">Indexing route history…</p>
        <p className="mt-1 text-sm text-muted-foreground">Intents appear here as their blocks are scanned.</p>
      </div>
    );
  }
  return (
    <div className="glass rounded-3xl p-6 sm:p-8">
      <div className="flex items-center gap-2">
        <Terminal className="size-4 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium">No intents yet</p>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Start the solver, then open an intent on Unichain Sepolia or Base Sepolia. It shows up here within seconds.
      </p>
      <pre className="mt-4 overflow-x-auto rounded-2xl border border-border bg-card p-4 font-mono text-xs leading-6">
        <code>
          {`cd solver && pnpm start                                        # terminal 1
cd contracts && ORIGIN=unichain OPEN_ONLY=1 ./script/demo.sh    # terminal 2`}
        </code>
      </pre>
    </div>
  );
}

export function ErrorPanel({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="glass flex flex-col items-start gap-3 rounded-3xl border-destructive/40 p-6">
      <div className="flex items-center gap-2">
        <AlertCircle className="size-4 text-destructive" aria-hidden />
        <p className="text-sm font-medium">Couldn&apos;t load settlement data</p>
      </div>
      <p className="text-sm text-muted-foreground">{message}</p>
      <Button variant="secondary" onClick={onRetry}>
        <RefreshCw aria-hidden /> Try again
      </Button>
    </div>
  );
}
