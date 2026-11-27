import { encodeFunctionData, formatUnits, getAddress, isAddress, parseUnits, type Address } from "viem";

import { IntentEscrowAbi } from "../../shared/abis/IntentEscrow";
import { maxOutputFor } from "../../solver/src/evaluate";
import type { DashboardState, IntentStatus, IntentView } from "../../web/src/lib/types";

/*
 * Public, read-only REST API over the indexer snapshot. Everything here is computed from the cached
 * DashboardState, so these routes cost no extra Durable Object requests or RPC calls.
 *
 *   GET /api                      endpoint index
 *   GET /api/state                full dashboard snapshot
 *   GET /api/quote                price an intent; with `user`, returns the exact struct + calldata to open it
 *   GET /api/intents              history, filterable by user / status / route / solver
 *   GET /api/intents/{id}         one intent, by intent hash or any of its tx hashes (open, fill, react, repay)
 *   GET /api/solver               hosted solver: quote parameters, stats, recent activity
 */

/** Requested minOutput sits this far under the solver's best price, so the intent always fills. */
export const SLIPPAGE_BPS = 50n;
const DEFAULT_FILL_WINDOW_SEC = 600;
const MAX_FILL_WINDOW_SEC = 24 * 3600;
const MIN_FILL_WINDOW_SEC = 60;
const MAX_AMOUNT = 10;
const STATUSES: IntentStatus[] = ["open", "filled", "reacted", "settled", "rejected", "refunded", "expired", "callback_failed"];

export const CORS = { "Access-Control-Allow-Origin": "*" };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS },
  });
const bad = (error: string, status = 400) => json({ error }, status);

export function handleApi(path: string, params: URLSearchParams, state: DashboardState, origin: string): Response {
  if (path === "/api" || path === "/api/") return json(index(origin));
  if (path === "/api/quote") return quote(params, state);
  if (path === "/api/intents") return intents(params, state);
  if (path.startsWith("/api/intents/")) return intent(decodeURIComponent(path.slice("/api/intents/".length)), state);
  if (path === "/api/solver") return state.solver ? json(state.solver) : bad("No hosted solver is configured", 404);
  return bad("Not found. See GET /api for the endpoint list.", 404);
}

function index(origin: string) {
  const u = (p: string) => `${origin}${p}`;
  return {
    name: "Recoil API",
    description: "Cross-chain intents repaid by a Reactive Network contract. Read-only, JSON, CORS-enabled.",
    endpoints: {
      state: { method: "GET", url: u("/api/state"), about: "Full snapshot: intents, latency stats, chain sync, health, routes, solver." },
      quote: {
        method: "GET",
        url: u("/api/quote?origin=1301&dest=84532&amount=0.01&user=0x…"),
        about: "Price an intent. With `user` (and optional `recipient`, `window` seconds), returns the Intent struct and open() calldata.",
      },
      intents: {
        method: "GET",
        url: u("/api/intents?user=0x…&status=settled&origin=1301&dest=84532&solver=0x…&limit=20&offset=0"),
        about: `History, newest first. status ∈ ${STATUSES.join(", ")}.`,
      },
      intent: { method: "GET", url: u("/api/intents/{intentHash | txHash}"), about: "One intent with every step, tx links and per-hop latency." },
      solver: { method: "GET", url: u("/api/solver"), about: "Hosted solver: price, edge, fills, volume, recent decisions (fills, skips with reasons, refunds)." },
    },
  };
}

// ------------------------------------------------------------------ quote

function quote(p: URLSearchParams, state: DashboardState): Response {
  const originId = Number(p.get("origin"));
  const destId = Number(p.get("dest"));
  const route = state.routes.find((r) => r.origin.id === originId && r.dest.id === destId);
  if (!route) {
    const live = state.routes.map((r) => `origin=${r.origin.id}&dest=${r.dest.id}`);
    return bad(`Unknown route. Live routes: ${live.join(" | ")}`);
  }
  if (route.input.symbol === "?" || route.output.symbol === "?") return bad("Token metadata still loading, retry shortly", 503);

  const raw = (p.get("amount") ?? "").trim();
  const n = Number(raw);
  if (!raw || !Number.isFinite(n) || n <= 0 || n > MAX_AMOUNT) return bad(`amount must be a number in (0, ${MAX_AMOUNT}] ${route.input.symbol}`);
  let inputAmount: bigint;
  try {
    inputAmount = parseUnits(raw as `${number}`, route.input.decimals);
  } catch {
    return bad("amount has too many decimals");
  }

  const solver = state.solver;
  const price = solver?.price ?? 2600;
  const edgeBps = BigInt(solver?.minEdgeBps ?? 50);
  const best = maxOutputFor(inputAmount, route.input.decimals, route.output.decimals, price, edgeBps);
  const minOutput = (maxOutputFor(inputAmount, route.input.decimals, route.output.decimals, price, 0n) * (10_000n - edgeBps - SLIPPAGE_BPS)) / 10_000n;

  const window = Math.min(MAX_FILL_WINDOW_SEC, Math.max(MIN_FILL_WINDOW_SEC, Number(p.get("window") ?? DEFAULT_FILL_WINDOW_SEC) || DEFAULT_FILL_WINDOW_SEC));
  const fillDeadline = Math.floor(Date.now() / 1000) + window;
  const fmt = (v: bigint, d: number) => formatUnits(v, d);

  const body: Record<string, unknown> = {
    route: { origin: route.origin, dest: route.dest, escrow: route.escrow, settler: route.settler },
    input: { token: route.input, amount: fmt(inputAmount, route.input.decimals), raw: inputAmount.toString() },
    output: {
      token: route.output,
      /** what the hosted solver would pay at most (its price minus its edge) */
      best: fmt(best, route.output.decimals),
      /** what the intent asks for: you receive exactly this */
      minOutput: fmt(minOutput, route.output.decimals),
      minOutputRaw: minOutput.toString(),
    },
    rate: Number(fmt((minOutput * 10n ** BigInt(route.input.decimals)) / inputAmount, route.output.decimals)),
    fees: { solverEdgeBps: Number(edgeBps), slippageBps: Number(SLIPPAGE_BPS), protocolFeeBps: 0, bridgeFee: "none" },
    estimate: {
      openToFillSec: state.latency.openToFill.p50 ?? null,
      fillToRepaySec: state.latency.fillToRepay.p50 ?? null,
      samples: state.latency.fillToRepay.n,
    },
    fillDeadline,
    /** IntentEscrow.SETTLEMENT_GRACE is 600s; unfilled intents are auto-refunded by the keeper after this */
    refundAfter: fillDeadline + 600,
    solver: solver ? { address: solver.address, live: !solver.lastError } : null,
    validForSec: 60,
  };

  const userRaw = p.get("user");
  if (userRaw) {
    if (!isAddress(userRaw)) return bad("user is not an address");
    const recipientRaw = p.get("recipient") ?? userRaw;
    if (!isAddress(recipientRaw)) return bad("recipient is not an address");
    const intent = {
      user: getAddress(userRaw),
      inputToken: route.input.address as Address,
      inputAmount,
      originChainId: BigInt(route.origin.id),
      originEscrow: route.escrow as Address,
      destChainId: BigInt(route.dest.id),
      destSettler: route.settler as Address,
      outputToken: route.output.address as Address,
      minOutput,
      recipient: getAddress(recipientRaw),
      fillDeadline,
      nonce: BigInt(`0x${[...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("")}`),
    };
    body.intent = Object.fromEntries(Object.entries(intent).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v]));
    body.steps = [
      { action: "approve", chainId: route.origin.id, to: route.input.address, about: `approve(${route.escrow}, ${inputAmount}) on the input token` },
      {
        action: "open",
        chainId: route.origin.id,
        to: route.escrow,
        data: encodeFunctionData({ abi: IntentEscrowAbi, functionName: "open", args: [intent] }),
        about: "IntentEscrow.open(intent): escrows the input; the solver fills on the destination, Reactive repays it here.",
      },
    ];
  }
  return json(body);
}

// ------------------------------------------------------------------ intents

function intents(p: URLSearchParams, state: DashboardState): Response {
  const user = p.get("user")?.toLowerCase();
  const solver = p.get("solver")?.toLowerCase();
  const status = p.get("status")?.split(",").filter(Boolean);
  if (status?.some((s) => !STATUSES.includes(s as IntentStatus))) return bad(`status ∈ ${STATUSES.join(", ")}`);
  const origin = p.get("origin") ? Number(p.get("origin")) : undefined;
  const dest = p.get("dest") ? Number(p.get("dest")) : undefined;
  const limit = Math.min(100, Math.max(1, Number(p.get("limit") ?? 20) || 20));
  const offset = Math.max(0, Number(p.get("offset") ?? 0) || 0);

  const match = (i: IntentView) =>
    (!user || i.opened?.user.toLowerCase() === user) &&
    (!solver || i.filled?.solver.toLowerCase() === solver) &&
    (!status || status.includes(i.status)) &&
    (origin === undefined || i.origin.id === origin) &&
    (dest === undefined || i.dest?.id === dest);
  const all = state.intents.filter(match);
  return json({ total: all.length, limit, offset, intents: all.slice(offset, offset + limit) });
}

function intent(id: string, state: DashboardState): Response {
  const q = id.toLowerCase();
  if (!/^0x[0-9a-f]{64}$/.test(q)) return bad("Expected an intent hash or transaction hash (0x + 64 hex)");
  const found = state.intents.find(
    (i) =>
      i.hash.toLowerCase() === q ||
      [i.opened, i.filled, i.reacted, i.callbackFailed, i.settled].some((s) => s?.tx.toLowerCase() === q),
  );
  return found ? json(found) : bad("No intent with that intent or transaction hash (yet: new intents appear within seconds)", 404);
}
