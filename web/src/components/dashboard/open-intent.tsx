"use client";

import { ArrowDownUp, ExternalLink, Loader2, Wallet } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { formatUnits, parseUnits, type Address, type Hex } from "viem";

import { SectionHeading } from "@/components/site/primitives";
import { formatAmount, shortHash } from "@/lib/format";
import type { DashboardState, RouteView } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ensureChain, escrowAbi, FAUCETS, publicClient, tokenAbi, useWallet, walletClient, walletError } from "@/lib/wallet";

import { IntentCard } from "./intent-card";

const FILL_WINDOW_SEC = 10 * 60; // fillDeadline = now + 10 min
const SLIPPAGE_BPS = 50n; // ask for a little less than the solver's best price, so it always fills
const MAX_AMOUNT = 10;
const PRICE_SCALE = 1_000_000n;

type Phase = "idle" | "switch" | "mint" | "approve" | "open" | "confirm";
const PHASE_LABEL: Record<Exclude<Phase, "idle">, string> = {
  switch: "Switching network…",
  mint: "Minting test tWETH…",
  approve: "Approving the escrow…",
  open: "Confirm in your wallet…",
  confirm: "Opening intent…",
};

interface Tracked {
  hash: Hex;
  tx: Hex;
  txUrl: string;
}

interface Balances {
  native: bigint;
  token: bigint;
}

const focusRing = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none";

/** The hero form hands its route + amount to this panel with this event, then scrolls here. */
export const PREFILL_EVENT = "recoil:prefill";
export interface Prefill {
  routeIdx: number;
  amount: string;
}

/** Index of the route going the other way (Unichain → Base ⇄ Base → Unichain). */
export function reverseRoute(routes: RouteView[], idx: number) {
  const r = routes[idx];
  const back = r ? routes.findIndex((x) => x.origin.id === r.dest.id && x.dest.id === r.origin.id) : -1;
  return back >= 0 ? back : idx;
}

/** Solver quote: output for `amountIn` at `price`, minus the solver's edge and our slippage. */
export function quote(amountIn: bigint, route: RouteView, price: number, edgeBps: number) {
  const priceScaled = BigInt(Math.round(price * Number(PRICE_SCALE)));
  const full = (amountIn * priceScaled * 10n ** BigInt(route.output.decimals)) / (10n ** BigInt(route.input.decimals) * PRICE_SCALE);
  return (full * (10_000n - BigInt(edgeBps) - SLIPPAGE_BPS)) / 10_000n;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Polls `check` (every 1s, up to ~12s) until it returns true. */
async function waitFor(check: () => Promise<boolean>) {
  for (let i = 0; i < 12; i++) {
    if (await check().catch(() => false)) return;
    await pause(1_000);
  }
}

/** Retries a read that may hit a lagging RPC node (e.g. a simulation right after an approve). */
async function retry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= tries || (err as { code?: number }).code === 4001) throw err;
      await pause(1_500);
    }
  }
}

export function parseAmount(raw: string, decimals: number): bigint | undefined {
  const n = Number(raw);
  if (!raw.trim() || !Number.isFinite(n) || n <= 0 || n > MAX_AMOUNT) return undefined;
  try {
    return parseUnits(raw.trim() as `${number}`, decimals);
  } catch {
    return undefined;
  }
}

export function OpenIntentSection({ data, now }: { data: DashboardState; now?: number }) {
  const { available, account, connect } = useWallet();
  const routes = data.routes;
  const [routeIdx, setRouteIdx] = useState(0);
  const [amount, setAmount] = useState("0.01");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string>();
  const [balances, setBalances] = useState<Balances>();
  const [tracked, setTracked] = useState<Tracked>();

  const route = routes[Math.min(routeIdx, routes.length - 1)];
  const tokensKnown = route && route.input.symbol !== "?" && route.output.symbol !== "?";
  const amountIn = route ? parseAmount(amount, route.input.decimals) : undefined;
  const minOutput = useMemo(
    () => (route && amountIn !== undefined ? quote(amountIn, route, data.solver?.price ?? 2600, data.solver?.minEdgeBps ?? 50) : undefined),
    [route, amountIn, data.solver?.price, data.solver?.minEdgeBps],
  );
  const busy = phase !== "idle";

  useEffect(() => {
    const onPrefill = (e: Event) => {
      const p = (e as CustomEvent<Prefill>).detail;
      if (busy) return;
      setRouteIdx(p.routeIdx);
      setAmount(p.amount);
      setError(undefined);
    };
    window.addEventListener(PREFILL_EVENT, onPrefill);
    return () => window.removeEventListener(PREFILL_EVENT, onPrefill);
  }, [busy]);

  const refresh = useCallback(async () => {
    if (!account || !route) return setBalances(undefined);
    try {
      const pub = publicClient(route.origin.id);
      const [native, token] = await Promise.all([
        pub.getBalance({ address: account }),
        pub.readContract({ address: route.input.address as Address, abi: tokenAbi, functionName: "balanceOf", args: [account] }),
      ]);
      setBalances({ native, token });
    } catch {
      setBalances(undefined); // RPC hiccup: the button still works, balances are re-read on submit
    }
  }, [account, route]);

  useEffect(() => {
    const t = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(t);
  }, [refresh]);

  const trackedIntent = tracked && data.intents.find((i) => i.hash.toLowerCase() === tracked.hash.toLowerCase());

  async function submit() {
    if (!account || !route || amountIn === undefined || minOutput === undefined) return;
    setError(undefined);
    const origin = route.origin.id;
    const input = route.input.address as Address;
    const escrow = route.escrow as Address;
    try {
      setPhase("switch");
      await ensureChain(account, origin);
      const pub = publicClient(origin);
      const wallet = walletClient(account, origin);

      const [native, bal, allowance] = await Promise.all([
        pub.getBalance({ address: account }),
        pub.readContract({ address: input, abi: tokenAbi, functionName: "balanceOf", args: [account] }),
        pub.readContract({ address: input, abi: tokenAbi, functionName: "allowance", args: [account, escrow] }),
      ]);
      if (native === 0n) throw new Error(`You need a little ${route.origin.name} ETH for gas. Grab some from a faucet below.`);

      if (bal < amountIn) {
        // TestToken is freely mintable: top the wallet up to at least 1 tWETH.
        setPhase("mint");
        const one = parseUnits("1", route.input.decimals);
        const tx = await wallet.writeContract({ address: input, abi: tokenAbi, functionName: "mint", args: [account, amountIn > one ? amountIn : one] });
        await pub.waitForTransactionReceipt({ hash: tx });
      }
      if (allowance < amountIn) {
        setPhase("approve");
        const tx = await wallet.writeContract({ address: input, abi: tokenAbi, functionName: "approve", args: [escrow, amountIn] });
        await pub.waitForTransactionReceipt({ hash: tx });
        // Public RPCs are load-balanced: the node answering the next call may lag the one that saw the
        // receipt. Wait until the new allowance is visible before simulating open().
        await waitFor(async () =>
          (await pub.readContract({ address: input, abi: tokenAbi, functionName: "allowance", args: [account, escrow] })) >= amountIn,
        );
      }

      setPhase("open");
      const intent = {
        user: account,
        inputToken: input,
        inputAmount: amountIn,
        originChainId: BigInt(origin),
        originEscrow: escrow,
        destChainId: BigInt(route.dest.id),
        destSettler: route.settler as Address,
        outputToken: route.output.address as Address,
        minOutput,
        recipient: account, // same address on the destination chain
        fillDeadline: Math.floor(Date.now() / 1000) + FILL_WINDOW_SEC,
        nonce: BigInt(Math.floor(Math.random() * Number.MAX_SAFE_INTEGER)),
      };
      const { request, result } = await retry(() =>
        pub.simulateContract({ account, address: escrow, abi: escrowAbi, functionName: "open", args: [intent] }),
      );
      const tx = await wallet.writeContract(request);
      setTracked({ hash: result, tx, txUrl: `${route.originExplorer}/tx/${tx}` });
      setPhase("confirm");
      const receipt = await pub.waitForTransactionReceipt({ hash: tx });
      if (receipt.status !== "success") throw new Error("The open transaction reverted.");
    } catch (err) {
      setError(walletError(err));
    } finally {
      setPhase("idle");
      void refresh();
    }
  }

  if (!route) return null;
  const lowGas = balances !== undefined && balances.native === 0n;

  return (
    <section id="try" aria-labelledby="try-title" className="scroll-mt-20 border-t border-border/70 bg-secondary/40 py-24">
      <div className="mx-auto max-w-6xl space-y-12 px-4 sm:px-6">
        <SectionHeading
          id="try-title"
          tag="Try it"
          lead="Open an intent,"
          accent="watch it settle."
          sub="Lock free test tWETH on one chain and receive tUSDC on the other. A hosted solver fills it, and Reactive repays the solver. You only need testnet ETH for gas."
        />

        <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start">
          {/* ---------------------------------------------------------------- form */}
          <div className="glass rounded-3xl p-3">
            <div role="radiogroup" aria-label="Route" className="grid grid-cols-2 gap-1 rounded-2xl border border-border/70 bg-card/60 p-1">
              {routes.map((r, idx) => (
                <button
                  key={`${r.origin.id}-${r.dest.id}`}
                  type="button"
                  role="radio"
                  aria-checked={idx === routeIdx}
                  disabled={busy}
                  onClick={() => setRouteIdx(idx)}
                  className={cn(
                    "h-10 rounded-xl text-sm font-medium transition-colors disabled:cursor-not-allowed",
                    idx === routeIdx ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                    focusRing,
                  )}
                >
                  {r.origin.short} → {r.dest.short}
                </button>
              ))}
            </div>

            <div className="mt-2 rounded-2xl border border-border/70 bg-card/70 p-4">
              <label htmlFor="intent-amount" className="flex items-baseline justify-between gap-3 text-base text-muted-foreground">
                <span className="min-w-0">
                  You lock · <span className="sm:hidden">{route.origin.short}</span>
                  <span className="hidden sm:inline">{route.origin.name}</span>
                </span>
                {balances && tokensKnown && (
                  <span className="shrink-0 font-mono text-xs whitespace-nowrap tabular-nums">
                    {formatAmount(balances.token.toString(), route.input.decimals)} {route.input.symbol}
                  </span>
                )}
              </label>
              <p className="mt-1 flex items-center justify-between gap-3">
                <input
                  id="intent-amount"
                  inputMode="decimal"
                  autoComplete="off"
                  value={amount}
                  disabled={busy}
                  onChange={(e) => setAmount(e.target.value.replace(",", "."))}
                  aria-invalid={amountIn === undefined}
                  aria-describedby="intent-amount-hint"
                  className="w-full min-w-0 bg-transparent text-[2rem] tracking-[-0.03em] tabular-nums outline-none placeholder:text-muted-foreground/50 disabled:opacity-60"
                  placeholder="0.0"
                />
                <span className="inline-flex h-8 shrink-0 items-center rounded-full border border-border bg-card px-3 text-sm font-medium">
                  {tokensKnown ? route.input.symbol : "tWETH"}
                </span>
              </p>
              <p id="intent-amount-hint" className={cn("mt-1 text-xs", amountIn === undefined ? "text-destructive" : "text-muted-foreground")}>
                {amountIn === undefined ? `Enter an amount between 0 and ${MAX_AMOUNT}.` : "Free test token, minted for you if needed."}
              </p>
            </div>

            <div className="relative z-10 -my-3 flex justify-center">
              <button
                type="button"
                onClick={() => setRouteIdx((i) => reverseRoute(routes, i))}
                disabled={busy || routes.length < 2}
                aria-label="Flip direction"
                className={cn(
                  "flex size-9 items-center justify-center rounded-xl border border-border bg-card shadow-sm transition-transform hover:rotate-180 disabled:opacity-50",
                  focusRing,
                )}
              >
                <ArrowDownUp className="size-4" aria-hidden />
              </button>
            </div>

            <div className="rounded-2xl border border-border/70 bg-card/70 p-4">
              <p className="text-base text-muted-foreground">
                You receive at least · <span className="sm:hidden">{route.dest.short}</span>
                <span className="hidden sm:inline">{route.dest.name}</span>
              </p>
              <p className="mt-1 flex items-baseline justify-between gap-3">
                <span className="text-[2rem] tracking-[-0.03em] tabular-nums">
                  {minOutput !== undefined ? Number(formatUnits(minOutput, route.output.decimals)).toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—"}
                </span>
                <span className="inline-flex h-8 items-center rounded-full border border-border bg-card px-3 text-sm font-medium">
                  {tokensKnown ? route.output.symbol : "tUSDC"}
                </span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                At {data.solver?.price ?? 2600} {route.output.symbol}/{route.input.symbol}, to your address on {route.dest.short}.
              </p>
            </div>

            {!available ? (
              <p className="mt-3 flex h-12 items-center justify-center rounded-2xl border border-border bg-card px-4 text-center text-sm text-muted-foreground">
                Install a browser wallet (MetaMask, Rabby…) to open an intent.
              </p>
            ) : !account ? (
              <button
                type="button"
                onClick={() => connect().catch((err) => setError(walletError(err)))}
                className={cn(
                  "mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand-accent text-base font-medium text-primary-foreground transition-transform hover:-translate-y-px",
                  focusRing,
                )}
              >
                <Wallet className="size-4" aria-hidden />
                Connect wallet
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={busy || amountIn === undefined || !tokensKnown || lowGas}
                className={cn(
                  "mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand-accent text-base font-medium text-primary-foreground transition-transform enabled:hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-60",
                  focusRing,
                )}
              >
                {busy && <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />}
                {busy ? PHASE_LABEL[phase as Exclude<Phase, "idle">] : lowGas ? `No ${route.origin.short} ETH for gas` : `Open intent · ${route.origin.short} → ${route.dest.short}`}
              </button>
            )}

            <div aria-live="polite" className="px-1">
              {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
            </div>

            <div className="mt-3 space-y-1 px-1 pb-1 text-xs text-muted-foreground">
              {account && (
                <p>
                  Connected <span className="font-mono">{shortHash(account, 4, 4)}</span>
                  {balances && ` · ${formatAmount(balances.native.toString(), 18)} ${route.origin.short} ETH`}
                </p>
              )}
              <p>
                Need gas?{" "}
                {routes
                  .map((r) => r.origin)
                  .map((c, i) => (
                    <span key={c.id}>
                      {i > 0 && " · "}
                      <a href={FAUCETS[c.id]} target="_blank" rel="noreferrer" className={cn("rounded-sm underline underline-offset-4 hover:text-foreground", focusRing)}>
                        {c.short} faucet
                      </a>
                    </span>
                  ))}
              </p>
            </div>
          </div>

          {/* ---------------------------------------------------------------- tracker */}
          <div className="space-y-3" aria-live="polite">
            {trackedIntent ? (
              <>
                <p className="px-1 font-mono text-xs text-muted-foreground uppercase">Your intent · live</p>
                <IntentCard intent={trackedIntent} now={now} />
              </>
            ) : tracked ? (
              <div className="glass rounded-3xl p-6">
                <p className="flex items-center gap-2 font-medium">
                  <Loader2 className="size-4 text-primary motion-safe:animate-spin" aria-hidden />
                  Intent sent. Waiting for it to land and be indexed…
                </p>
                <a
                  href={tracked.txUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={cn("mt-2 inline-flex items-center gap-1 rounded-sm font-mono text-xs text-muted-foreground hover:text-foreground", focusRing)}
                >
                  {shortHash(tracked.tx)} <ExternalLink className="size-3" aria-hidden />
                </a>
              </div>
            ) : (
              <WhatHappens route={route} solver={data.solver?.address} />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function WhatHappens({ route, solver }: { route: RouteView; solver?: string }) {
  const steps = [
    { title: "You open", body: `Your tWETH is locked in IntentEscrow on ${route.origin.name}.` },
    { title: "Solver fills", body: `The hosted solver sends you tUSDC on ${route.dest.name}, usually within a few seconds.` },
    { title: "Reactive reacts", body: "RecoilReactive on Lasna sees the Filled event and requests a callback. No relayer, no oracle." },
    { title: "Solver repaid", body: `IntentEscrow on ${route.origin.name} releases your tWETH to the solver.` },
    { title: "Or refunded", body: "If nobody fills before the deadline, the keeper returns your tWETH automatically 10 minutes later." },
  ];
  return (
    <div className="glass rounded-3xl p-6">
      <p className="font-mono text-xs text-muted-foreground uppercase">What happens next</p>
      <ol className="mt-4 space-y-4">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-4">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-card font-mono text-xs">{i + 1}</span>
            <div>
              <p className="font-medium">{s.title}</p>
              <p className="text-sm text-muted-foreground">{s.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-5 border-t border-border/70 pt-4 text-xs text-muted-foreground">
        {solver ? (
          <>
            Hosted solver online · <span className="font-mono">{shortHash(solver, 4, 4)}</span>. Your intent shows up here and in the
            live list below as each step lands.
          </>
        ) : (
          "The hosted solver is offline right now; intents still open and will be filled when a solver comes back before the deadline."
        )}
      </p>
    </div>
  );
}
