// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { FillSettler } from "../src/destination/FillSettler.sol";
import { TestToken } from "../src/mocks/TestToken.sol";
import { BaseScript } from "./Base.s.sol";

/// @notice Step 1 (Base Sepolia): FillSettler + demo output token.
contract DeployDestination is BaseScript {
    function run() external {
        _setUp(DEST);

        vm.startBroadcast(deployerKey);
        FillSettler settler = new FillSettler();
        TestToken usdc = new TestToken("Test USDC", "tUSDC", 6);
        vm.stopBroadcast();

        string memory obj = "dest";
        vm.serializeAddress(obj, "FillSettler", address(settler));
        vm.serializeUint(obj, "startBlock", block.number);
        string memory json = vm.serializeAddress(obj, "TestUSDC", address(usdc));
        vm.writeJson(json, _path(DEST));
    }
}
