// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IFillSettler } from "../../src/interfaces/IFillSettler.sol";
import { Intent, IntentLib } from "../../src/libraries/IntentLib.sol";
import { RecoilFixture } from "../utils/RecoilFixture.sol";

contract FillSettlerTest is RecoilFixture {
    using IntentLib for Intent;

    function setUp() public override {
        super.setUp();
        vm.chainId(DEST);
    }

    function test_fill_erc20_deliversAndEmits() public {
        Intent memory intent = _intent();
        vm.expectEmit(address(settler));
        emit IFillSettler.Filled(intent.hash(), ORIGIN, solver, address(escrow), solverRepay, 2_500e6);
        vm.prank(solver);
        settler.fill(intent, solverRepay, 2_500e6);

        assertEq(usdc.balanceOf(recipient), 2_500e6);
        assertEq(settler.filledBy(intent.hash()), solver);
    }

    function test_fill_native() public {
        Intent memory intent = _intent();
        intent.outputToken = address(0);
        intent.minOutput = 0.5 ether;
        vm.deal(solver, 1 ether);
        vm.prank(solver);
        settler.fill{ value: 0.5 ether }(intent, solverRepay, 0.5 ether);
        assertEq(recipient.balance, 0.5 ether);
    }

    function test_fill_native_revertsOnWrongValue() public {
        Intent memory intent = _intent();
        intent.outputToken = address(0);
        vm.deal(solver, 1 ether);
        vm.prank(solver);
        vm.expectRevert(IFillSettler.BadNativeValue.selector);
        settler.fill{ value: 1 }(intent, solverRepay, 2_500e6);
    }

    function test_fill_revertsOnSecondFill() public {
        Intent memory intent = _intent();
        vm.prank(solver);
        settler.fill(intent, solverRepay, 2_500e6);
        vm.prank(solver);
        vm.expectRevert(IFillSettler.AlreadyFilled.selector);
        settler.fill(intent, solverRepay, 2_500e6);
    }

    function test_fill_revertsAfterDeadline() public {
        Intent memory intent = _intent();
        vm.warp(uint256(intent.fillDeadline) + 1);
        vm.prank(solver);
        vm.expectRevert(IFillSettler.FillDeadlinePassed.selector);
        settler.fill(intent, solverRepay, 2_500e6);
    }

    function test_fill_revertsOnWrongChain() public {
        vm.chainId(1301);
        vm.prank(solver);
        vm.expectRevert(IFillSettler.WrongDestination.selector);
        settler.fill(_intent(), solverRepay, 2_500e6);
    }

    function test_fill_revertsOnInsufficientOutput() public {
        vm.prank(solver);
        vm.expectRevert(IFillSettler.InsufficientOutput.selector);
        settler.fill(_intent(), solverRepay, 2_499e6);
    }

    function test_fill_revertsOnZeroRepay() public {
        vm.prank(solver);
        vm.expectRevert(IFillSettler.InvalidRepayTo.selector);
        settler.fill(_intent(), address(0), 2_500e6);
    }
}
