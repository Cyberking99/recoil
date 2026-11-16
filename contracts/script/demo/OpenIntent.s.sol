// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IntentEscrow } from "../../src/origin/IntentEscrow.sol";
import { TestToken } from "../../src/mocks/TestToken.sol";
import { Intent } from "../../src/libraries/IntentLib.sol";
import { DemoBase } from "./DemoBase.s.sol";

/// @notice Demo (Sepolia): lock 1 tWETH, ask for >= 2,500 tUSDC on Base Sepolia.
contract OpenIntent is DemoBase {
    function run() external {
        _setUp(ORIGIN);
        IntentEscrow escrow = IntentEscrow(payable(_readAddress(ORIGIN, "IntentEscrow")));
        TestToken weth = TestToken(_readAddress(ORIGIN, "TestWETH"));

        Intent memory intent = Intent({
            user: deployer,
            inputToken: address(weth),
            inputAmount: 1 ether,
            originChainId: ORIGIN,
            originEscrow: address(escrow),
            destChainId: DEST,
            destSettler: _readAddress(DEST, "FillSettler"),
            outputToken: _readAddress(DEST, "TestUSDC"),
            minOutput: 2_500e6,
            recipient: vm.envOr("RECIPIENT", deployer),
            fillDeadline: uint32(block.timestamp + vm.envOr("FILL_WINDOW", uint256(15 minutes))),
            nonce: block.timestamp
        });

        vm.startBroadcast(deployerKey);
        weth.mint(deployer, intent.inputAmount);
        weth.approve(address(escrow), intent.inputAmount);
        bytes32 h = escrow.open(intent);
        vm.stopBroadcast();

        _saveIntent(intent, h);
    }
}
