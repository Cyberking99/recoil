// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { AbstractCallback } from "@reactive/src/base/AbstractCallback.sol";
import { AbstractPayer } from "@reactive/src/base/AbstractPayer.sol";
import { IIntentEscrow } from "../../src/interfaces/IIntentEscrow.sol";
import { Intent, IntentLib } from "../../src/libraries/IntentLib.sol";
import { RecoilFixture } from "../utils/RecoilFixture.sol";

contract IntentEscrowTest is RecoilFixture {
    using IntentLib for Intent;

    function _settleAsProxy(address rvmId, bytes32 h, uint256 chainId, address settler_, uint256 amountOut) internal {
        vm.prank(proxy);
        escrow.settle(rvmId, h, chainId, settler_, solverRepay, amountOut);
    }

    // ---------------- open ----------------

    function test_open_locksFunds() public {
        Intent memory intent = _intent();
        bytes32 h = _open(intent);
        assertEq(h, intent.hash());
        assertEq(weth.balanceOf(address(escrow)), 1 ether);
    }

    function test_open_revertsIfNotUser() public {
        vm.expectRevert(IIntentEscrow.InvalidIntent.selector);
        escrow.open(_intent());
    }

    function test_open_revertsOnWrongOriginChain() public {
        Intent memory intent = _intent();
        intent.originChainId = 1;
        vm.prank(user);
        vm.expectRevert(IIntentEscrow.InvalidIntent.selector);
        escrow.open(intent);
    }

    function test_open_revertsOnExpiredDeadline() public {
        Intent memory intent = _intent();
        intent.fillDeadline = uint32(block.timestamp);
        vm.prank(user);
        vm.expectRevert(IIntentEscrow.InvalidIntent.selector);
        escrow.open(intent);
    }

    function test_open_revertsOnDuplicate() public {
        Intent memory intent = _intent();
        _open(intent);
        vm.prank(user);
        vm.expectRevert(IIntentEscrow.AlreadyExists.selector);
        escrow.open(intent);
    }

    // ---------------- settle auth ----------------

    function test_settle_revertsIfNotProxy() public {
        bytes32 h = _open(_intent());
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(this), proxy));
        escrow.settle(address(reactive), h, DEST, address(settler), solverRepay, 2_500e6);
    }

    function test_settle_revertsIfWrongReactiveSender() public {
        bytes32 h = _open(_intent());
        address fake = makeAddr("fakeReactive");
        vm.expectRevert(
            abi.encodeWithSelector(AbstractCallback.CallbackNotAuthorized.selector, fake, address(reactive))
        );
        _settleAsProxy(fake, h, DEST, address(settler), 2_500e6);
    }

    // ---------------- settle validation ----------------

    function test_settle_paysSolver() public {
        bytes32 h = _open(_intent());
        vm.expectEmit(address(escrow));
        emit IIntentEscrow.IntentSettled(h, solverRepay, 2_500e6);
        _settleAsProxy(address(reactive), h, DEST, address(settler), 2_500e6);
        assertEq(weth.balanceOf(solverRepay), 1 ether);
    }

    function test_settle_rejectsUnknownIntent() public {
        vm.expectEmit(address(escrow));
        emit IIntentEscrow.SettlementRejected(bytes32(uint256(1)), IIntentEscrow.RejectReason.NotOpen);
        _settleAsProxy(address(reactive), bytes32(uint256(1)), DEST, address(settler), 2_500e6);
    }

    function test_settle_rejectsWrongChain() public {
        bytes32 h = _open(_intent());
        vm.expectEmit(address(escrow));
        emit IIntentEscrow.SettlementRejected(h, IIntentEscrow.RejectReason.WrongFillChain);
        _settleAsProxy(address(reactive), h, 1301, address(settler), 2_500e6);
        assertEq(weth.balanceOf(solverRepay), 0);
    }

    function test_settle_rejectsWrongSettler() public {
        bytes32 h = _open(_intent());
        vm.expectEmit(address(escrow));
        emit IIntentEscrow.SettlementRejected(h, IIntentEscrow.RejectReason.WrongSettler);
        _settleAsProxy(address(reactive), h, DEST, makeAddr("evilSettler"), 2_500e6);
    }

    function test_settle_rejectsInsufficientOutput() public {
        bytes32 h = _open(_intent());
        vm.expectEmit(address(escrow));
        emit IIntentEscrow.SettlementRejected(h, IIntentEscrow.RejectReason.InsufficientOutput);
        _settleAsProxy(address(reactive), h, DEST, address(settler), 2_499e6);
    }

    // ---------------- refund ----------------

    function test_refund_revertsDuringGrace() public {
        Intent memory intent = _intent();
        bytes32 h = _open(intent);
        vm.warp(uint256(intent.fillDeadline) + GRACE);
        vm.expectRevert(IIntentEscrow.NotRefundable.selector);
        escrow.refund(h);
    }

    function test_refund_afterGrace_anyoneCanTrigger() public {
        Intent memory intent = _intent();
        bytes32 h = _open(intent);
        vm.warp(uint256(intent.fillDeadline) + GRACE + 1);
        vm.prank(makeAddr("keeper"));
        escrow.refund(h);
        assertEq(weth.balanceOf(user), 10 ether);
    }

    function test_settle_afterRefund_isRejected() public {
        Intent memory intent = _intent();
        bytes32 h = _open(intent);
        vm.warp(uint256(intent.fillDeadline) + GRACE + 1);
        escrow.refund(h);

        vm.expectEmit(address(escrow));
        emit IIntentEscrow.SettlementRejected(h, IIntentEscrow.RejectReason.NotOpen);
        _settleAsProxy(address(reactive), h, DEST, address(settler), 2_500e6);
        assertEq(weth.balanceOf(solverRepay), 0);
    }

    function test_refund_afterSettle_reverts() public {
        Intent memory intent = _intent();
        bytes32 h = _open(intent);
        _settleAsProxy(address(reactive), h, DEST, address(settler), 2_500e6);
        vm.warp(uint256(intent.fillDeadline) + GRACE + 1);
        vm.expectRevert(IIntentEscrow.NotRefundable.selector);
        escrow.refund(h);
    }
}
