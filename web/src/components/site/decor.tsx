import { ChainBadge } from "./primitives";

/** Hero background: blue haze, thin isometric line-work and floating chain monograms. Purely decorative. */
export function HeroDecor() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div className="bg-haze absolute inset-0" />
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1440 760" preserveAspectRatio="xMidYMid slice" fill="none">
        <g stroke="oklch(0.6 0.15 255 / 0.22)" strokeWidth="1">
          {/* isometric cube, top-left */}
          <path d="M140 60 L330 150 L520 60 L330 -30 Z" />
          <path d="M140 60 V300 M330 150 V420 M520 60 V250" />
          <path d="M0 300 L330 150" strokeDasharray="6 8" />
          {/* right-side rails */}
          <path d="M1300 40 V330 M1380 120 V420" />
          <path d="M1080 760 L1440 600" />
          <path d="M1180 760 L1440 650" strokeDasharray="6 8" />
        </g>
        {/* bright accent ticks */}
        <path d="M330 220 V300" stroke="oklch(0.6 0.2 255 / 0.7)" strokeWidth="2" />
        <path d="M1300 150 V200" stroke="oklch(0.6 0.2 255 / 0.6)" strokeWidth="2" />
      </svg>
      <ChainBadge label="S" tone="eth" className="animate-float absolute top-[14%] left-[7%] hidden sm:flex" />
      <ChainBadge label="B" tone="base" className="animate-float absolute top-[42%] left-[15%] hidden [animation-delay:1.5s] md:flex" />
      <ChainBadge label="R" tone="reactive" className="animate-float absolute top-[20%] right-[8%] hidden [animation-delay:0.8s] sm:flex" />
      <ChainBadge label="S" tone="eth" className="animate-float absolute top-[52%] right-[20%] hidden [animation-delay:2.2s] lg:flex" />
    </div>
  );
}

/** Big wordmark with orbiting line-work, used above the footer. */
export function FooterWordmark() {
  return (
    <div aria-hidden className="relative isolate overflow-hidden py-16 sm:py-24">
      <div className="bg-haze absolute inset-0 -z-10" />
      <svg className="absolute inset-0 -z-10 h-full w-full" viewBox="0 0 1200 400" preserveAspectRatio="none" fill="none">
        <g stroke="oklch(0.6 0.17 255 / 0.35)" strokeWidth="1.2">
          <ellipse cx="420" cy="200" rx="90" ry="230" />
          <ellipse cx="780" cy="200" rx="90" ry="230" />
          <path d="M0 90 Q600 40 1200 90" />
          <path d="M0 200 Q600 170 1200 200" />
          <path d="M0 310 Q600 290 1200 310" />
        </g>
      </svg>
      <p className="text-display text-center text-[clamp(5rem,20vw,16rem)] leading-none">
        <span className="bg-gradient-to-r from-[oklch(0.42_0.17_262)] via-primary to-foreground bg-clip-text text-transparent">
          Recoil
        </span>
      </p>
    </div>
  );
}
