import { formatUnits } from "viem";

/** 1234.5 -> "1,234.5"; trims to `maxFraction` decimals. */
export function formatAmount(raw: string, decimals: number, maxFraction = 4): string {
  const n = Number(formatUnits(BigInt(raw), decimals));
  return n.toLocaleString("en-US", { maximumFractionDigits: maxFraction });
}

export function shortHash(h: string, lead = 6, tail = 4): string {
  return h.length <= lead + tail + 2 ? h : `${h.slice(0, lead + 2)}…${h.slice(-tail)}`;
}

export function formatDuration(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m}m ${s}s` : `${m}m`;
}

export function timeAgo(tsSec: number, nowMs = Date.now()): string {
  const d = Math.max(0, Math.floor(nowMs / 1000) - tsSec);
  if (d < 10) return "just now";
  if (d < 60) return `${d}s ago`;
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  return `${Math.floor(d / 86400)}d ago`;
}

export function formatClock(tsSec: number): string {
  return new Date(tsSec * 1000).toLocaleTimeString("en-US", { hour12: false });
}

export function formatNative(wei: string, maxFraction = 4): string {
  return formatAmount(wei, 18, maxFraction);
}
