// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { FillSettler } from "../../src/destination/FillSettler.sol";
import { TestToken } from "../../src/mocks/TestToken.sol";
import { Intent } from "../../src/libraries/IntentLib.sol";
import { DemoBase } from "./DemoBase.s.sol";

/// @notice Demo (run on the DESTINATION chain): act as the solver and fill the last opened intent.
///         Uses SOLVER_PRIVATE_KEY if set, otherwise the deployer key.
contract FillIntent is DemoBase {
    function run() external {
        (Intent memory intent,) = _loadIntent();
        _setUp(intent.destChainId);
        uint256 solverKey = vm.envOr("SOLVER_PRIVATE_KEY", deployerKey);
        address solver = vm.addr(solverKey);

        FillSettler settler = FillSettler(intent.destSettler);
        TestToken usdc = TestToken(intent.outputToken);
        uint256 amountOut = intent.minOutput;

        vm.startBroadcast(solverKey);
        usdc.mint(solver, amountOut);
        usdc.approve(address(settler), amountOut);
        settler.fill(intent, solver, amountOut);
        vm.stopBroadcast();
    }
}
