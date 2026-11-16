import type { Address } from "viem";

/** Mirrors the Solidity `Intent` struct. */
export interface Intent {
  user: Address;
  inputToken: Address;
  inputAmount: bigint;
  originChainId: bigint;
  originEscrow: Address;
  destChainId: bigint;
  destSettler: Address;
  outputToken: Address;
  minOutput: bigint;
  recipient: Address;
  fillDeadline: number;
  nonce: bigint;
}

export interface EvalContext {
  /** chainId => our IntentEscrow there */
  escrows: Record<number, Address>;
  /** chainId => our FillSettler there */
  settlers: Record<number, Address>;
  /** `${originChainId}:${inputToken}` (lowercase) => what we deliver */
  pairs: Record<string, { destChainId: number; outputToken: Address }>;
  /** `${chainId}:${token}` (lowercase) => decimals */
  decimals: Record<string, number>;
  price: number;
  minEdgeBps: bigint;
  deadlineBufferSec: bigint;
  nowSec: bigint;
}

export type Decision =
  | { fill: true; amountOut: bigint; maxOutput: bigint }
  | { fill: false; reason: string };

const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const PRICE_SCALE = 1_000_000n;

/** Highest output the solver will pay for `inputAmount`, after keeping its minimum edge. */
export function maxOutputFor(inputAmount: bigint, inDec: number, outDec: number, price: number, minEdgeBps: bigint) {
  const priceScaled = BigInt(Math.round(price * Number(PRICE_SCALE)));
  const quoted = (inputAmount * priceScaled * 10n ** BigInt(outDec)) / (10n ** BigInt(inDec) * PRICE_SCALE);
  return (quoted * (10_000n - minEdgeBps)) / 10_000n;
}

/** Pure decision: should this solver fill this intent, and for how much? */
export function evaluate(intent: Intent, ctx: EvalContext): Decision {
  const origin = Number(intent.originChainId);
  const dest = Number(intent.destChainId);

  const escrow = ctx.escrows[origin];
  if (!escrow || !eq(intent.originEscrow, escrow)) return { fill: false, reason: "unknown origin escrow" };

  const settler = ctx.settlers[dest];
  if (!settler || !eq(intent.destSettler, settler)) return { fill: false, reason: "unsupported destination" };

  const pair = ctx.pairs[`${origin}:${intent.inputToken.toLowerCase()}`];
  if (!pair || pair.destChainId !== dest || !eq(pair.outputToken, intent.outputToken)) {
    return { fill: false, reason: "unsupported token pair" };
  }
  if (BigInt(intent.fillDeadline) <= ctx.nowSec + ctx.deadlineBufferSec) {
    return { fill: false, reason: "deadline too close" };
  }

  const inDec = ctx.decimals[`${origin}:${intent.inputToken.toLowerCase()}`];
  const outDec = ctx.decimals[`${dest}:${intent.outputToken.toLowerCase()}`];
  if (inDec === undefined || outDec === undefined) return { fill: false, reason: "unknown token decimals" };

  const maxOutput = maxOutputFor(intent.inputAmount, inDec, outDec, ctx.price, ctx.minEdgeBps);
  if (intent.minOutput > maxOutput) {
    return { fill: false, reason: `unprofitable: minOutput ${intent.minOutput} > max ${maxOutput}` };
  }
  // Deliver exactly what the user asked for; the spread up to maxOutput is the solver's margin.
  return { fill: true, amountOut: intent.minOutput, maxOutput };
}
