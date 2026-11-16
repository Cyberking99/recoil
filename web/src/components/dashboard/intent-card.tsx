import { ArrowRight, ExternalLink } from "lucide-react";

import { formatAmount, formatClock, formatDuration, shortHash, timeAgo } from "@/lib/format";
import type { IntentView, Step } from "@/lib/types";
import { cn } from "@/lib/utils";

import { STATUS_META, TONE_CLASS } from "./status";

type StepState = "done" | "current" | "pending" | "failed";

interface TimelineStep {
  label: string;
  chain: string;
  step?: Step;
  state: StepState;
  note?: string;
}

function buildSteps(i: IntentView): TimelineStep[] {
  const live = ["open", "filled", "reacted"].includes(i.status);
  const origin = i.origin.name;
  const dest = i.dest?.name ?? "Destination";
  const raw: Omit<TimelineStep, "state">[] = [
    { label: "Opened", chain: origin, step: i.opened },
    { label: "Filled", chain: dest, step: i.filled },
    { label: "Reacted", chain: "Reactive Lasna", step: i.reacted },
  ];

  let final: Omit<TimelineStep, "state"> & { failed?: boolean };
  if (i.settled?.kind === "settled") final = { label: "Repaid", chain: origin, step: i.settled };
  else if (i.settled?.kind === "rejected")
    final = { label: "Rejected", chain: origin, step: i.settled, note: i.settled.reason, failed: true };
  else if (i.settled?.kind === "refunded") final = { label: "Refunded", chain: origin, step: i.settled };
  else if (i.callbackFailed)
    final = { label: "Callback failed", chain: origin, step: i.callbackFailed, note: "settle() reverted", failed: true };
  else final = { label: "Repaid", chain: origin };

  const all = [...raw, final];
  const firstMissing = all.findIndex((s) => !s.step);
  return all.map((s, idx) => ({
    ...s,
    state: "failed" in s && s.failed ? "failed" : s.step ? "done" : live && idx === firstMissing ? "current" : "pending",
  }));
}

function StepDot({ state }: { state: StepState }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative flex size-3 shrink-0 rounded-full border-2",
        state === "done" && "border-primary bg-primary",
        state === "current" && "border-primary bg-background",
        state === "pending" && "border-border bg-background",
        state === "failed" && "border-destructive bg-destructive",
      )}
    >
      {state === "current" && (
        <span className="absolute inset-0 rounded-full bg-primary/60 motion-safe:animate-ping" />
      )}
    </span>
  );
}

export function IntentCard({ intent, now }: { intent: IntentView; now?: number }) {
  const o = intent.opened!;
  const meta = STATUS_META[intent.status];
  const steps = buildSteps(intent);
  const amountOut = intent.filled?.amountOut ?? o.minOutput;

  return (
    <article className="glass rounded-3xl p-5 text-card-foreground sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="flex flex-wrap items-center gap-x-2 text-2xl font-medium tracking-[-0.04em]">
            <span className="tabular-nums">
              {formatAmount(o.inputAmount, o.input.decimals)} {o.input.symbol}
            </span>
            <ArrowRight className="size-4 text-muted-foreground" aria-label="to" />
            <span className="tabular-nums">
              {formatAmount(amountOut, o.output.decimals, 2)} {o.output.symbol}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">
            <span className="font-medium text-foreground/80">
              {intent.origin.short} → {intent.dest?.short ?? "?"}
            </span>
            <span aria-hidden> · </span>
            <a
              href={o.url}
              target="_blank"
              rel="noreferrer"
              className="rounded-sm font-mono underline-offset-4 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {shortHash(intent.hash)}
            </a>
            <span aria-hidden> · </span>
            {now !== undefined ? `opened ${timeAgo(o.ts, now)}` : `opened at ${formatClock(o.ts)}`}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {intent.latency.fillToRepay !== undefined && (
            <p className="text-right">
              <span className="text-display block text-[2.25rem] tabular-nums text-brand-bright">
                {formatDuration(intent.latency.fillToRepay)}
              </span>
              <span className="block text-xs text-muted-foreground">fill → repaid</span>
            </p>
          )}
          <span
            className={cn(
              "inline-flex h-7 items-center rounded-full border px-3 text-xs font-medium whitespace-nowrap",
              TONE_CLASS[meta.tone],
            )}
          >
            {meta.label}
          </span>
        </div>
      </header>

      <ol className="mt-6 grid gap-3 rounded-2xl border border-border/70 bg-card/60 p-4 sm:grid-cols-4 sm:gap-2" aria-label="Settlement timeline">
        {steps.map((s, idx) => (
          <li key={s.label} className="relative flex gap-3 sm:flex-col sm:gap-2">
            {/* connector line (desktop) */}
            {idx < steps.length - 1 && (
              <span
                aria-hidden
                className={cn(
                  "absolute top-[5px] left-5 hidden h-0.5 w-[calc(100%-1.25rem)] sm:block",
                  steps[idx + 1].state === "done" || steps[idx + 1].state === "failed" ? "bg-primary/70" : "bg-border",
                )}
              />
            )}
            <StepDot state={s.state} />
            <div className="min-w-0 text-sm">
              <p className={cn("font-medium", s.state === "pending" && "text-muted-foreground")}>{s.label}</p>
              <p className="text-xs text-muted-foreground">{s.chain}</p>
              {s.step ? (
                <a
                  href={s.step.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex min-h-6 items-center gap-1 rounded-sm font-mono text-xs text-muted-foreground tabular-nums underline-offset-4 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  aria-label={`${s.label} transaction on ${s.chain}`}
                >
                  {idx === 0 ? formatClock(s.step.ts) : `+${formatDuration(Math.max(0, s.step.ts - o.ts))}`}
                  <ExternalLink className="size-3" aria-hidden />
                </a>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">{s.state === "current" ? "in progress" : "—"}</p>
              )}
              {s.note && <p className="text-xs font-medium text-destructive">{s.note}</p>}
            </div>
          </li>
        ))}
      </ol>
    </article>
  );
}
