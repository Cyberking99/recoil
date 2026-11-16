// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { RecoilReactive } from "../src/reactive/RecoilReactive.sol";
import { BaseScript } from "./Base.s.sol";

/// @notice Step 2 (Reactive Lasna): RecoilReactive, funded with lREACT, subscribed to the FillSettler.
contract DeployReactive is BaseScript {
    function run() external {
        _setUp(REACTIVE);
        address settler = _readAddress(DEST, "FillSettler");
        uint256 funding = vm.envOr("REACTIVE_FUNDING", uint256(1 ether)); // in lREACT

        vm.startBroadcast(deployerKey);
        RecoilReactive reactive = new RecoilReactive{ value: funding }(deployer);
        reactive.addSettler(DEST, settler);
        vm.stopBroadcast();

        vm.serializeUint("reactive", "startBlock", block.number);
        string memory json = vm.serializeAddress("reactive", "RecoilReactive", address(reactive));
        vm.writeJson(json, _path(REACTIVE));
    }
}
