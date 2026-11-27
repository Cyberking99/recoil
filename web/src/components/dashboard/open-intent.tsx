"use client";

import { ArrowDownUp, ExternalLink, Loader2, Wallet } from "lucide-react";
import { formatUnits } from "viem";

import { SectionHeading } from "@/components/site/primitives";
import { formatAmount, shortHash } from "@/lib/format";
import type { DashboardState, RouteView } from "@/lib/types";
import { cn } from "@/lib/utils";
import { FAUCETS, walletError } from "@/lib/wallet";

import { IntentCard } from "./intent-card";
import { MAX_AMOUNT, PHASE_LABEL, useIntentFlow, type Phase } from "./intent-flow";

const focusRing = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none";

export function OpenIntentSection({ data, now }: { data: DashboardState; now?: number }) {
  const {
    available,
    account,
    connect,
    routes,
    routeIdx,
    setRouteIdx,
    amount,
    setAmount,
    route,
    tokensKnown,
    amountIn,
    minOutput,
    phase,
    busy,
    error,
    setError,
    balances,
    tracked,
    trackedIntent,
    submit,
    flip,
  } = useIntentFlow();

  if (!route) return null;
  const lowGas = balances !== undefined && balances.native === 0n;

  return (
    <section id="try" aria-labelledby="try-title" className="scroll-mt-20 border-t border-border/70 bg-secondary/40 py-24">
      <div className="mx-auto max-w-6xl space-y-12 px-4 sm:px-6">
        <SectionHeading
          id="try-title"
          tag="Try it"
          lead="Open an intent,"
          accent="watch it settle."
          sub="Lock free test tWETH on one chain and receive tUSDC on the other. A hosted solver fills it, and Reactive repays the solver. You only need testnet ETH for gas."
        />

        <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start">
          {/* ---------------------------------------------------------------- form */}
          <div className="glass rounded-3xl p-3">
            <div role="radiogroup" aria-label="Route" className="grid grid-cols-2 gap-1 rounded-2xl border border-border/70 bg-card/60 p-1">
              {routes.map((r, idx) => (
                <button
                  key={`${r.origin.id}-${r.dest.id}`}
                  type="button"
                  role="radio"
                  aria-checked={idx === routeIdx}
                  disabled={busy}
                  onClick={() => setRouteIdx(idx)}
                  className={cn(
                    "h-10 rounded-xl text-sm font-medium transition-colors disabled:cursor-not-allowed",
                    idx === routeIdx ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                    focusRing,
                  )}
                >
                  {r.origin.short} → {r.dest.short}
                </button>
              ))}
            </div>

            <div className="mt-2 rounded-2xl border border-border/70 bg-card/70 p-4">
              <label htmlFor="intent-amount" className="flex items-baseline justify-between gap-3 text-base text-muted-foreground">
                <span className="min-w-0">
                  You lock · <span className="sm:hidden">{route.origin.short}</span>
                  <span className="hidden sm:inline">{route.origin.name}</span>
                </span>
                {balances && tokensKnown && (
                  <span className="shrink-0 font-mono text-xs whitespace-nowrap tabular-nums">
                    {formatAmount(balances.token.toString(), route.input.decimals)} {route.input.symbol}
                  </span>
                )}
              </label>
              <p className="mt-1 flex items-center justify-between gap-3">
                <input
                  id="intent-amount"
                  inputMode="decimal"
                  autoComplete="off"
                  value={amount}
                  disabled={busy}
                  onChange={(e) => setAmount(e.target.value.replace(",", "."))}
                  aria-invalid={amountIn === undefined}
                  aria-describedby="intent-amount-hint"
                  className="w-full min-w-0 bg-transparent text-[2rem] tracking-[-0.03em] tabular-nums outline-none placeholder:text-muted-foreground/50 disabled:opacity-60"
                  placeholder="0.0"
                />
                <span className="inline-flex h-8 shrink-0 items-center rounded-full border border-border bg-card px-3 text-sm font-medium">
                  {tokensKnown ? route.input.symbol : "tWETH"}
                </span>
              </p>
              <p
                id="intent-amount-hint"
                className={cn("mt-1 text-xs", amountIn === undefined ? "text-destructive" : "text-muted-foreground")}
              >
                {amountIn === undefined ? `Enter an amount between 0 and ${MAX_AMOUNT}.` : "Free test token, minted for you if needed."}
              </p>
            </div>

            <div className="relative z-10 -my-3 flex justify-center">
              <button
                type="button"
                onClick={flip}
                disabled={busy || routes.length < 2}
                aria-label="Flip direction"
                className={cn(
                  "flex size-9 items-center justify-center rounded-xl border border-border bg-card shadow-sm transition-transform hover:rotate-180 disabled:opacity-50",
                  focusRing,
                )}
              >
                <ArrowDownUp className="size-4" aria-hidden />
              </button>
            </div>

            <div className="rounded-2xl border border-border/70 bg-card/70 p-4">
              <p className="text-base text-muted-foreground">
                You receive at least · <span className="sm:hidden">{route.dest.short}</span>
                <span className="hidden sm:inline">{route.dest.name}</span>
              </p>
              <p className="mt-1 flex items-baseline justify-between gap-3">
                <span className="text-[2rem] tracking-[-0.03em] tabular-nums">
                  {minOutput !== undefined
                    ? Number(formatUnits(minOutput, route.output.decimals)).toLocaleString("en-US", { maximumFractionDigits: 2 })
                    : "—"}
                </span>
                <span className="inline-flex h-8 items-center rounded-full border border-border bg-card px-3 text-sm font-medium">
                  {tokensKnown ? route.output.symbol : "tUSDC"}
                </span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                At {data.solver?.price ?? 2600} {route.output.symbol}/{route.input.symbol}, to your address on {route.dest.short}.
              </p>
            </div>

            {!available ? (
              <p className="mt-3 flex h-12 items-center justify-center rounded-2xl border border-border bg-card px-4 text-center text-sm text-muted-foreground">
                Install a browser wallet (MetaMask, Rabby…) to open an intent.
              </p>
            ) : !account ? (
              <button
                type="button"
                onClick={() => connect().catch((err) => setError(walletError(err)))}
                className={cn(
                  "mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand-accent text-base font-medium text-primary-foreground transition-transform hover:-translate-y-px",
                  focusRing,
                )}
              >
                <Wallet className="size-4" aria-hidden />
                Connect wallet
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={busy || amountIn === undefined || !tokensKnown || lowGas}
                className={cn(
                  "mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand-accent text-base font-medium text-primary-foreground transition-transform enabled:hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-60",
                  focusRing,
                )}
              >
                {busy && <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />}
                {busy
                  ? PHASE_LABEL[phase as Exclude<Phase, "idle">]
                  : lowGas
                    ? `No ${route.origin.short} ETH for gas`
                    : `Open intent · ${route.origin.short} → ${route.dest.short}`}
              </button>
            )}

            <div aria-live="polite" className="px-1">
              {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
            </div>

            <div className="mt-3 space-y-1 px-1 pb-1 text-xs text-muted-foreground">
              {account && (
                <p>
                  Connected <span className="font-mono">{shortHash(account, 4, 4)}</span>
                  {balances && ` · ${formatAmount(balances.native.toString(), 18)} ${route.origin.short} ETH`}
                </p>
              )}
              <p>
                Need gas?{" "}
                {routes
                  .map((r) => r.origin)
                  .map((c, i) => (
                    <span key={c.id}>
                      {i > 0 && " · "}
                      <a
                        href={FAUCETS[c.id]}
                        target="_blank"
                        rel="noreferrer"
                        className={cn("rounded-sm underline underline-offset-4 hover:text-foreground", focusRing)}
                      >
                        {c.short} faucet
                      </a>
                    </span>
                  ))}
              </p>
            </div>
          </div>

          {/* ---------------------------------------------------------------- tracker */}
          <div className="space-y-3" aria-live="polite">
            {trackedIntent ? (
              <>
                <p className="px-1 font-mono text-xs text-muted-foreground uppercase">Your intent · live</p>
                <IntentCard intent={trackedIntent} now={now} />
              </>
            ) : tracked ? (
              <div className="glass rounded-3xl p-6">
                <p className="flex items-center gap-2 font-medium">
                  <Loader2 className="size-4 text-primary motion-safe:animate-spin" aria-hidden />
                  Intent sent. Waiting for it to land and be indexed…
                </p>
                <a
                  href={tracked.txUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={cn(
                    "mt-2 inline-flex items-center gap-1 rounded-sm font-mono text-xs text-muted-foreground hover:text-foreground",
                    focusRing,
                  )}
                >
                  {shortHash(tracked.tx)} <ExternalLink className="size-3" aria-hidden />
                </a>
              </div>
            ) : (
              <WhatHappens route={route} solver={data.solver?.address} />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function WhatHappens({ route, solver }: { route: RouteView; solver?: string }) {
  const steps = [
    {
      title: "You open",
      body: `Your tWETH is locked in IntentEscrow on ${route.origin.name}.`,
    },
    {
      title: "Solver fills",
      body: `The hosted solver sends you tUSDC on ${route.dest.name}, usually within a few seconds.`,
    },
    {
      title: "Reactive reacts",
      body: "RecoilReactive on Lasna sees the Filled event and requests a callback. No relayer, no oracle.",
    },
    {
      title: "Solver repaid",
      body: `IntentEscrow on ${route.origin.name} releases your tWETH to the solver.`,
    },
    {
      title: "Or refunded",
      body: "If nobody fills before the deadline, the keeper returns your tWETH automatically 10 minutes later.",
    },
  ];
  return (
    <div className="glass rounded-3xl p-6">
      <p className="font-mono text-xs text-muted-foreground uppercase">What happens next</p>
      <ol className="mt-4 space-y-4">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-4">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-card font-mono text-xs">
              {i + 1}
            </span>
            <div>
              <p className="font-medium">{s.title}</p>
              <p className="text-sm text-muted-foreground">{s.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-5 border-t border-border/70 pt-4 text-xs text-muted-foreground">
        {solver ? (
          <>
            Hosted solver online · <span className="font-mono">{shortHash(solver, 4, 4)}</span>. Your intent shows up here and in the live
            list below as each step lands.
          </>
        ) : (
          "The hosted solver is offline right now; intents still open and will be filled when a solver comes back before the deadline."
        )}
      </p>
    </div>
  );
}
