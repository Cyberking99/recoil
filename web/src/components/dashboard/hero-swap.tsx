"use client";

import { ArrowDown, ArrowDownUp, Zap } from "lucide-react";
import { useState } from "react";

import { formatAmount, formatDuration } from "@/lib/format";
import type { DashboardState } from "@/lib/types";
import { cn } from "@/lib/utils";

import { parseAmount, PREFILL_EVENT, quote, reverseRoute, type Prefill } from "./open-intent";

const focusRing = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none";

/**
 * Hero quote form: pick a direction and amount, see the live solver quote, then continue in the Try it panel
 * (prefilled) where the wallet steps happen. Below it, the latest real settlement.
 */
export function HeroSwap({ data }: { data?: DashboardState }) {
  const routes = data?.routes ?? [];
  const [routeIdx, setRouteIdx] = useState(0);
  const [amount, setAmount] = useState("0.01");

  const route = routes[Math.min(routeIdx, routes.length - 1)];
  const ready = Boolean(route && route.input.symbol !== "?" && route.output.symbol !== "?");
  const amountIn = route ? parseAmount(amount, route.input.decimals) : undefined;
  const out = route && amountIn !== undefined ? quote(amountIn, route, data?.solver?.price ?? 2600, data?.solver?.minEdgeBps ?? 50) : undefined;

  const latest = data?.intents.find((i) => i.status === "settled");

  function go() {
    window.dispatchEvent(new CustomEvent<Prefill>(PREFILL_EVENT, { detail: { routeIdx, amount } }));
    document.getElementById("try")?.scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(null, "", "#try");
  }

  return (
    <div className="mt-12 w-full max-w-md text-left">
      <div className="glass rounded-3xl p-3">
        <label className="block rounded-2xl border border-border/70 bg-card/70 p-4 focus-within:ring-2 focus-within:ring-ring">
          <span className="text-base text-muted-foreground">You lock · {route?.origin.name ?? "origin chain"}</span>
          <span className="mt-1 flex items-baseline justify-between gap-3">
            <input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(",", "."))}
              aria-label="Amount to lock"
              aria-invalid={amountIn === undefined}
              className="w-full min-w-0 bg-transparent text-[2rem] tracking-[-0.03em] tabular-nums outline-none"
            />
            <span className="inline-flex h-8 shrink-0 items-center rounded-full border border-border bg-card px-3 text-sm font-medium">
              {route?.input.symbol ?? "tWETH"}
            </span>
          </span>
        </label>

        <div className="relative z-10 -my-3 flex justify-center">
          <button
            type="button"
            onClick={() => setRouteIdx((i) => reverseRoute(routes, i))}
            disabled={routes.length < 2}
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
          <p className="text-base text-muted-foreground">You receive · {route?.dest.name ?? "destination chain"}</p>
          <p className="mt-1 flex items-baseline justify-between gap-3">
            <span className="text-[2rem] tracking-[-0.03em] tabular-nums" aria-live="polite">
              {out !== undefined && route ? formatAmount(out.toString(), route.output.decimals, 2) : "—"}
            </span>
            <span className="inline-flex h-8 shrink-0 items-center rounded-full border border-border bg-card px-3 text-sm font-medium">
              {route?.output.symbol ?? "tUSDC"}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={go}
          disabled={!ready || amountIn === undefined}
          className={cn(
            "mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand-accent text-base font-medium text-primary-foreground transition-transform hover:-translate-y-px disabled:pointer-events-none disabled:opacity-60",
            focusRing,
          )}
        >
          {!data ? "Loading routes…" : amountIn === undefined ? "Enter an amount up to 10" : "Open this intent"}
          {data && amountIn !== undefined && <ArrowDown className="size-4" aria-hidden />}
        </button>
      </div>

      {latest?.opened && latest.filled && (
        <a
          href="#intents"
          className={cn("mx-auto mt-4 flex w-fit items-center gap-2 rounded-full px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground", focusRing)}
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
