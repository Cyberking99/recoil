// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { RecoilReactive } from "../src/reactive/RecoilReactive.sol";
import { BaseScript } from "./Base.s.sol";

/// @notice Fresh setups only (Reactive Lasna): deploys RecoilReactive funded with lREACT.
///         Chains are registered afterwards by ConfigureReactive.
contract DeployReactive is BaseScript {
    function run() external {
        _setUp(LASNA);
        uint256 funding = vm.envOr("REACTIVE_FUNDING", uint256(1 ether)); // in lREACT

        vm.startBroadcast(deployerKey);
        RecoilReactive reactive = new RecoilReactive{ value: funding }(deployer);
        vm.stopBroadcast();

        vm.serializeUint("reactive", "startBlock", block.number);
        string memory json = vm.serializeAddress("reactive", "RecoilReactive", address(reactive));
        vm.writeJson(json, _path(LASNA));
    }
}
