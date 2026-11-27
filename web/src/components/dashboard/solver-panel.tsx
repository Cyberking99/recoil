"use client";

import { ExternalLink } from "lucide-react";

import { SectionHeading, Tag } from "@/components/site/primitives";
import { formatAmount, formatDuration, shortHash, timeAgo } from "@/lib/format";
import type { DashboardState, SolverActivity } from "@/lib/types";
import { cn } from "@/lib/utils";

const KIND: Record<SolverActivity["kind"], { label: string; className: string }> = {
  fill: { label: "Fill", className: "bg-primary text-primary-foreground border-transparent" },
  refund: { label: "Refund", className: "bg-accent text-foreground border-primary/30" },
  liquidity: { label: "Liquidity", className: "bg-card text-muted-foreground border-border" },
  skip: { label: "Skip", className: "bg-card text-muted-foreground border-border" },
  error: { label: "Error", className: "bg-destructive text-destructive-foreground border-transparent" },
};

function Tile({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="glass rounded-2xl px-5 py-4">
      <p className="font-mono text-xs text-muted-foreground uppercase">{label}</p>
      <p className="text-display mt-2 text-[1.75rem] tabular-nums">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

/** The hosted solver + refund keeper: what it charges, what it has done, and why it skipped anything. */
export function SolverSection({ data, now }: { data: DashboardState; now?: number }) {
  const s = data.solver;
  if (!s) return null;
  const st = s.stats;
  const activity = s.activity ?? [];
  const volume = st?.volume.map((v) => `${formatAmount(v.amount, v.decimals, 2)} ${v.symbol}`).join(" · ") || "0";

  return (
    <section id="solver" aria-labelledby="solver-title" className="scroll-mt-20 border-t border-border/70 py-24">
      <div className="mx-auto max-w-6xl space-y-10 px-4 sm:px-6">
        <SectionHeading
          id="solver-title"
          tag="Solver"
          lead="Every decision,"
          accent="on the record."
          sub="The hosted solver fills profitable intents in seconds, and as keeper refunds any intent nobody filled once its deadline and grace period pass. Every fill, skip and refund is logged here and in GET /api/solver."
        />

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Fills" value={st?.fills ?? 0} sub={st ? `${st.repaid} repaid by Reactive` : undefined} />
          <Tile label="Median open → fill" value={st?.openToFill.p50 !== undefined ? formatDuration(st.openToFill.p50) : "—"} sub={st?.openToFill.n ? `${st.openToFill.n} samples` : undefined} />
          <Tile label="Delivered" value={volume} />
          <Tile label="Quote" value={`${s.price.toLocaleString("en-US")}`} sub={`per 1 input · ${s.minEdgeBps / 100}% edge · ${st?.refunds ?? 0} refunds`} />
        </div>

        <div className="glass overflow-hidden rounded-3xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
            <p className="font-mono text-xs text-muted-foreground uppercase">Recent activity</p>
            <a
              href={`${data.routes[0]?.originExplorer ?? "https://sepolia.uniscan.xyz"}/address/${s.address}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground hover:text-foreground"
            >
              {shortHash(s.address, 4, 4)}
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </div>
          {activity.length === 0 ? (
            <p className="px-6 py-8 text-sm text-muted-foreground">Nothing yet. Open an intent above and the solver&apos;s decisions appear here.</p>
          ) : (
            <ul className="max-h-[26rem] divide-y divide-border/70 overflow-y-auto">
              {activity.map((a, i) => (
                <li key={`${a.at}-${i}`} className="flex items-center gap-3 px-6 py-3 text-sm">
                  <Tag className={cn("w-20 shrink-0 justify-center", KIND[a.kind].className)}>{KIND[a.kind].label}</Tag>
                  <span className="min-w-0 flex-1 truncate">
                    {a.detail}
                    {a.intent && <span className="ml-2 font-mono text-xs text-muted-foreground">{shortHash(a.intent, 4, 4)}</span>}
                  </span>
                  {a.url && (
                    <a href={a.url} target="_blank" rel="noreferrer" aria-label="View transaction" className="shrink-0 text-muted-foreground hover:text-foreground">
                      <ExternalLink className="size-3.5" aria-hidden />
                    </a>
                  )}
                  <span className="hidden w-16 shrink-0 text-right font-mono text-xs text-muted-foreground sm:block">{timeAgo(Math.floor(a.at / 1000), now)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
