// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { Intent } from "../../src/libraries/IntentLib.sol";
import { RecoilFixture } from "../utils/RecoilFixture.sol";

contract AdminTest is RecoilFixture {
    function test_callbackGasLimit_defaultCoversProxyOverhead() public view {
        // Sepolia proxy withholds 150k + 50k; settle() needs ~190k there.
        assertGe(reactive.callbackGasLimit(), 200_000 + 190_000);
    }

    function test_setCallbackGasLimit_onlyOwner_andUsed() public {
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        reactive.setCallbackGasLimit(1);

        vm.prank(owner);
        reactive.setCallbackGasLimit(1_234_567);

        Intent memory intent = _intent();
        _open(intent);
        _react(_fill(intent, 2_500e6));
        assertEq(sys.lastCallback().gasLimit, 1_234_567);
    }

    function test_withdrawFees_onlyOwner_nativeOnly() public {
        vm.deal(address(escrow), 1 ether);
        _open(_intent()); // 1 WETH escrowed

        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        escrow.withdrawFees(payable(address(this)), 1 ether);

        vm.prank(owner);
        escrow.withdrawFees(payable(owner), 1 ether);
        assertEq(owner.balance, 1 ether);
        assertEq(weth.balanceOf(address(escrow)), 1 ether); // deposits untouched
    }
}
