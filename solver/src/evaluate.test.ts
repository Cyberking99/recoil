import assert from "node:assert/strict";
import { test } from "node:test";
import type { Address } from "viem";
import { evaluate, maxOutputFor, type EvalContext, type Intent } from "./evaluate.js";

const U = 1301; // Unichain Sepolia
const B = 84532; // Base Sepolia
const WETH_U = "0x00000000000000000000000000000000000000a1" as Address;
const USDC_B = "0x00000000000000000000000000000000000000b2" as Address;
const WETH_B = "0x00000000000000000000000000000000000000a3" as Address;
const USDC_U = "0x00000000000000000000000000000000000000b4" as Address;
const ESCROW_U = "0x00000000000000000000000000000000000000e5" as Address;
const ESCROW_B = "0x00000000000000000000000000000000000000e6" as Address;
const SETTLER_U = "0x00000000000000000000000000000000000000f5" as Address;
const SETTLER_B = "0x00000000000000000000000000000000000000f6" as Address;
const USER = "0x0000000000000000000000000000000000000001" as Address;
const lc = (a: string) => a.toLowerCase();

const ctx: EvalContext = {
  escrows: { [U]: ESCROW_U, [B]: ESCROW_B },
  settlers: { [U]: SETTLER_U, [B]: SETTLER_B },
  pairs: {
    [`${U}:${lc(WETH_U)}`]: { destChainId: B, outputToken: USDC_B },
    [`${B}:${lc(WETH_B)}`]: { destChainId: U, outputToken: USDC_U },
  },
  decimals: {
    [`${U}:${lc(WETH_U)}`]: 18,
    [`${B}:${lc(USDC_B)}`]: 6,
    [`${B}:${lc(WETH_B)}`]: 18,
    [`${U}:${lc(USDC_U)}`]: 6,
  },
  price: 2600,
  minEdgeBps: 50n,
  deadlineBufferSec: 30n,
  nowSec: 1_000n,
};

/** Unichain -> Base intent by default */
const intent = (o: Partial<Intent> = {}): Intent => ({
  user: USER,
  inputToken: WETH_U,
  inputAmount: 10n ** 18n,
  originChainId: BigInt(U),
  originEscrow: ESCROW_U,
  destChainId: BigInt(B),
  destSettler: SETTLER_B,
  outputToken: USDC_B,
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

test("fills a profitable Unichain -> Base intent for exactly minOutput", () => {
  assert.deepEqual(evaluate(intent(), ctx), { fill: true, amountOut: 2_500_000_000n, maxOutput: 2_587_000_000n });
});

test("fills the reverse route Base -> Unichain", () => {
  const rev = intent({
    inputToken: WETH_B,
    originChainId: BigInt(B),
    originEscrow: ESCROW_B,
    destChainId: BigInt(U),
    destSettler: SETTLER_U,
    outputToken: USDC_U,
  });
  assert.equal(evaluate(rev, ctx).fill, true);
});

test("rejects unprofitable intent", () => {
  assert.equal(evaluate(intent({ minOutput: 2_590_000_000n }), ctx).fill, false);
});

test("rejects deadline inside the buffer", () => {
  assert.deepEqual(evaluate(intent({ fillDeadline: 1_030 }), ctx), { fill: false, reason: "deadline too close" });
});

test("rejects foreign escrow, settler, unknown chain and wrong pair", () => {
  const other = "0x00000000000000000000000000000000000000ff" as Address;
  assert.equal(evaluate(intent({ originEscrow: other }), ctx).fill, false);
  assert.equal(evaluate(intent({ destSettler: other }), ctx).fill, false);
  assert.equal(evaluate(intent({ destChainId: 11155111n }), ctx).fill, false);
  assert.equal(evaluate(intent({ outputToken: USDC_U }), ctx).fill, false); // right token, wrong chain
});

test("address comparison is case-insensitive", () => {
  assert.equal(evaluate(intent({ originEscrow: ESCROW_U.toUpperCase().replace("0X", "0x") as Address }), ctx).fill, true);
});
