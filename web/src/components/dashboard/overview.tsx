import { ExternalLink } from "lucide-react";

import { formatDuration, formatNative, shortHash } from "@/lib/format";
import type { DashboardState } from "@/lib/types";
import { cn } from "@/lib/utils";

function Stat({ label, value, emphasis }: { label: string; value: number | string; emphasis?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-1 font-mono text-2xl font-semibold tabular-nums", emphasis && "text-primary")}>{value}</p>
    </div>
  );
}

export function Hero({ data }: { data: DashboardState }) {
  const { stats } = data;
  return (
    <section aria-labelledby="hero-title" className="grid gap-6 lg:grid-cols-[1.2fr_1fr] lg:items-end">
      <div>
        <h1 id="hero-title" className="text-sm font-medium text-muted-foreground">
          Median settlement · fill on Base Sepolia → solver repaid on Sepolia
        </h1>
        <p className="mt-2 font-mono text-6xl font-semibold tracking-tight tabular-nums sm:text-7xl">
          {stats.medianSettleSec !== undefined ? (
            <span className="bg-brand-accent bg-clip-text text-transparent">{formatDuration(stats.medianSettleSec)}</span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          {stats.settled > 0
            ? `Across ${stats.settled} settled intent${stats.settled === 1 ? "" : "s"}${
                stats.fastestSettleSec !== undefined ? `, fastest ${formatDuration(stats.fastestSettleSec)}` : ""
              }. No relayer, no oracle.`
            : "Settled by a Reactive contract. No relayer, no oracle."}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Intents" value={stats.total} />
        <Stat label="Settled" value={stats.settled} emphasis />
        <Stat label="In flight" value={stats.inFlight} />
        <Stat label="Failed" value={stats.failed} />
      </div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-mono whitespace-nowrap tabular-nums">{children}</dd>
    </div>
  );
}

function ContractLink({ name, chain, address, url }: { name: string; chain: string; address: string; url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="flex min-h-11 items-center justify-between gap-3 rounded-md px-2 py-1.5 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <span className="min-w-0">
        <span className="block text-sm">{name}</span>
        <span className="block text-xs text-muted-foreground">{chain}</span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 font-mono text-xs text-muted-foreground">
        {shortHash(address, 4, 4)}
        <ExternalLink className="size-3" aria-hidden />
      </span>
    </a>
  );
}

export function HealthPanel({ data }: { data: DashboardState }) {
  const h = data.health;
  const reactiveInDebt = h && BigInt(h.reactiveDebt) > 0n;
  const escrowInDebt = h && BigInt(h.escrowDebt) > 0n;

  return (
    <section aria-labelledby="health-title" className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <h2 id="health-title" className="text-base font-medium">
        Settlement health
      </h2>
      {h ? (
        <dl className="mt-2 divide-y divide-border">
          <Row label="Reactive balance">{formatNative(h.reactiveBalance)} lREACT</Row>
          <Row label="Reactive debt">
            <span className={cn(reactiveInDebt && "text-destructive-foreground")}>
              {reactiveInDebt ? `${formatNative(h.reactiveDebt, 6)} lREACT · paused` : "none"}
            </span>
          </Row>
          <Row label="Escrow fee budget">{formatNative(h.escrowBalance, 6)} ETH</Row>
          <Row label="Escrow debt">
            <span className={cn(escrowInDebt && "text-destructive-foreground")}>
              {escrowInDebt ? `${formatNative(h.escrowDebt, 6)} ETH · paused` : "none"}
            </span>
          </Row>
          <Row label="Callback gas limit">{Number(h.callbackGasLimit).toLocaleString("en-US")}</Row>
        </dl>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">Checking balances…</p>
      )}
      <div className="mt-3 border-t border-border pt-2">
        <ContractLink name="IntentEscrow" chain="Sepolia" {...data.contracts.escrow} />
        <ContractLink name="FillSettler" chain="Base Sepolia" {...data.contracts.settler} />
        <ContractLink name="RecoilReactive" chain="Reactive Lasna" {...data.contracts.reactive} />
      </div>
    </section>
  );
}

export function ChainStrip({ data }: { data: DashboardState }) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Indexer status per chain">
      {data.chains.map((c) => {
        const syncing = c.progress < 0.999;
        return (
          <li
            key={c.key}
            className={cn(
              "inline-flex h-8 items-center gap-2 rounded-full border px-3 text-xs",
              c.error ? "border-destructive/60" : "border-border",
            )}
            title={c.error}
          >
            <span
              aria-hidden
              className={cn(
                "size-2 rounded-full",
                c.error ? "bg-destructive" : syncing ? "bg-muted-foreground" : "bg-primary motion-safe:animate-pulse",
              )}
            />
            <span className="font-medium">{c.name}</span>
            <span className="font-mono text-muted-foreground tabular-nums">
              {syncing ? `indexing ${Math.floor(c.progress * 100)}%` : `#${c.head.toLocaleString("en-US")}`}
            </span>
            {c.error && <span className="sr-only">RPC error: {c.error}</span>}
          </li>
        );
      })}
    </ul>
  );
}
