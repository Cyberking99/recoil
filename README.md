# Recoil

Cross-chain intents where solver repayment is settled by a Reactive contract — no relayer, no optimistic oracle.
Two-way between **Unichain Sepolia** and **Base Sepolia**, settled by one reactive contract on **Reactive Lasna**.

Built for the Reactive Omni Buildathon (track: *Every Second Counts*).

## Structure

```
recoil/
├── contracts/                 # Foundry project
│   ├── src/
│   │   ├── origin/            # IntentEscrow — locks user funds, settle() / refund()
│   │   ├── destination/       # FillSettler — solvers fill here, emits Filled
│   │   ├── reactive/          # RecoilReactive — subscribes to Filled, calls back settle()
│   │   ├── interfaces/        # internal interfaces
│   │   └── libraries/         # Intent struct, hashing
│   ├── test/
│   │   ├── unit/
│   │   └── integration/       # full open → fill → react → settle flow
│   └── script/                # DeployChain / DeployReactive / ConfigureReactive + demo
├── solver/                    # TypeScript (viem) solver bot, both directions
├── shared/                    # used by solver + web
│   ├── abis/                  # exported contract ABIs
│   └── deployments/           # addresses + start blocks per chain (JSON)
├── web/                       # Next.js dashboard (static export): live timelines, per-hop latency, health
└── worker/                    # Cloudflare Worker + Durable Object indexer serving web/ and /api/state
```

## Flow

1. User calls `open(intent)` on **IntentEscrow** (origin chain) — funds locked.
2. Solver calls `fill(intent, repayTo, amountOut)` on **FillSettler** (destination chain) — emits `Filled`.
3. **RecoilReactive** (Reactive Network) reacts to `Filled` and requests a callback to the origin chain.
4. **IntentEscrow.settle()** verifies the callback and releases funds to the solver.

Every chain hosts both an escrow and a settler, so intents run Unichain → Base and Base → Unichain.
Deadlines use timestamps, not block counts (Base Sepolia makes 200ms blocks).

## Development

```bash
cd contracts
forge build
forge test
```

## Deploy (testnets)

1. `cp .env.example .env` and fill in `PRIVATE_KEY` + RPC URLs (`./scripts/new-wallets.sh` creates test wallets).
2. Fund the deployer with Unichain Sepolia ETH, Base Sepolia ETH and lREACT (Reactive faucet command in `.env.example`).
3. Deploy / extend the routes (idempotent: existing contracts are reused):
   ```bash
   cd contracts && ./script/deploy.sh                 # CHAINS="base unichain" by default
   DEPLOY_REACTIVE=1 ./script/deploy.sh               # fresh setup: also deploy RecoilReactive
   ```
   `DeployChain` (each route chain: escrow, settler, test tokens) → `ConfigureReactive` (Lasna: subscribe
   settlers, allow escrows). Addresses land in `shared/deployments/<chainId>.json`.
4. Verify the contracts (Uniscan + Basescan via Etherscan v2, Lasna via Sourcify):
   ```bash
   ./script/verify.sh                                 # needs ETHERSCAN_API_KEY in .env
   ```
5. Run one intent end to end and wait for Reactive to settle it:
   ```bash
   ORIGIN=unichain ./script/demo.sh                   # or ORIGIN=base for the reverse route
   ```

## Solver bot

Watches `IntentOpened` on every chain with an escrow, checks the intent (escrow, settler, pair, deadline,
price), fills on the destination chain, then tracks the Reactive settlement back on the origin chain.

```bash
cd solver && pnpm install
pnpm start                                                   # terminal 1: run the solver
ORIGIN=unichain OPEN_ONLY=1 ../contracts/script/demo.sh      # terminal 2: open an intent, let the bot fill it
pnpm test                                                    # unit tests for the fill decision
```

After changing contracts, regenerate the shared ABIs with `./scripts/export-abis.sh`.

## Dashboard

Live settlement timeline for every intent (opened → filled → reacted → repaid), **latency per hop**
(median / p90 across the full loop) and contract health.

**Live:** https://recoil.recoil-worker.workers.dev

**Try it:** connect a browser wallet, pick Unichain → Base or Base → Unichain and open an intent. The page mints
free test tWETH if needed, approves the escrow and calls `open()`; you only need testnet ETH for gas. A hosted
solver fills it and the card under the form follows it live through fill → react → repaid.

Hosted on **Cloudflare Workers (free plan)**: one Worker serves the static Next.js export and the public API (`/api/*`);
a **Durable Object** runs the indexer, waking itself with alarms every 3 s and keeping its state in SQLite.

```bash
cd worker && pnpm install
pnpm deploy                 # builds web/ (static export) and deploys the Worker
pnpm dev                    # local Worker + Durable Object on http://localhost:8787 (build web/ first)
```

For UI work with hot reload: run `pnpm dev` in `worker/`, then in `web/`:
`NEXT_PUBLIC_API_BASE=http://localhost:8787 pnpm dev`.

How the indexer fits the free plan:

- **Route chains:** from each escrow's deploy block, one `eth_getLogs` per range covers the escrow, the settler
  and the Reactive callback proxy. Public RPCs only (no secrets): publicnode for Base (50,000-block ranges),
  the official Unichain RPC (publicnode's Unichain node is pruned).
- **Lasna:** each Reactive reaction's system transaction carries the fill's `LogRecord` (block, tx hash, data),
  so fills are recovered exactly from Lasna even outside a chain's scan window.
- **Budgets:** ≤ 40 outbound requests per wake-up, shared fairly across chains; HTTP 429 → back off, not shrink.
  ~29k alarms/day and throttled writes keep it inside the free Durable Object limits; an in-memory cache in the
  Worker collapses dashboard polling. A once-a-minute cron restarts the alarm chain if it ever stops.
- **Hosted solver:** with the `SOLVER_PRIVATE_KEY` secret set (testnet-only key), the same Durable Object fills
  open intents after each scan, using the solver's decision logic (`solver/src/evaluate.ts`). It never waits for
  receipts (the indexer sees the `Filled` event), keeps 10 requests per wake-up in reserve for fills, and tops up
  test-token liquidity (mint + approve) when short. Without the secret the indexer runs as before.
  ```bash
  wrangler secret put SOLVER_PRIVATE_KEY      # in worker/; local dev reads worker/.dev.vars
  ```
- **Refund keeper:** an intent nobody fills is refunded to its user automatically. Once
  `fillDeadline + SETTLEMENT_GRACE` passes, the hosted solver calls the permissionless `IntentEscrow.refund()`.
- **Solver activity:** every fill, skip (with the reason, e.g. `unprofitable` or `deadline too close`), refund and
  liquidity top-up is kept (last 40, persisted in SQLite) and shown in the dashboard's Solver section.
- **Failed callbacks:** the callback proxy only logs the payload when `settle()` fails, so those
  intents are flagged as "Callback failed".

### Public API

Read-only JSON with CORS enabled. Every route is computed from the indexer's cached snapshot, so no extra RPC calls.

| Route | What it returns |
| --- | --- |
| `GET /api` | Endpoint index |
| `GET /api/state` | Full snapshot: intents, per-hop latency, chain sync, health, routes, solver |
| `GET /api/quote?origin=1301&dest=84532&amount=0.01` | Best and minimum output, rate, fees (solver edge, slippage, no protocol or bridge fee), estimated open→fill and fill→repay from live medians, deadline and refund time |
| `…/api/quote?…&user=0x…[&recipient=0x…&window=600]` | Also the exact `Intent` struct plus `approve` and `open()` calldata, ready to sign |
| `GET /api/intents?user=&status=&origin=&dest=&solver=&limit=&offset=` | History, newest first, filterable (`status` is comma-separated) |
| `GET /api/intents/{id}` | One intent by intent hash **or any of its tx hashes** (open, fill, react, repay) |
| `GET /api/solver` | Hosted solver: price, edge, fills, repaid, refunds, delivered volume, median open→fill, recent activity |

```bash
B=https://recoil.recoil-worker.workers.dev
# open an intent from a script using only the API: approve, then send steps[1].data to steps[1].to
curl -s "$B/api/quote?origin=1301&dest=84532&amount=0.02&user=$ME" | jq '.steps'
curl -s "$B/api/intents/<open tx hash>" | jq '{status, latency}'
```

Design: light "Airy Signal" glass style. See `web/brand.md`.

> The escrow only accepts ERC-20 inputs: Reactive takes callback fees from the escrow's native
> balance, so user funds are kept out of it. Use WETH for ETH.

## Networks (testnet)

| Role                         | Chain            | Chain ID |
|------------------------------|------------------|----------|
| Origin + destination         | Unichain Sepolia | 1301     |
| Origin + destination         | Base Sepolia     | 84532    |
| Reactive (settlement)        | Reactive Lasna   | 5318007  |
| Legacy first deploy (origin) | Ethereum Sepolia | 11155111 |

## License

MIT. See [LICENSE](LICENSE).
