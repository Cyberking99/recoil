#!/usr/bin/env bash
# Runs one intent end to end: open on ORIGIN -> fill on the other chain -> wait for Reactive to settle on ORIGIN.
#   Usage (from contracts/):  ORIGIN=unichain ./script/demo.sh     (ORIGIN = unichain | base, default unichain)
#     OPEN_ONLY=1   open the intent and leave the fill to the solver bot
set -euo pipefail
cd "$(dirname "$0")/.."

set -a
# shellcheck disable=SC1091
source ../.env
set +a

UNICHAIN_SEPOLIA_RPC_URL=${UNICHAIN_SEPOLIA_RPC_URL:-https://sepolia.unichain.org}
ORIGIN=${ORIGIN:-unichain}
case "$ORIGIN" in
  unichain) ORIGIN_RPC=$UNICHAIN_SEPOLIA_RPC_URL; ORIGIN_ID=1301; DEST_RPC=$BASE_SEPOLIA_RPC_URL ;;
  base) ORIGIN_RPC=$BASE_SEPOLIA_RPC_URL; ORIGIN_ID=84532; DEST_RPC=$UNICHAIN_SEPOLIA_RPC_URL ;;
  *) echo "ORIGIN must be unichain or base"; exit 1 ;;
esac
FLAGS=${DEMO_FORGE_FLAGS:---gas-estimate-multiplier 200}

echo "==> Open intent on $ORIGIN"
# shellcheck disable=SC2086
forge script script/demo/OpenIntent.s.sol:OpenIntent --rpc-url "$ORIGIN_RPC" --broadcast --slow $FLAGS
HASH=$(jq -r .hash ../shared/deployments/last-intent.json)

if [ "${OPEN_ONLY:-0}" = "1" ]; then
  echo "Opened $HASH. Leaving the fill to the solver bot."
  exit 0
fi

echo "==> Fill on the destination chain"
# shellcheck disable=SC2086
forge script script/demo/FillIntent.s.sol:FillIntent --rpc-url "$DEST_RPC" --broadcast --slow $FLAGS
FILLED_AT=$(date +%s)

ESCROW=$(jq -r .IntentEscrow "../shared/deployments/$ORIGIN_ID.json")
echo "Waiting for Reactive to settle intent $HASH on $ORIGIN..."

# orders(hash) returns (status, ...); status 2 = Settled
for _ in $(seq 1 120); do
  STATUS=$(cast call "$ESCROW" "orders(bytes32)(uint8,address,uint32,address,address,uint256,uint256,uint256)" "$HASH" \
    --rpc-url "$ORIGIN_RPC" | head -1)
  if [ "$STATUS" = "2" ]; then echo "Settled ✅  ~$(( $(date +%s) - FILLED_AT ))s after the fill was confirmed"; exit 0; fi
  sleep 1
done
echo "Not settled after 2 minutes. Check the reactive contract on https://lasna.reactscan.net/ (debt? subscription?)"
exit 1
