import { AlertCircle, RefreshCw, Terminal } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export function DashboardSkeleton() {
  return (
    <div className="space-y-8" aria-busy="true" aria-label="Loading dashboard">
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-3">
          <Skeleton className="h-4 w-72" />
          <Skeleton className="h-20 w-48" />
          <Skeleton className="h-4 w-64" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
        <Skeleton className="h-80" />
      </div>
    </div>
  );
}

export function EmptyIntents({ indexing }: { indexing: boolean }) {
  if (indexing) {
    return (
      <div className="rounded-xl border border-dashed border-border p-8 text-center">
        <p className="text-sm font-medium">Indexing Sepolia history…</p>
        <p className="mt-1 text-sm text-muted-foreground">Intents appear here as their blocks are scanned.</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-dashed border-border p-6 sm:p-8">
      <div className="flex items-center gap-2">
        <Terminal className="size-4 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium">No intents yet</p>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Start the solver, then open an intent on Sepolia. It shows up here within a few seconds.
      </p>
      <pre className="mt-4 overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs leading-6">
        <code>
          {`cd solver && pnpm start                         # terminal 1
cd contracts && OPEN_ONLY=1 ./script/demo.sh     # terminal 2`}
        </code>
      </pre>
    </div>
  );
}

export function ErrorPanel({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/50 p-5">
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
