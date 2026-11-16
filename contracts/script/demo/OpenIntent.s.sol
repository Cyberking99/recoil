// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IntentEscrow } from "../../src/origin/IntentEscrow.sol";
import { TestToken } from "../../src/mocks/TestToken.sol";
import { Intent } from "../../src/libraries/IntentLib.sol";
import { DemoBase } from "./DemoBase.s.sol";

/// @notice Demo (run on the ORIGIN chain): lock 1 tWETH, ask for >= 2,500 tUSDC on the destination chain.
///         Destination defaults to the other route chain (Unichain Sepolia <-> Base Sepolia); override with DEST_CHAIN_ID.
contract OpenIntent is DemoBase {
    function run() external {
        require(block.chainid == UNICHAIN || block.chainid == BASE, "open on Unichain Sepolia or Base Sepolia");
        _init();
        uint256 dest = vm.envOr("DEST_CHAIN_ID", block.chainid == UNICHAIN ? BASE : UNICHAIN);

        ChainDeploy memory o = _load(block.chainid);
        ChainDeploy memory d = _load(dest);
        require(o.escrow != address(0) && d.settler != address(0), "route not deployed");

        Intent memory intent = Intent({
            user: deployer,
            inputToken: o.weth,
            inputAmount: 1 ether,
            originChainId: block.chainid,
            originEscrow: o.escrow,
            destChainId: dest,
            destSettler: d.settler,
            outputToken: d.usdc,
            minOutput: 2_500e6,
            recipient: vm.envOr("RECIPIENT", deployer),
            // timestamps, not block counts (Base Sepolia makes 200ms blocks)
            fillDeadline: uint32(block.timestamp + vm.envOr("FILL_WINDOW", uint256(15 minutes))),
            nonce: block.timestamp
        });

        vm.startBroadcast(deployerKey);
        TestToken(o.weth).mint(deployer, intent.inputAmount);
        TestToken(o.weth).approve(o.escrow, intent.inputAmount);
        bytes32 h = IntentEscrow(payable(o.escrow)).open(intent);
        vm.stopBroadcast();

        _saveIntent(intent, h);
    }
}
