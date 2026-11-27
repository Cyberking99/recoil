import { ArrowDown } from "lucide-react";

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={className}>
      Re<span className="text-primary">coil</span>
    </span>
  );
}

const LINKS = [
  { href: "#how", label: "How it works" },
  { href: "#latency", label: "Latency" },
  { href: "#try", label: "Try it" },
  { href: "#intents", label: "Live intents" },
  { href: "#solver", label: "Solver" },
  { href: "#health", label: "Health" },
];

export function Nav() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/70 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-4 sm:px-6">
        <a
          href="#top"
          className="rounded-md text-[1.75rem] font-medium tracking-[-0.04em] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          aria-label="Recoil home"
        >
          <Wordmark />
        </a>
        <nav aria-label="Sections" className="hidden items-center gap-8 md:flex">
          {LINKS.map((l) => (
            <a
              key={l.href}
              href={l.href}
              className="text-nav rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {l.label}
            </a>
          ))}
        </nav>
        <a
          href="#try"
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-brand-accent px-5 text-sm font-medium text-primary-foreground shadow-[0_6px_20px_-6px_oklch(0.55_0.21_257/0.6)] transition-transform hover:-translate-y-px focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          Open an intent <ArrowDown className="size-4" aria-hidden />
        </a>
      </div>
    </header>
  );
}
