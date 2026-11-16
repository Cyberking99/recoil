// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IntentEscrow } from "../src/origin/IntentEscrow.sol";
import { TestToken } from "../src/mocks/TestToken.sol";
import { BaseScript } from "./Base.s.sol";

/// @notice Step 3 (Ethereum Sepolia): IntentEscrow (funded for callback fees) + demo input token.
contract DeployOrigin is BaseScript {
    function run() external {
        _setUp(ORIGIN);
        address reactive = _readAddress(REACTIVE, "RecoilReactive");
        address proxy = vm.envAddress("SEPOLIA_CALLBACK_PROXY");
        uint256 grace = vm.envOr("SETTLEMENT_GRACE", uint256(600));
        uint256 feeBudget = vm.envOr("ESCROW_FEE_BUDGET", uint256(0.001 ether)); // Sepolia ETH for callbacks

        vm.startBroadcast(deployerKey);
        IntentEscrow escrow = new IntentEscrow{ value: feeBudget }(proxy, reactive, grace, deployer);
        TestToken weth = new TestToken("Test WETH", "tWETH", 18);
        vm.stopBroadcast();

        string memory obj = "origin";
        vm.serializeAddress(obj, "IntentEscrow", address(escrow));
        vm.serializeUint(obj, "startBlock", block.number);
        string memory json = vm.serializeAddress(obj, "TestWETH", address(weth));
        vm.writeJson(json, _path(ORIGIN));
    }
}
