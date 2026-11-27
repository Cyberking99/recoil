"use client";

import { useEffect, useState } from "react";

/**
 * Re-renders periodically so relative times ("2m ago") stay fresh.
 * Starts undefined: reading the clock during render would be frozen into the prerender (Cache Components).
 */
export function useNow(intervalMs: number): number | undefined {
  const [now, setNow] = useState<number>();
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, intervalMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [intervalMs]);
  return now;
}
