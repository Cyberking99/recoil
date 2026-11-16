import assert from "node:assert/strict";
import { test } from "node:test";
import type { Address } from "viem";
import { evaluate, maxOutputFor, type EvalContext, type Intent } from "./evaluate.js";

const WETH = "0x00000000000000000000000000000000000000a1" as Address;
const USDC = "0x00000000000000000000000000000000000000b2" as Address;
const ESCROW = "0x00000000000000000000000000000000000000e5" as Address;
const SETTLER = "0x00000000000000000000000000000000000000f5" as Address;
const USER = "0x0000000000000000000000000000000000000001" as Address;

const ctx: EvalContext = {
  originChainId: 11155111,
  destChainId: 84532,
  escrow: ESCROW,
  settler: SETTLER,
  pairs: { [WETH.toLowerCase()]: USDC },
  decimals: { [WETH.toLowerCase()]: 18, [USDC.toLowerCase()]: 6 },
  price: 2600,
  minEdgeBps: 50n,
  deadlineBufferSec: 30n,
  nowSec: 1_000n,
};

const intent = (o: Partial<Intent> = {}): Intent => ({
  user: USER,
  inputToken: WETH,
  inputAmount: 10n ** 18n,
  originChainId: 11155111n,
  originEscrow: ESCROW,
  destChainId: 84532n,
  destSettler: SETTLER,
  outputToken: USDC,
  minOutput: 2_500_000_000n,
  recipient: USER,
  fillDeadline: 2_000,
  nonce: 0n,
  ...o,
});

test("maxOutputFor converts decimals and keeps the edge", () => {
  // 1 WETH * 2600 = 2600 USDC, minus 0.5% = 2587 USDC
  assert.equal(maxOutputFor(10n ** 18n, 18, 6, 2600, 50n), 2_587_000_000n);
});

test("fills a profitable intent for exactly minOutput", () => {
  assert.deepEqual(evaluate(intent(), ctx), { fill: true, amountOut: 2_500_000_000n, maxOutput: 2_587_000_000n });
});

test("rejects unprofitable intent", () => {
  const d = evaluate(intent({ minOutput: 2_590_000_000n }), ctx);
  assert.equal(d.fill, false);
});

test("rejects deadline inside the buffer", () => {
  assert.deepEqual(evaluate(intent({ fillDeadline: 1_030 }), ctx), { fill: false, reason: "deadline too close" });
});

test("rejects foreign escrow, settler, chain and pair", () => {
  const other = "0x00000000000000000000000000000000000000ff" as Address;
  assert.equal(evaluate(intent({ originEscrow: other }), ctx).fill, false);
  assert.equal(evaluate(intent({ destSettler: other }), ctx).fill, false);
  assert.equal(evaluate(intent({ destChainId: 1301n }), ctx).fill, false);
  assert.equal(evaluate(intent({ outputToken: other }), ctx).fill, false);
});

test("address comparison is case-insensitive", () => {
  assert.equal(evaluate(intent({ originEscrow: ESCROW.toUpperCase().replace("0X", "0x") as Address }), ctx).fill, true);
});
