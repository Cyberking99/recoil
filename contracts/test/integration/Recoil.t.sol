// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { IIntentEscrow } from "../../src/interfaces/IIntentEscrow.sol";
import { Intent } from "../../src/libraries/IntentLib.sol";
import { RecoilFixture } from "../utils/RecoilFixture.sol";

/// @notice open (origin) -> fill (dest) -> react (Reactive) -> settle (origin)
contract RecoilIntegrationTest is RecoilFixture {
    function test_fullFlow_settlesSolver() public {
        Intent memory intent = _intent();
        bytes32 h = _open(intent);
        assertEq(weth.balanceOf(address(escrow)), 1 ether);

        IReactive.LogRecord memory rec = _fill(intent, 2_600e6);
        assertEq(usdc.balanceOf(recipient), 2_600e6);

        _react(rec);
        assertEq(sys.callbackCount(), 1);
        assertEq(sys.lastCallback().chainId, ORIGIN);
        assertEq(sys.lastCallback().recipient, address(escrow));

        (bool ok,) = _deliverLastCallback();
        assertTrue(ok);
        assertEq(weth.balanceOf(solverRepay), 1 ether);
        assertEq(weth.balanceOf(address(escrow)), 0);
        (IIntentEscrow.Status status,,,,,,,) = escrow.orders(h);
        assertEq(uint8(status), uint8(IIntentEscrow.Status.Settled));
    }

    function test_replayedCallback_isRejectedNotPaidTwice() public {
        Intent memory intent = _intent();
        _open(intent);
        _react(_fill(intent, 2_500e6));
        _deliverLastCallback();
        _deliverLastCallback();
        assertEq(weth.balanceOf(solverRepay), 1 ether);
    }

    function test_lateFillWithinDeadline_stillSettlesBeforeRefundOpens() public {
        Intent memory intent = _intent();
        bytes32 h = _open(intent);

        vm.warp(intent.fillDeadline); // last valid second
        IReactive.LogRecord memory rec = _fill(intent, 2_500e6);

        // Refund is blocked during the grace window...
        vm.chainId(ORIGIN);
        vm.expectRevert(IIntentEscrow.NotRefundable.selector);
        escrow.refund(h);

        // ...so the settlement lands.
        _react(rec);
        (bool ok,) = _deliverLastCallback();
        assertTrue(ok);
        assertEq(weth.balanceOf(solverRepay), 1 ether);
    }
}
