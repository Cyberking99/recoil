import type { IntentStatus } from "@/lib/types";

export const STATUS_META: Record<IntentStatus, { label: string; tone: "live" | "done" | "quiet" | "danger" }> = {
  open: { label: "Waiting for solver", tone: "live" },
  filled: { label: "Filled · awaiting Reactive", tone: "live" },
  reacted: { label: "Settling", tone: "live" },
  settled: { label: "Settled", tone: "done" },
  refunded: { label: "Refunded", tone: "quiet" },
  expired: { label: "Expired · refundable", tone: "quiet" },
  rejected: { label: "Settlement rejected", tone: "danger" },
  callback_failed: { label: "Callback failed", tone: "danger" },
};

export const TONE_CLASS: Record<(typeof STATUS_META)[IntentStatus]["tone"], string> = {
  live: "border-primary/40 bg-primary/10 text-foreground",
  done: "border-transparent bg-primary text-primary-foreground",
  quiet: "border-border bg-secondary text-secondary-foreground",
  danger: "border-transparent bg-destructive text-destructive-foreground",
};
