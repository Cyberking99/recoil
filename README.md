# Recoil

Cross-chain intents where solver repayment is settled by a Reactive contract — no relayer, no optimistic oracle.

Built for the Reactive Omni Buildathon.

## Structure

```
recoil/
├── contracts/                 # Foundry project
│   ├── src/
│   │   ├── origin/            # IntentEscrow — locks user funds, settle() / refund()
│   │   ├── destination/       # FillSettler — solvers fill here, emits Filled
│   │   ├── reactive/          # RecoilReactive — subscribes to Filled, calls back settle()
│   │   ├── interfaces/        # ERC-7683 + internal interfaces
│   │   └── libraries/         # Intent struct, hashing
│   ├── test/
│   │   ├── unit/
│   │   └── integration/       # full open → fill → react → settle flow
│   └── script/                # deploy scripts per chain
├── solver/                    # TypeScript (viem) solver bot
│   └── src/
├── shared/                    # used by solver + web
│   ├── abis/                  # exported contract ABIs
│   └── deployments/           # addresses per chain (JSON)
└── web/                       # Next.js app + cross-chain settlement dashboard
```

## Flow

1. User calls `open(intent)` on **IntentEscrow** (origin chain) — funds locked.
2. Solver calls `fill(intent, repayTo)` on **FillSettler** (destination chain) — emits `Filled`.
3. **RecoilReactive** (Reactive Network) reacts to `Filled` and requests a callback to the origin chain.
4. **IntentEscrow.settle()** verifies the callback and releases funds to the solver.

## Development

```bash
cd contracts
forge build
forge test
```

## Deploy (testnets)

1. `cp .env.example .env` and fill in `PRIVATE_KEY` + RPC URLs.
2. Fund the deployer: Sepolia ETH, Base Sepolia ETH, and lREACT (send Sepolia ETH to the
   Reactive faucet — command in `.env.example`).
3. Deploy everything in dependency order:
   ```bash
   cd contracts && ./script/deploy.sh
   ```
   FillSettler (Base Sepolia) → RecoilReactive (Lasna) → IntentEscrow (Sepolia) → `setEscrow` (Lasna).
   Addresses are written to `shared/deployments/<chainId>.json`.
4. Run one intent end to end and wait for Reactive to settle it:
   ```bash
   ./script/demo.sh
   ```

## Solver bot

Watches `IntentOpened` on Sepolia, checks the intent (escrow, settler, pair, deadline, price),
fills on Base Sepolia, then tracks the Reactive settlement back on Sepolia.

```bash
cd solver && pnpm install
pnpm start                                   # terminal 1: run the solver
OPEN_ONLY=1 ../contracts/script/demo.sh      # terminal 2: open an intent, let the bot fill it
pnpm test                                    # unit tests for the fill decision
```

After changing contracts, regenerate the shared ABIs with `./scripts/export-abis.sh`.

## Dashboard

Live settlement timeline for every intent: opened (Sepolia) → filled (Base Sepolia) → reacted
(Reactive Lasna) → repaid (Sepolia), with median settlement time and contract health.

```bash
cd web && pnpm install && pnpm dev     # http://localhost:3000
```

The indexer runs server-side (RPC URLs from `.env` never reach the browser):

- **Sepolia / Lasna:** full history from the deploy block (`startBlock` in `shared/deployments`).
- **Base Sepolia:** ~5 blocks/s and free-tier RPCs cap `eth_getLogs` at 10 blocks, so history isn't
  scanned. Each Reactive reaction carries the fill's `LogRecord` (block, tx hash, data) in the Lasna
  transaction input, so fills are recovered exactly from Lasna; a live tail on Base shows new fills early.
- **Failed callbacks:** the callback proxy only logs the payload when `settle()` fails, so those
  intents are flagged as "Callback failed".

Brand: Midnight Signal palette, Plus Jakarta Sans + JetBrains Mono (see `web/brand.md`).

> The escrow only accepts ERC-20 inputs: Reactive takes callback fees from the escrow's native
> balance, so user funds are kept out of it. Use WETH for ETH.

## Networks (testnet)

| Role        | Chain            | Chain ID |
|-------------|------------------|----------|
| Origin      | Ethereum Sepolia | 11155111 |
| Destination | Base Sepolia     | 84532    |
| Reactive    | Reactive Lasna   | 5318007  |
