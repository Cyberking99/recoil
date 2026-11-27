"use client";

import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import type { IntentStatus, IntentView } from "@/lib/types";
import { cn } from "@/lib/utils";

import { IntentCard } from "./intent-card";

const FILTERS: { key: string; label: string; statuses?: IntentStatus[] }[] = [
  { key: "all", label: "All" },
  { key: "live", label: "In flight", statuses: ["open", "filled", "reacted"] },
  { key: "settled", label: "Settled", statuses: ["settled"] },
  { key: "refunded", label: "Refunded", statuses: ["refunded", "expired"] },
  { key: "failed", label: "Failed", statuses: ["rejected", "callback_failed"] },
];
const PAGE_SIZE = 10;
const focusRing = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/** Reads ?q=&status=&page= once on mount (static export: no server-side search params). */
function initialParams() {
  if (typeof window === "undefined") return { q: "", status: "all", page: 1 };
  const p = new URLSearchParams(window.location.search);
  const status = FILTERS.some((f) => f.key === p.get("status")) ? p.get("status")! : "all";
  return { q: p.get("q") ?? "", status, page: Math.max(1, Number(p.get("page")) || 1) };
}

/** Page numbers with gaps: 1 … 4 5 6 … 12 */
function pageList(page: number, pages: number): (number | "gap")[] {
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  const sorted = [...keep].sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push("gap");
    out.push(n);
  });
  return out;
}

/** Every intent, with lookup (intent hash, any tx hash, user or solver address), status filters and pages. */
export function IntentList({ intents, now }: { intents: IntentView[]; now?: number }) {
  const [{ q: query, status: filter, page }, setState] = useState(initialParams);
  const set = (patch: Partial<{ q: string; status: string; page: number }>) => setState((s) => ({ ...s, ...patch }));

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const statuses = FILTERS.find((f) => f.key === filter)?.statuses;
    return intents.filter((i) => {
      if (statuses && !statuses.includes(i.status)) return false;
      if (!q) return true;
      const fields = [
        i.hash,
        i.opened?.user,
        i.filled?.solver,
        i.opened?.tx,
        i.filled?.tx,
        i.reacted?.tx,
        i.callbackFailed?.tx,
        i.settled?.tx,
      ];
      return fields.some((f) => f?.toLowerCase().includes(q));
    });
  }, [intents, query, filter]);

  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const slice = visible.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  // Keep the URL shareable: /intents?status=settled&page=2
  useEffect(() => {
    const p = new URLSearchParams();
    if (query.trim()) p.set("q", query.trim());
    if (filter !== "all") p.set("status", filter);
    if (current > 1) p.set("page", String(current));
    const qs = p.toString();
    history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  }, [query, filter, current]);

  const goto = (n: number) => {
    set({ page: n });
    document.getElementById("all-intents")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div id="all-intents" className="scroll-mt-24 space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="glass flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full px-4 focus-within:ring-2 focus-within:ring-ring">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="sr-only">Search intents</span>
          <input
            value={query}
            onChange={(e) => set({ q: e.target.value, page: 1 })}
            placeholder="Intent hash, tx hash or address"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent font-mono text-sm outline-none placeholder:font-sans placeholder:text-muted-foreground"
          />
        </label>
        <div role="radiogroup" aria-label="Filter by status" className="flex gap-1 overflow-x-auto">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              role="radio"
              aria-checked={filter === f.key}
              onClick={() => set({ status: f.key, page: 1 })}
              className={cn(
                "h-9 shrink-0 rounded-full border px-3 text-sm transition-colors",
                filter === f.key
                  ? "border-transparent bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
                focusRing,
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <p className="px-1 text-sm text-muted-foreground" aria-live="polite">
        {visible.length === 0
          ? "No intents match."
          : `Showing ${(current - 1) * PAGE_SIZE + 1}–${(current - 1) * PAGE_SIZE + slice.length} of ${visible.length}`}
      </p>

      {slice.map((i) => (
        <IntentCard key={i.hash} intent={i} now={now} />
      ))}

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-center gap-1 pt-4">
          <button
            onClick={() => goto(current - 1)}
            disabled={current === 1}
            aria-label="Previous page"
            className={cn("glass flex size-10 items-center justify-center rounded-full disabled:opacity-40", focusRing)}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          {pageList(current, pages).map((n, i) =>
            n === "gap" ? (
              <span key={`gap-${i}`} className="px-1 text-muted-foreground">
                …
              </span>
            ) : (
              <button
                key={n}
                onClick={() => goto(n)}
                aria-current={n === current ? "page" : undefined}
                className={cn(
                  "flex size-10 items-center justify-center rounded-full text-sm tabular-nums",
                  n === current ? "bg-primary text-primary-foreground" : "glass text-muted-foreground hover:text-foreground",
                  focusRing,
                )}
              >
                {n}
              </button>
            ),
          )}
          <button
            onClick={() => goto(current + 1)}
            disabled={current === pages}
            aria-label="Next page"
            className={cn("glass flex size-10 items-center justify-center rounded-full disabled:opacity-40", focusRing)}
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </nav>
      )}
    </div>
  );
}
