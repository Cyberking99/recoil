#!/usr/bin/env bash
# Deploys Recoil across all three testnets in dependency order.
#   Usage (from contracts/):  ./script/deploy.sh
# Requires ../.env (see ../.env.example). Addresses land in ../shared/deployments/<chainId>.json
set -euo pipefail
cd "$(dirname "$0")/.."

set -a
# shellcheck disable=SC1091
source ../.env
set +a

: "${PRIVATE_KEY:?set PRIVATE_KEY in .env}"
: "${SEPOLIA_RPC_URL:?}" "${BASE_SEPOLIA_RPC_URL:?}" "${LASNA_RPC_URL:?}" "${SEPOLIA_CALLBACK_PROXY:?}"

# Extra flags per network, e.g. LASNA_FORGE_FLAGS="--legacy" if Lasna rejects EIP-1559 txs.
LASNA_FORGE_FLAGS=${LASNA_FORGE_FLAGS:-}
# Sepolia charges far more for contract creation / storage than forge's local simulation models
# (node estimate ~7x forge's), so scale the estimate. Gas is near-free on Sepolia.
SEPOLIA_FORGE_FLAGS=${SEPOLIA_FORGE_FLAGS:---gas-estimate-multiplier 1000}
# Resume from a later step after a failure, e.g. FROM_STEP=3 ./script/deploy.sh
FROM_STEP=${FROM_STEP:-1}

run() { # run <script> <rpc> [extra flags...]
  local script=$1 rpc=$2; shift 2
  echo "==> $script"
  forge script "$script" --rpc-url "$rpc" --broadcast --slow "$@"
}

mkdir -p ../shared/deployments

# shellcheck disable=SC2086
if [ "$FROM_STEP" -le 1 ]; then run script/1_DeployDestination.s.sol:DeployDestination "$BASE_SEPOLIA_RPC_URL"; fi
# shellcheck disable=SC2086
if [ "$FROM_STEP" -le 2 ]; then run script/2_DeployReactive.s.sol:DeployReactive "$LASNA_RPC_URL" $LASNA_FORGE_FLAGS; fi
# shellcheck disable=SC2086
if [ "$FROM_STEP" -le 3 ]; then run script/3_DeployOrigin.s.sol:DeployOrigin "$SEPOLIA_RPC_URL" $SEPOLIA_FORGE_FLAGS; fi
# shellcheck disable=SC2086
if [ "$FROM_STEP" -le 4 ]; then run script/4_ConfigureReactive.s.sol:ConfigureReactive "$LASNA_RPC_URL" $LASNA_FORGE_FLAGS; fi

echo
echo "Deployed:"
for f in ../shared/deployments/{84532,5318007,11155111}.json; do echo "$f"; cat "$f"; echo; done
