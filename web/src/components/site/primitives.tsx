import { cn } from "@/lib/utils";

/** Small monospace pill label, e.g. "HOW IT WORKS". */
export function Tag({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-full border border-border bg-card/80 px-2.5 font-mono text-xs text-foreground uppercase",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Two-tone display heading: `lead` in foreground, `accent` in bright brand blue. */
export function SectionHeading({
  id,
  tag,
  lead,
  accent,
  sub,
  align = "center",
}: {
  id: string;
  tag: string;
  lead: string;
  accent: string;
  sub?: React.ReactNode;
  align?: "center" | "left";
}) {
  return (
    <div className={cn("space-y-4", align === "center" ? "mx-auto max-w-4xl text-center" : "max-w-xl")}>
      <Tag>{tag}</Tag>
      <h2 id={id} className="text-display text-[2.75rem] sm:text-[4rem]">
        {lead} <span className="text-brand-bright">{accent}</span>
      </h2>
      {sub && <p className="text-lead text-muted-foreground">{sub}</p>}
    </div>
  );
}

/** Round chain monogram used in the hero decor and timelines. */
export function ChainBadge({ label, tone, className }: { label: string; tone: "eth" | "base" | "reactive"; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "glass flex size-14 items-center justify-center rounded-full",
        className,
      )}
    >
      <span
        className={cn(
          "flex size-8 items-center justify-center rounded-full font-mono text-sm font-semibold text-primary-foreground",
          tone === "eth" && "bg-[oklch(0.45_0.05_265)]", // neutral slate for Ethereum Sepolia
          tone === "base" && "bg-primary",
          tone === "reactive" && "bg-[oklch(0.5_0.16_295)]", // violet for Reactive
        )}
      >
        {label}
      </span>
    </span>
  );
}
