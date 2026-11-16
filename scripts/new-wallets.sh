#!/usr/bin/env bash
# Generates fresh TESTNET-ONLY wallets (deployer + solver) and stores their keys in .env.
# Private keys are written to .env only (gitignored, chmod 600) and never printed.
#   Usage (from recoil/):  ./scripts/new-wallets.sh
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE=.env
[ -f "$ENV_FILE" ] || cp .env.example "$ENV_FILE"
chmod 600 "$ENV_FILE"

git check-ignore -q "$ENV_FILE" || { echo "Refusing: $ENV_FILE is not gitignored"; exit 1; }

# set_key NAME VALUE — replaces "NAME=" or "# NAME=" lines, refuses to overwrite an existing value
set_key() {
  local name=$1 value=$2
  if grep -qE "^${name}=.+" "$ENV_FILE"; then
    echo "Refusing: ${name} already set in ${ENV_FILE}. Remove it first if you really want a new one."
    exit 1
  fi
  if grep -qE "^#? *${name}=" "$ENV_FILE"; then
    sed -i -E "s|^#? *${name}=.*|${name}=${value}|" "$ENV_FILE"
  else
    echo "${name}=${value}" >> "$ENV_FILE"
  fi
}

new_wallet() { cast wallet new --json | jq -r '.[0] | "\(.address) \(.private_key)"'; }

read -r DEPLOYER_ADDR DEPLOYER_KEY < <(new_wallet)
read -r SOLVER_ADDR SOLVER_KEY < <(new_wallet)

set_key PRIVATE_KEY "$DEPLOYER_KEY"
set_key SOLVER_PRIVATE_KEY "$SOLVER_KEY"
unset DEPLOYER_KEY SOLVER_KEY

cat <<EOF
Created two testnet wallets (keys saved to $ENV_FILE only):

  Deployer / user : $DEPLOYER_ADDR
  Solver          : $SOLVER_ADDR

Fund them:
  Deployer: Sepolia ETH + Base Sepolia ETH (+ Sepolia ETH to swap for lREACT at the Reactive faucet)
  Solver:   a little Base Sepolia ETH for gas
EOF
