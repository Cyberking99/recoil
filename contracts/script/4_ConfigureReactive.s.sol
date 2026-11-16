// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { RecoilReactive } from "../src/reactive/RecoilReactive.sol";
import { BaseScript } from "./Base.s.sol";

/// @notice Step 4 (Reactive Lasna): allow settlements to the Sepolia IntentEscrow.
contract ConfigureReactive is BaseScript {
    function run() external {
        _setUp(REACTIVE);
        RecoilReactive reactive = RecoilReactive(payable(_readAddress(REACTIVE, "RecoilReactive")));
        address escrow = _readAddress(ORIGIN, "IntentEscrow");

        vm.startBroadcast(deployerKey);
        reactive.setEscrow(ORIGIN, escrow);
        vm.stopBroadcast();
    }
}
