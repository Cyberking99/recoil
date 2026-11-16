import { ArrowDown, ArrowDownUp, ExternalLink, FileCheck2, Lock, Radar, Zap } from "lucide-react";

import { HeroDecor } from "@/components/site/decor";
import { Wordmark } from "@/components/site/nav";
import { SectionHeading, Tag } from "@/components/site/primitives";
import { formatAmount, formatDuration, formatNative, shortHash } from "@/lib/format";
import type { DashboardState } from "@/lib/types";
import { cn } from "@/lib/utils";

const focusRing = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none";

// ------------------------------------------------------------------ hero

export function Hero({ data }: { data?: DashboardState }) {
  const latest = data?.intents.find((i) => i.status === "settled");
  const o = latest?.opened;

  return (
    <section id="top" aria-labelledby="hero-title" className="relative isolate overflow-hidden">
      <HeroDecor />
      <div className="mx-auto flex max-w-6xl flex-col items-center px-4 pt-20 pb-24 text-center sm:px-6 sm:pt-28">
        <Tag>Live on testnet · Reactive Omni</Tag>
        <h1 id="hero-title" className="text-display mt-6 text-[2.75rem] sm:text-[4rem]">
          Cross-chain intents,
          <br />
          <span className="text-brand-bright">settled on reflex.</span>
        </h1>
        <p className="text-lead mt-6 max-w-xl text-muted-foreground">
          Solvers fill on Base Sepolia. A Reactive contract repays them on Sepolia. No relayer. No oracle.
        </p>

        {/* Latest settlement card */}
        <div className="glass mt-12 w-full max-w-md rounded-3xl p-3 text-left">
          <div className="rounded-2xl border border-border/70 bg-card/70 p-4">
            <p className="text-base text-muted-foreground">User locks · Sepolia</p>
            <p className="mt-1 flex items-baseline justify-between gap-3">
              <span className="text-[2rem] tracking-[-0.03em] tabular-nums">
                {o ? formatAmount(o.inputAmount, o.input.decimals) : "—"}
              </span>
              <span className="inline-flex h-8 items-center rounded-full border border-border bg-card px-3 text-sm font-medium">
                {o?.input.symbol ?? "tWETH"}
              </span>
            </p>
          </div>
          <div className="relative z-10 -my-3 flex justify-center">
            <span className="flex size-9 items-center justify-center rounded-xl border border-border bg-card shadow-sm">
              <ArrowDownUp className="size-4" aria-hidden />
            </span>
          </div>
          <div className="rounded-2xl border border-border/70 bg-card/70 p-4">
            <p className="text-base text-muted-foreground">Recipient gets · Base Sepolia</p>
            <p className="mt-1 flex items-baseline justify-between gap-3">
              <span className="text-[2rem] tracking-[-0.03em] tabular-nums">
                {latest?.filled ? formatAmount(latest.filled.amountOut, o!.output.decimals, 2) : "—"}
              </span>
              <span className="inline-flex h-8 items-center rounded-full border border-border bg-card px-3 text-sm font-medium">
                {o?.output.symbol ?? "tUSDC"}
              </span>
            </p>
          </div>
          <a
            href="#intents"
            className={cn(
              "mt-3 flex h-12 items-center justify-center gap-2 rounded-2xl bg-brand-accent text-base font-medium text-primary-foreground transition-transform hover:-translate-y-px",
              focusRing,
            )}
          >
            {latest?.settleSeconds !== undefined
              ? `Solver repaid in ${formatDuration(latest.settleSeconds)}`
              : data
                ? "See live intents"
                : "Loading latest settlement…"}
            <ArrowDown className="size-4" aria-hidden />
          </a>
        </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ network strip

export function NetworkStrip({ data }: { data?: DashboardState }) {
  return (
    <section aria-label="Network status" className="border-y border-border/70 bg-card/50 backdrop-blur">
      <ul className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-12 gap-y-3 px-4 py-6 sm:justify-between sm:px-6">
        {(data?.chains ?? []).map((c) => {
          const syncing = c.progress < 0.999;
          // Live-tail chains can't be "indexing x%": show how far behind head we are instead.
          const behind = c.lag > (c.tailOnly ? 50 : 20);
          return (
            <li key={c.key} className="flex items-center gap-3" title={c.error}>
              <span
                aria-hidden
                className={cn(
                  "size-2 rounded-full",
                  c.error ? "bg-destructive" : syncing || behind ? "bg-muted-foreground" : "bg-primary motion-safe:animate-pulse",
                )}
              />
              <span className="text-xl font-medium tracking-[-0.03em] text-foreground/80">{c.name}</span>
              <span className="font-mono text-sm text-muted-foreground tabular-nums">
                {syncing
                  ? `indexing ${Math.floor(c.progress * 100)}%`
                  : behind
                    ? `${c.lag.toLocaleString("en-US")} blocks behind`
                    : `#${c.head.toLocaleString("en-US")}`}
              </span>
              {c.error && <span className="sr-only">RPC error: {c.error}</span>}
            </li>
          );
        })}
        {!data && <li className="text-sm text-muted-foreground">Connecting to Sepolia, Base Sepolia and Reactive Lasna…</li>}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------ how it works

const STEPS = [
  { n: "01.", title: "Open", chain: "Sepolia", body: "The user locks tokens in IntentEscrow and states the minimum they'll accept on the destination chain.", Icon: Lock },
  { n: "02.", title: "Fill", chain: "Base Sepolia", body: "Any solver delivers the output to the recipient through FillSettler. One fill per intent, before the deadline.", Icon: Zap },
  { n: "03.", title: "React", chain: "Reactive Lasna", body: "RecoilReactive sees the Filled event and requests a settle() callback. No relayer, no oracle, no bot.", Icon: Radar },
  { n: "04.", title: "Repay", chain: "Sepolia", body: "The escrow verifies the callback came from the Reactive proxy and our contract, then repays the solver.", Icon: FileCheck2 },
];

export function HowItWorks() {
  return (
    <section id="how" aria-labelledby="how-title" className="relative isolate scroll-mt-20 py-24">
      <div className="bg-haze absolute inset-x-0 bottom-0 -z-10 h-2/3 opacity-70" aria-hidden />
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading
          id="how-title"
          tag="How it works"
          lead="Four steps."
          accent="Zero relayers."
          sub="Settlement is an on-chain reaction, not an off-chain promise."
        />
        <ol className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(({ n, title, chain, body, Icon }) => (
            <li key={n} className="glass flex min-h-72 flex-col rounded-3xl p-6">
              <p className="text-numeral text-muted-foreground">{n}</p>
              <div className="mt-auto space-y-2 pt-10">
                <span className="flex size-10 items-center justify-center rounded-xl border border-border bg-card">
                  <Icon className="size-5" aria-hidden />
                </span>
                <h3 className="text-xl font-medium tracking-[-0.03em]">
                  {title} <span className="text-sm font-normal text-muted-foreground">· {chain}</span>
                </h3>
                <p className="text-sm leading-6 text-muted-foreground">{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ live stats

function Stat({ label, value, highlight }: { label: string; value: string | number; highlight?: boolean }) {
  return (
    <div className="glass rounded-2xl px-5 py-4">
      <p className="font-mono text-xs text-muted-foreground uppercase">{label}</p>
      <p className={cn("text-display mt-2 text-[2.25rem] tabular-nums", highlight && "text-brand-bright")}>{value}</p>
    </div>
  );
}

export function LiveStats({ data }: { data: DashboardState }) {
  const s = data.stats;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
      <div className="col-span-2 md:col-span-1">
        <Stat
          label="Median settle"
          value={s.medianSettleSec !== undefined ? formatDuration(s.medianSettleSec) : "—"}
          highlight
        />
      </div>
      <Stat label="Intents" value={s.total} />
      <Stat label="Settled" value={s.settled} />
      <Stat label="In flight" value={s.inFlight} />
      <Stat label="Failed" value={s.failed} />
    </div>
  );
}

// ------------------------------------------------------------------ health

function HealthRow({ label, value, alert }: { label: string; value: string; alert?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className={cn("font-mono text-sm whitespace-nowrap tabular-nums", alert && "font-semibold text-destructive")}>{value}</dd>
    </div>
  );
}

function ContractLink({ name, chain, address, url }: { name: string; chain: string; address: string; url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className={cn(
        "glass flex min-h-14 items-center justify-between gap-3 rounded-2xl px-4 py-3 transition-transform hover:-translate-y-px",
        focusRing,
      )}
    >
      <span>
        <span className="block font-medium tracking-tight">{name}</span>
        <span className="block text-xs text-muted-foreground">{chain}</span>
      </span>
      <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
        {shortHash(address, 4, 4)}
        <ExternalLink className="size-3.5" aria-hidden />
      </span>
    </a>
  );
}

export function HealthSection({ data }: { data: DashboardState }) {
  const h = data.health;
  const reactiveDebt = h ? BigInt(h.reactiveDebt) > 0n : false;
  const escrowDebt = h ? BigInt(h.escrowDebt) > 0n : false;

  return (
    <section id="health" aria-labelledby="health-title" className="scroll-mt-20 border-t border-border/70 bg-secondary/40 py-24">
      <div className="mx-auto grid max-w-6xl gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:items-center">
        <div className="space-y-8">
          <SectionHeading
            id="health-title"
            tag="Health"
            lead="Funded, subscribed,"
            accent="watching."
            sub="Both sides pay their own way: the reactive contract in lREACT for each reaction, the escrow in Sepolia ETH for each callback. Debt pauses delivery, so it's tracked here."
            align="left"
          />
          <div className="grid gap-3">
            <ContractLink name="IntentEscrow" chain="Sepolia" {...data.contracts.escrow} />
            <ContractLink name="FillSettler" chain="Base Sepolia" {...data.contracts.settler} />
            <ContractLink name="RecoilReactive" chain="Reactive Lasna" {...data.contracts.reactive} />
          </div>
        </div>

        <div className="glass overflow-hidden rounded-3xl">
          <div className="bg-grid relative flex h-44 items-end justify-center overflow-hidden border-b border-border/70 bg-accent/40" aria-hidden>
            <svg viewBox="0 0 400 160" className="h-full w-full" fill="none">
              {Array.from({ length: 9 }).map((_, i) => (
                <ellipse
                  key={i}
                  cx="200"
                  cy="170"
                  rx={60 + i * 18}
                  ry={30 + i * 14}
                  stroke="oklch(0.55 0.21 257)"
                  strokeOpacity={0.12 + i * 0.05}
                  strokeDasharray="2 5"
                />
              ))}
              <circle cx="200" cy="170" r="10" fill="oklch(0.55 0.21 257)" />
            </svg>
          </div>
          <div className="p-6">
            <Tag className={cn(reactiveDebt || escrowDebt ? "border-destructive text-destructive" : "")}>
              {h ? (reactiveDebt || escrowDebt ? "Paused · in debt" : "Active") : "Checking"}
            </Tag>
            {h ? (
              <dl className="mt-3 divide-y divide-border/70">
                <HealthRow label="Reactive balance" value={`${formatNative(h.reactiveBalance)} lREACT`} />
                <HealthRow label="Reactive debt" value={reactiveDebt ? `${formatNative(h.reactiveDebt, 6)} lREACT` : "none"} alert={reactiveDebt} />
                <HealthRow label="Escrow fee budget" value={`${formatNative(h.escrowBalance, 6)} ETH`} />
                <HealthRow label="Escrow debt" value={escrowDebt ? `${formatNative(h.escrowDebt, 6)} ETH` : "none"} alert={escrowDebt} />
                <HealthRow label="Callback gas limit" value={Number(h.callbackGasLimit).toLocaleString("en-US")} />
              </dl>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">Reading balances from Lasna and Sepolia…</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ footer

export function Footer({ data }: { data?: DashboardState }) {
  const col = "space-y-3 text-sm";
  const head = "font-mono text-xs text-muted-foreground uppercase";
  const link = cn("rounded-sm hover:text-primary hover:underline underline-offset-4", focusRing);
  return (
    <footer className="mx-auto w-full max-w-6xl px-4 pb-10 sm:px-6">
      <div className="glass grid gap-10 rounded-3xl p-8 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-2">
          <Wordmark className="text-3xl font-medium tracking-tight" />
          <p className="text-sm text-muted-foreground">Cross-chain intents, settled on reflex.</p>
        </div>
        <div className={col}>
          <p className={head}>Sections</p>
          <ul className="space-y-2">
            <li><a className={link} href="#how">How it works</a></li>
            <li><a className={link} href="#intents">Live intents</a></li>
            <li><a className={link} href="#health">Health</a></li>
          </ul>
        </div>
        <div className={col}>
          <p className={head}>Contracts</p>
          {data ? (
            <ul className="space-y-2">
              <li><a className={link} href={data.contracts.escrow.url} target="_blank" rel="noreferrer">IntentEscrow</a></li>
              <li><a className={link} href={data.contracts.settler.url} target="_blank" rel="noreferrer">FillSettler</a></li>
              <li><a className={link} href={data.contracts.reactive.url} target="_blank" rel="noreferrer">RecoilReactive</a></li>
            </ul>
          ) : (
            <p className="text-muted-foreground">Loading…</p>
          )}
        </div>
        <div className={col}>
          <p className={head}>Built on</p>
          <ul className="space-y-2">
            <li><a className={link} href="https://dev.reactive.network" target="_blank" rel="noreferrer">Reactive Network</a></li>
            <li><a className={link} href="https://sepolia.etherscan.io" target="_blank" rel="noreferrer">Ethereum Sepolia</a></li>
            <li><a className={link} href="https://sepolia.basescan.org" target="_blank" rel="noreferrer">Base Sepolia</a></li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
