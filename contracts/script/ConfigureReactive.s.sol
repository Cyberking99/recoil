// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { RecoilReactive } from "../src/reactive/RecoilReactive.sol";
import { BaseScript } from "./Base.s.sol";

/// @notice Run on Reactive Lasna. Registers every route chain's FillSettler (subscription) and IntentEscrow
///         (allowed callback target) with RecoilReactive. Idempotent: skips what is already registered.
contract ConfigureReactive is BaseScript {
    function run() external {
        _setUp(LASNA);
        RecoilReactive reactive = RecoilReactive(payable(_readAddress(LASNA, "RecoilReactive")));

        uint256[2] memory routeChains = [UNICHAIN, BASE];

        vm.startBroadcast(deployerKey);
        for (uint256 i = 0; i < routeChains.length; i++) {
            uint256 cid = routeChains[i];
            if (!vm.exists(_path(cid))) continue;
            ChainDeploy memory d = _load(cid);
            if (d.settler != address(0) && !reactive.isSettler(cid, d.settler)) reactive.addSettler(cid, d.settler);
            if (d.escrow != address(0) && reactive.escrowOf(cid) != d.escrow) reactive.setEscrow(cid, d.escrow);
        }
        vm.stopBroadcast();
    }
}
