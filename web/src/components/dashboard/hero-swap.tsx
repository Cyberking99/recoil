"use client";

import { ArrowDown, ArrowDownUp, Loader2, Wallet, Zap } from "lucide-react";

import { formatAmount, formatDuration } from "@/lib/format";
import type { DashboardState } from "@/lib/types";
import { cn } from "@/lib/utils";
import { walletError } from "@/lib/wallet";

import { STATUS_META } from "./status";
import { MAX_AMOUNT, PHASE_LABEL, useIntentFlow, type Phase } from "./intent-flow";

const focusRing = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none";
const cta =
  "mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand-accent text-base font-medium text-primary-foreground transition-transform enabled:hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-60";

/**
 * Hero form: the same open-intent flow as the Try it panel (shared state), so this button opens the intent
 * directly. Progress shows here and in the Try it tracker.
 */
export function HeroSwap({ data }: { data?: DashboardState }) {
  const f = useIntentFlow();
  const { route, amountIn, minOutput, busy, phase, balances } = f;
  const lowGas = balances !== undefined && balances.native === 0n;
  const latest = data?.intents.find((i) => i.status === "settled");

  const scrollToTry = () => {
    document.getElementById("try")?.scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(null, "", "#try");
  };

  let button;
  if (!data || !route) {
    button = (
      <button type="button" disabled className={cn(cta, focusRing)}>
        Loading routes…
      </button>
    );
  } else if (!f.available) {
    button = (
      <button type="button" onClick={scrollToTry} className={cn(cta, focusRing)}>
        Install a browser wallet to open one <ArrowDown className="size-4" aria-hidden />
      </button>
    );
  } else if (!f.account) {
    button = (
      <button type="button" onClick={() => f.connect().catch((err) => f.setError(walletError(err)))} className={cn(cta, focusRing)}>
        <Wallet className="size-4" aria-hidden /> Connect wallet
      </button>
    );
  } else {
    button = (
      <button
        type="button"
        onClick={f.submit}
        disabled={busy || amountIn === undefined || !f.tokensKnown || lowGas}
        className={cn(cta, focusRing)}
      >
        {busy && <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />}
        {busy
          ? PHASE_LABEL[phase as Exclude<Phase, "idle">]
          : amountIn === undefined
            ? `Enter an amount up to ${MAX_AMOUNT}`
            : lowGas
              ? `No ${route.origin.short} ETH for gas`
              : `Open intent · ${route.origin.short} → ${route.dest.short}`}
      </button>
    );
  }

  return (
    <div className="mt-12 w-full max-w-md text-left">
      <div className="glass rounded-3xl p-3">
        <label className="block rounded-2xl border border-border/70 bg-card/70 p-4 focus-within:ring-2 focus-within:ring-ring">
          <span className="flex items-baseline justify-between gap-3 text-base text-muted-foreground">
            <span>You lock · {route?.origin.name ?? "origin chain"}</span>
            {balances && route && f.tokensKnown && (
              <span className="shrink-0 font-mono text-xs whitespace-nowrap tabular-nums">
                {formatAmount(balances.token.toString(), route.input.decimals)} {route.input.symbol}
              </span>
            )}
          </span>
          <span className="mt-1 flex items-baseline justify-between gap-3">
            <input
              inputMode="decimal"
              autoComplete="off"
              value={f.amount}
              disabled={busy}
              onChange={(e) => f.setAmount(e.target.value.replace(",", "."))}
              aria-label="Amount to lock"
              aria-invalid={amountIn === undefined}
              className="w-full min-w-0 bg-transparent text-[2rem] tracking-[-0.03em] tabular-nums outline-none disabled:opacity-60"
            />
            <span className="inline-flex h-8 shrink-0 items-center rounded-full border border-border bg-card px-3 text-sm font-medium">
              {route?.input.symbol ?? "tWETH"}
            </span>
          </span>
        </label>

        <div className="relative z-10 -my-3 flex justify-center">
          <button
            type="button"
            onClick={f.flip}
            disabled={busy || f.routes.length < 2}
            aria-label="Flip direction"
            className={cn(
              "flex size-9 items-center justify-center rounded-xl border border-border bg-card shadow-sm transition-transform duration-300 hover:rotate-180 disabled:opacity-50",
              focusRing,
            )}
          >
            <ArrowDownUp className="size-4" aria-hidden />
          </button>
        </div>

        <div className="rounded-2xl border border-border/70 bg-card/70 p-4">
          <p className="text-base text-muted-foreground">You receive at least · {route?.dest.name ?? "destination chain"}</p>
          <p className="mt-1 flex items-baseline justify-between gap-3">
            <span className="text-[2rem] tracking-[-0.03em] tabular-nums" aria-live="polite">
              {minOutput !== undefined && route ? formatAmount(minOutput.toString(), route.output.decimals, 2) : "—"}
            </span>
            <span className="inline-flex h-8 shrink-0 items-center rounded-full border border-border bg-card px-3 text-sm font-medium">
              {route?.output.symbol ?? "tUSDC"}
            </span>
          </p>
        </div>

        {button}

        <div aria-live="polite" className="px-1 text-sm">
          {f.error && <p className="mt-3 text-destructive">{f.error}</p>}
          {f.tracked && (
            <button
              type="button"
              onClick={scrollToTry}
              className={cn("mt-3 flex w-full items-center justify-center gap-2 text-muted-foreground hover:text-foreground", focusRing)}
            >
              {f.trackedIntent ? `Your intent: ${STATUS_META[f.trackedIntent.status].label}` : "Intent sent, waiting to be indexed…"} ·
              track it live
              <ArrowDown className="size-4" aria-hidden />
            </button>
          )}
        </div>
      </div>

      {latest?.opened && latest.filled && (
        <a
          href="#intents"
          className={cn(
            "mx-auto mt-4 flex w-fit items-center gap-2 rounded-full px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground",
            focusRing,
          )}
        >
          <Zap className="size-3.5 text-brand-bright" aria-hidden />
          Last settled: {formatAmount(latest.opened.inputAmount, latest.opened.input.decimals)} {latest.opened.input.symbol} →{" "}
          {formatAmount(latest.filled.amountOut, latest.opened.output.decimals, 2)} {latest.opened.output.symbol}
          {latest.latency.fillToRepay !== undefined && <> · repaid in {formatDuration(latest.latency.fillToRepay)}</>}
        </a>
      )}
    </div>
  );
}
