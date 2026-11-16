#!/usr/bin/env bash
# Runs one intent end to end on testnets: open (Sepolia) -> fill (Base Sepolia) -> wait for settlement.
#   Usage (from contracts/):  ./script/demo.sh
set -euo pipefail
cd "$(dirname "$0")/.."

set -a
# shellcheck disable=SC1091
source ../.env
set +a

SEPOLIA_FORGE_FLAGS=${SEPOLIA_FORGE_FLAGS:---gas-estimate-multiplier 1000}

echo "==> Open intent on Sepolia"
# shellcheck disable=SC2086
forge script script/demo/OpenIntent.s.sol:OpenIntent --rpc-url "$SEPOLIA_RPC_URL" --broadcast --slow $SEPOLIA_FORGE_FLAGS
if [ "${OPEN_ONLY:-0}" = "1" ]; then
  echo "Opened $(jq -r .hash ../shared/deployments/last-intent.json). Leaving the fill to the solver bot."
  exit 0
fi

echo "==> Fill on Base Sepolia"
forge script script/demo/FillIntent.s.sol:FillIntent --rpc-url "$BASE_SEPOLIA_RPC_URL" --broadcast --slow
FILLED_AT=$(date +%s)

HASH=$(jq -r .hash ../shared/deployments/last-intent.json)
ESCROW=$(jq -r .IntentEscrow ../shared/deployments/11155111.json)
echo "Waiting for Reactive to settle intent $HASH on Sepolia..."

# orders(hash) returns (status, ...); status 2 = Settled
for _ in $(seq 1 60); do
  STATUS=$(cast call "$ESCROW" "orders(bytes32)(uint8,address,uint32,address,address,uint256,uint256,uint256)" "$HASH" \
    --rpc-url "$SEPOLIA_RPC_URL" | head -1)
  if [ "$STATUS" = "2" ]; then echo "Settled ✅  ~$(( $(date +%s) - FILLED_AT ))s after the fill was confirmed"; exit 0; fi
  sleep 5
done
echo "Not settled after 5 minutes. Check the reactive contract on https://lasna.reactscan.net/ (debt? subscription?)"
exit 1
