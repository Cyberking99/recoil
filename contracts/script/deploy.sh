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

run() { # run <script> <rpc> [extra flags...]
  local script=$1 rpc=$2; shift 2
  echo "==> $script"
  forge script "$script" --rpc-url "$rpc" --broadcast --slow "$@"
}

mkdir -p ../shared/deployments

# shellcheck disable=SC2086
run script/1_DeployDestination.s.sol:DeployDestination "$BASE_SEPOLIA_RPC_URL"
# shellcheck disable=SC2086
run script/2_DeployReactive.s.sol:DeployReactive       "$LASNA_RPC_URL" $LASNA_FORGE_FLAGS
run script/3_DeployOrigin.s.sol:DeployOrigin           "$SEPOLIA_RPC_URL"
# shellcheck disable=SC2086
run script/4_ConfigureReactive.s.sol:ConfigureReactive "$LASNA_RPC_URL" $LASNA_FORGE_FLAGS

echo
echo "Deployed:"
for f in ../shared/deployments/{84532,5318007,11155111}.json; do echo "$f"; cat "$f"; echo; done
