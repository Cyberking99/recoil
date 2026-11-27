#!/usr/bin/env bash
# Verifies the deployed contracts: Uniscan + Basescan (Etherscan v2, needs ETHERSCAN_API_KEY) and Lasna (Sourcify).
# Addresses come from shared/deployments. Usage (from contracts/): ./script/verify.sh
# Etherscan's queue can sit at "Pending in queue" for minutes; re-running is safe ("already verified").
set -uo pipefail
cd "$(dirname "$0")/.."
set -a; source ../.env; set +a

dep() { jq -r ".$2 // empty" "../shared/deployments/$1.json"; }
REACTIVE=$(dep 5318007 RecoilReactive)
OWNER=$(cast wallet address --private-key "$PRIVATE_KEY")
weth=$(cast abi-encode "constructor(string,string,uint8)" "Test WETH" tWETH 18)
usdc=$(cast abi-encode "constructor(string,string,uint8)" "Test USDC" tUSDC 6)

v() { # chain address contract [constructor-args]
  echo "==> chain $1 $3 $2"
  forge verify-contract "$2" "$3" --chain "$1" ${4:+--constructor-args "$4"} --watch --retries 20 --delay 15 2>&1 \
    | sed "s/${ETHERSCAN_API_KEY:-<none>}/<key>/g" | grep -E "Response|Details|already verified|successfully|Error" | tail -3
}

for spec in "1301:0x775c9B990ADe401060B78D0e98684eEf8d2466C1" "84532:0x476F44b11F5C942c58f4c8E3d0300E5710743585"; do
  id=${spec%%:*}; proxy=${spec#*:}
  esc=$(cast abi-encode "constructor(address,address,uint256,address)" "$proxy" "$REACTIVE" "${SETTLEMENT_GRACE:-600}" "$OWNER")
  v "$id" "$(dep "$id" TestWETH)" src/mocks/TestToken.sol:TestToken "$weth"
  v "$id" "$(dep "$id" TestUSDC)" src/mocks/TestToken.sol:TestToken "$usdc"
  v "$id" "$(dep "$id" IntentEscrow)" src/origin/IntentEscrow.sol:IntentEscrow "$esc"
  v "$id" "$(dep "$id" FillSettler)" src/destination/FillSettler.sol:FillSettler
done

echo "==> Lasna RecoilReactive $REACTIVE (Sourcify)"
forge verify-contract "$REACTIVE" src/reactive/RecoilReactive.sol:RecoilReactive --verifier sourcify --chain-id 5318007 \
  --constructor-args "$(cast abi-encode "constructor(address)" "$OWNER")" --watch 2>&1 | tail -2
