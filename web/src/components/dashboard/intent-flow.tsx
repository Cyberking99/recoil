"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { parseUnits, type Address, type Hex } from "viem";

import type { DashboardState, RouteView } from "@/lib/types";
import { ensureChain, escrowAbi, publicClient, tokenAbi, useWallet, walletClient, walletError } from "@/lib/wallet";

/*
 * One open-intent flow shared by the hero form and the Try it panel: same route, amount, wallet steps and
 * tracked intent, so either button opens the intent and both show its progress.
 */

const FILL_WINDOW_SEC = 10 * 60; // fillDeadline = now + 10 min
const SLIPPAGE_BPS = 50n; // ask for a little less than the solver's best price, so it always fills
export const MAX_AMOUNT = 10;
const PRICE_SCALE = 1_000_000n;

export type Phase = "idle" | "switch" | "mint" | "approve" | "open" | "confirm";
export const PHASE_LABEL: Record<Exclude<Phase, "idle">, string> = {
  switch: "Switching network…",
  mint: "Minting test tWETH…",
  approve: "Approving the escrow…",
  open: "Confirm in your wallet…",
  confirm: "Opening intent…",
};

export interface Tracked {
  hash: Hex;
  tx: Hex;
  txUrl: string;
}

export interface Balances {
  native: bigint;
  token: bigint;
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

function useFlowState(data?: DashboardState) {
  const { available, account, connect } = useWallet();
  const routes = data?.routes ?? [];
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
    () =>
      route && amountIn !== undefined ? quote(amountIn, route, data?.solver?.price ?? 2600, data?.solver?.minEdgeBps ?? 50) : undefined,
    [route, amountIn, data?.solver?.price, data?.solver?.minEdgeBps],
  );
  const busy = phase !== "idle";

  const refresh = useCallback(async () => {
    if (!account || !route) return setBalances(undefined);
    try {
      const pub = publicClient(route.origin.id);
      const [native, token] = await Promise.all([
        pub.getBalance({ address: account }),
        pub.readContract({
          address: route.input.address as Address,
          abi: tokenAbi,
          functionName: "balanceOf",
          args: [account],
        }),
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

  const trackedIntent = tracked && data?.intents.find((i) => i.hash.toLowerCase() === tracked.hash.toLowerCase());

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
        pub.readContract({
          address: input,
          abi: tokenAbi,
          functionName: "balanceOf",
          args: [account],
        }),
        pub.readContract({
          address: input,
          abi: tokenAbi,
          functionName: "allowance",
          args: [account, escrow],
        }),
      ]);
      if (native === 0n) throw new Error(`You need a little ${route.origin.name} ETH for gas. Grab some from a faucet below.`);

      if (bal < amountIn) {
        // TestToken is freely mintable: top the wallet up to at least 1 tWETH.
        setPhase("mint");
        const one = parseUnits("1", route.input.decimals);
        const tx = await wallet.writeContract({
          address: input,
          abi: tokenAbi,
          functionName: "mint",
          args: [account, amountIn > one ? amountIn : one],
        });
        await pub.waitForTransactionReceipt({ hash: tx });
      }
      if (allowance < amountIn) {
        setPhase("approve");
        const tx = await wallet.writeContract({
          address: input,
          abi: tokenAbi,
          functionName: "approve",
          args: [escrow, amountIn],
        });
        await pub.waitForTransactionReceipt({ hash: tx });
        // Public RPCs are load-balanced: the node answering the next call may lag the one that saw the
        // receipt. Wait until the new allowance is visible before simulating open().
        await waitFor(
          async () =>
            (await pub.readContract({
              address: input,
              abi: tokenAbi,
              functionName: "allowance",
              args: [account, escrow],
            })) >= amountIn,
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
        pub.simulateContract({
          account,
          address: escrow,
          abi: escrowAbi,
          functionName: "open",
          args: [intent],
        }),
      );
      const tx = await wallet.writeContract(request);
      setTracked({
        hash: result,
        tx,
        txUrl: `${route.originExplorer}/tx/${tx}`,
      });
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

  return {
    available,
    account,
    connect,
    routes,
    routeIdx,
    setRouteIdx,
    amount,
    setAmount,
    route,
    tokensKnown,
    amountIn,
    minOutput,
    phase,
    busy,
    error,
    setError,
    balances,
    tracked,
    trackedIntent,
    submit,
    flip: () => setRouteIdx((i) => reverseRoute(routes, i)),
  };
}

export type IntentFlow = ReturnType<typeof useFlowState>;
const FlowContext = createContext<IntentFlow | null>(null);

export function IntentFlowProvider({ data, children }: { data?: DashboardState; children: ReactNode }) {
  return <FlowContext.Provider value={useFlowState(data)}>{children}</FlowContext.Provider>;
}

export function useIntentFlow(): IntentFlow {
  const f = useContext(FlowContext);
  if (!f) throw new Error("useIntentFlow outside IntentFlowProvider");
  return f;
}
