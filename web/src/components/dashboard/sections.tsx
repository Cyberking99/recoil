import { ArrowDown, ArrowDownUp, ExternalLink, FileCheck2, Lock, Radar, Zap } from "lucide-react";

import { HeroDecor } from "@/components/site/decor";
import { Wordmark } from "@/components/site/nav";
import { SectionHeading, Tag } from "@/components/site/primitives";
import { formatAmount, formatDuration, formatNative, shortHash } from "@/lib/format";
import type { DashboardState, LatencyStat } from "@/lib/types";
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
        <Tag>Live on Unichain Sepolia ⇄ Base Sepolia · Reactive Omni</Tag>
        <h1 id="hero-title" className="text-display mt-6 text-[2.75rem] sm:text-[4rem]">
          Cross-chain intents,
          <br />
          <span className="text-brand-bright">settled on reflex.</span>
        </h1>
        <p className="text-lead mt-6 max-w-xl text-muted-foreground">
          A solver fills on one chain. A Reactive contract repays them on the other within seconds. No relayer. No
          oracle.
        </p>

        {/* Latest settlement card */}
        <div className="glass mt-12 w-full max-w-md rounded-3xl p-3 text-left">
          <div className="rounded-2xl border border-border/70 bg-card/70 p-4">
            <p className="text-base text-muted-foreground">User locks · {latest?.origin.name ?? "origin chain"}</p>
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
            <p className="text-base text-muted-foreground">Recipient gets · {latest?.dest?.name ?? "destination chain"}</p>
            <p className="mt-1 flex items-baseline justify-between gap-3">
              <span className="text-[2rem] tracking-[-0.03em] tabular-nums">
                {latest?.filled && o ? formatAmount(latest.filled.amountOut, o.output.decimals, 2) : "—"}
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
            {latest?.latency.fillToRepay !== undefined
              ? `Solver repaid in ${formatDuration(latest.latency.fillToRepay)}`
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
          const behind = !syncing && c.lag > 30;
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
        {!data && (
          <li className="text-sm text-muted-foreground">Connecting to Unichain Sepolia, Base Sepolia and Reactive Lasna…</li>
        )}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------ how it works

const STEPS = [
  { n: "01.", title: "Open", chain: "Origin chain", body: "The user locks tokens in IntentEscrow on Unichain or Base and states the minimum they'll accept on the other chain.", Icon: Lock },
  { n: "02.", title: "Fill", chain: "Destination chain", body: "Any solver delivers the output to the recipient through FillSettler. One fill per intent, before a timestamp deadline.", Icon: Zap },
  { n: "03.", title: "React", chain: "Reactive Lasna", body: "RecoilReactive sees the Filled event on ~1s blocks and requests a settle() callback. No relayer, no oracle, no bot.", Icon: Radar },
  { n: "04.", title: "Repay", chain: "Origin chain", body: "The escrow verifies the callback came from the Reactive proxy and our contract, then repays the solver.", Icon: FileCheck2 },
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
          sub="Settlement is an on-chain reaction, not an off-chain promise. It runs both ways between Unichain Sepolia and Base Sepolia."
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

// ------------------------------------------------------------------ latency

const fmt = (s?: number) => (s === undefined ? "—" : formatDuration(s));

function HopBar({ label, detail, stat, scale }: { label: string; detail: string; stat: LatencyStat; scale: number }) {
  const pct = (v?: number) => (v === undefined || scale === 0 ? 0 : Math.max(2, (v / scale) * 100));
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-4">
        <p className="font-medium tracking-[-0.02em]">
          {label} <span className="text-sm font-normal text-muted-foreground">· {detail}</span>
        </p>
        <p className="font-mono text-sm whitespace-nowrap tabular-nums">
          <span className="text-foreground">{fmt(stat.p50)}</span>
          <span className="text-muted-foreground"> median · {fmt(stat.p90)} p90</span>
        </p>
      </div>
      <div className="relative h-3 overflow-hidden rounded-full bg-secondary" role="presentation">
        <span className="absolute inset-y-0 left-0 rounded-full bg-primary/25" style={{ width: `${pct(stat.p90)}%` }} />
        <span className="absolute inset-y-0 left-0 rounded-full bg-brand-accent" style={{ width: `${pct(stat.p50)}%` }} />
      </div>
    </div>
  );
}

export function LatencySection({ data }: { data: DashboardState }) {
  const l = data.latency;
  const scale = Math.max(l.openToFill.p90 ?? 0, l.fillToReact.p90 ?? 0, l.reactToRepay.p90 ?? 0, 1);

  return (
    <section id="latency" aria-labelledby="latency-title" className="scroll-mt-20 border-t border-border/70 py-24">
      <div className="mx-auto max-w-6xl space-y-12 px-4 sm:px-6">
        <SectionHeading
          id="latency-title"
          tag="Latency"
          lead="Every second,"
          accent="accounted for."
          sub="Measured across the full loop on every settled intent, from block timestamps on each chain. Chains stamp blocks in whole seconds with their own clocks, so each hop is accurate to about ±1s."
        />

        {l.fillToRepay.n === 0 ? (
          <div className="glass mx-auto max-w-xl rounded-3xl p-8 text-center">
            <p className="font-medium">No settled intents yet</p>
            <p className="mt-1 text-sm text-muted-foreground">Latency appears after the first full loop: fill, reaction, repayment.</p>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
            <div className="glass flex flex-col justify-between rounded-3xl p-8">
              <div>
                <p className="font-mono text-xs text-muted-foreground uppercase">Full Reactive loop · median</p>
                <p className="text-display mt-3 text-[5rem] leading-none tabular-nums">
                  <span className="bg-brand-accent bg-clip-text text-transparent">{fmt(l.fillToRepay.p50)}</span>
                </p>
                <p className="mt-3 text-sm text-muted-foreground">
                  From the fill event on the destination chain to the solver&apos;s repayment on the origin chain.
                </p>
              </div>
              <dl className="mt-8 grid grid-cols-3 gap-4 border-t border-border/70 pt-6">
                <div>
                  <dt className="font-mono text-xs text-muted-foreground uppercase">p90</dt>
                  <dd className="mt-1 text-2xl tabular-nums">{fmt(l.fillToRepay.p90)}</dd>
                </div>
                <div>
                  <dt className="font-mono text-xs text-muted-foreground uppercase">Fastest</dt>
                  <dd className="mt-1 text-2xl tabular-nums">{fmt(l.fillToRepay.min)}</dd>
                </div>
                <div>
                  <dt className="font-mono text-xs text-muted-foreground uppercase">Samples</dt>
                  <dd className="mt-1 text-2xl tabular-nums">{l.fillToRepay.n}</dd>
                </div>
              </dl>
            </div>

            <div className="glass space-y-7 rounded-3xl p-8">
              <p className="font-mono text-xs text-muted-foreground uppercase">Per hop</p>
              <HopBar label="Fill → Reaction" detail="destination chain → Lasna" stat={l.fillToReact} scale={scale} />
              <HopBar label="Reaction → Repaid" detail="Lasna → origin chain callback" stat={l.reactToRepay} scale={scale} />
              <HopBar label="Open → Fill" detail="solver response time" stat={l.openToFill} scale={scale} />
              <p className="border-t border-border/70 pt-5 text-sm leading-6 text-muted-foreground">
                <span className="font-medium text-foreground">Why Omni:</span> the reaction hop runs on Reactive&apos;s
                ~1s blocks with instant finality. On the previous ~7s-block network, a reaction alone could wait up to 7
                seconds for the next block. A solver whose capital comes back in seconds can quote tighter and re-fill
                sooner.
              </p>
            </div>
          </div>
        )}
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
        <Stat label="Median loop" value={fmt(data.latency.fillToRepay.p50)} highlight />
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
  const escrowDebt = h ? h.escrows.some((e) => BigInt(e.debt) > 0n) : false;

  return (
    <section id="health" aria-labelledby="health-title" className="scroll-mt-20 border-t border-border/70 bg-secondary/40 py-24">
      <div className="mx-auto grid max-w-6xl gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:items-start">
        <div className="space-y-8">
          <SectionHeading
            id="health-title"
            tag="Health"
            lead="Funded, subscribed,"
            accent="watching."
            sub="Both sides pay their own way: the reactive contract in lREACT for each reaction, each escrow in native ETH for each callback. Debt pauses delivery, so it's tracked here."
            align="left"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            {data.contracts.map((c) => (
              <ContractLink key={`${c.chain}:${c.address}`} {...c} />
            ))}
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
                {h.escrows.map((e) => {
                  const debt = BigInt(e.debt) > 0n;
                  return (
                    <HealthRow
                      key={e.chain.id}
                      label={`Escrow fee budget · ${e.chain.short}`}
                      value={debt ? `in debt ${formatNative(e.debt, 6)} ETH` : `${formatNative(e.balance, 6)} ETH`}
                      alert={debt}
                    />
                  );
                })}
                <HealthRow label="Callback gas limit" value={Number(h.callbackGasLimit).toLocaleString("en-US")} />
              </dl>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">Reading balances from Lasna, Unichain and Base…</p>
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
            <li><a className={link} href="#latency">Latency</a></li>
            <li><a className={link} href="#intents">Live intents</a></li>
            <li><a className={link} href="#health">Health</a></li>
          </ul>
        </div>
        <div className={col}>
          <p className={head}>Contracts</p>
          {data ? (
            <ul className="space-y-2">
              {data.contracts.map((c) => (
                <li key={`${c.chain}:${c.address}`}>
                  <a className={link} href={c.url} target="_blank" rel="noreferrer">
                    {c.name} <span className="text-muted-foreground">· {c.chain}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Loading…</p>
          )}
        </div>
        <div className={col}>
          <p className={head}>Built on</p>
          <ul className="space-y-2">
            <li><a className={link} href="https://dev.reactive.network" target="_blank" rel="noreferrer">Reactive Network</a></li>
            <li><a className={link} href="https://sepolia.uniscan.xyz" target="_blank" rel="noreferrer">Unichain Sepolia</a></li>
            <li><a className={link} href="https://sepolia.basescan.org" target="_blank" rel="noreferrer">Base Sepolia</a></li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
