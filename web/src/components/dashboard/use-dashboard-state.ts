"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { DashboardState } from "@/lib/types";

const POLL_MS = 2_000;

export function useDashboardState() {
  const [data, setData] = useState<DashboardState>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const inFlight = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    inFlight.current?.abort();
    const ctrl = new AbortController();
    inFlight.current = ctrl;
    try {
      // Same origin in production (the Worker serves both); NEXT_PUBLIC_API_BASE points `next dev` at `wrangler dev`.
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_BASE ?? ""}/api/state`, { cache: "no-store", signal: ctrl.signal });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
      setData(body as DashboardState);
      setError(undefined);
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setError((err as Error).message || "Couldn't reach the indexer");
    } finally {
      if (inFlight.current === ctrl) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Polling is an external subscription: kick off the first load on the next tick, then every POLL_MS.
    const first = setTimeout(() => void load(), 0);
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(id);
      inFlight.current?.abort();
    };
  }, [load]);

  const retry = useCallback(() => {
    setLoading(true);
    void load();
  }, [load]);

  return { data, error, loading, retry };
}
