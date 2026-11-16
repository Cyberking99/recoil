#!/usr/bin/env bash
# Deploys / extends Recoil's routes: Unichain Sepolia <-> Base Sepolia, settled by one RecoilReactive on Lasna.
#   Usage (from contracts/):  ./script/deploy.sh
#     CHAINS="base unichain"   which route chains to deploy on (default: both)
#     DEPLOY_REACTIVE=1        also deploy a fresh RecoilReactive first (otherwise reuse shared/deployments/5318007.json)
# Idempotent: contracts already in shared/deployments/<chainId>.json are kept.
set -euo pipefail
cd "$(dirname "$0")/.."

set -a
# shellcheck disable=SC1091
source ../.env
set +a

: "${PRIVATE_KEY:?set PRIVATE_KEY in .env}"
: "${BASE_SEPOLIA_RPC_URL:?}" "${LASNA_RPC_URL:?}"
UNICHAIN_SEPOLIA_RPC_URL=${UNICHAIN_SEPOLIA_RPC_URL:-https://sepolia.unichain.org}
CHAINS=${CHAINS:-base unichain}

# Extra forge flags per network. Testnets reprice storage/creation beyond forge's local simulation,
# so scale gas estimates; gas is near-free on these testnets.
LASNA_FORGE_FLAGS=${LASNA_FORGE_FLAGS:-}
BASE_FORGE_FLAGS=${BASE_FORGE_FLAGS:---gas-estimate-multiplier 200}
UNICHAIN_FORGE_FLAGS=${UNICHAIN_FORGE_FLAGS:---gas-estimate-multiplier 200}

run() { # run <script> <rpc> [extra flags...]   (never echo the RPC URL: it may contain an API key)
  local script=$1 rpc=$2; shift 2
  echo "==> $script @ chain $(cast chain-id --rpc-url "$rpc")"
  forge script "$script" --rpc-url "$rpc" --broadcast --slow "$@"
}

mkdir -p ../shared/deployments

if [ "${DEPLOY_REACTIVE:-0}" = "1" ]; then
  # shellcheck disable=SC2086
  run script/DeployReactive.s.sol:DeployReactive "$LASNA_RPC_URL" $LASNA_FORGE_FLAGS
fi

for c in $CHAINS; do
  case "$c" in
    # shellcheck disable=SC2086
    base) run script/DeployChain.s.sol:DeployChain "$BASE_SEPOLIA_RPC_URL" $BASE_FORGE_FLAGS ;;
    # shellcheck disable=SC2086
    unichain) run script/DeployChain.s.sol:DeployChain "$UNICHAIN_SEPOLIA_RPC_URL" $UNICHAIN_FORGE_FLAGS ;;
    *) echo "unknown chain '$c' (use base, unichain)"; exit 1 ;;
  esac
done

# shellcheck disable=SC2086
run script/ConfigureReactive.s.sol:ConfigureReactive "$LASNA_RPC_URL" $LASNA_FORGE_FLAGS

echo
echo "Deployments:"
for f in ../shared/deployments/{1301,84532,5318007}.json; do [ -f "$f" ] && { echo "$f"; cat "$f"; echo; }; done
