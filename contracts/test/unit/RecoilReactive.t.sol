// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { AbstractPayer } from "@reactive/src/base/AbstractPayer.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { IFillSettler } from "../../src/interfaces/IFillSettler.sol";
import { IIntentEscrow } from "../../src/interfaces/IIntentEscrow.sol";
import { Intent, IntentLib } from "../../src/libraries/IntentLib.sol";
import { RecoilReactive } from "../../src/reactive/RecoilReactive.sol";
import { RecoilFixture } from "../utils/RecoilFixture.sol";

contract RecoilReactiveTest is RecoilFixture {
    using IntentLib for Intent;

    function test_topicMatchesFilledEvent() public view {
        assertEq(reactive.FILLED_TOPIC_0(), uint256(IFillSettler.Filled.selector));
    }

    function test_addSettler_subscribes() public view {
        assertEq(sys.subCount(), 1);
        (uint256 chainId, address c, uint256 topic0) = sys.subs(0);
        assertEq(chainId, DEST);
        assertEq(c, address(settler));
        assertEq(topic0, reactive.FILLED_TOPIC_0());
    }

    function test_addSettler_onlyOwner() public {
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        reactive.addSettler(1301, address(1));
    }

    function test_addSettler_revertsOnDuplicate() public {
        vm.prank(owner);
        vm.expectRevert(RecoilReactive.SettlerAlreadyAdded.selector);
        reactive.addSettler(DEST, address(settler));
    }

    function test_removeSettler_unsubscribes() public {
        vm.prank(owner);
        reactive.removeSettler(DEST, address(settler));
        assertEq(sys.unsubscribeCount(), 1);
        assertFalse(reactive.isSettler(DEST, address(settler)));
    }

    function test_react_onlySystem() public {
        IReactive.LogRecord memory rec;
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(this), SYSTEM_ADDR));
        reactive.react(rec);
    }

    function test_react_requestsCorrectCallback() public {
        Intent memory intent = _intent();
        IReactive.LogRecord memory rec = _fill(intent, 2_500e6);
        _react(rec);

        assertEq(sys.callbackCount(), 1);
        assertEq(sys.lastCallback().chainId, ORIGIN);
        assertEq(sys.lastCallback().recipient, address(escrow));
        assertEq(sys.lastCallback().gasLimit, reactive.CALLBACK_GAS_LIMIT());
        assertEq(
            sys.lastCallback().payload,
            abi.encodeCall(
                IIntentEscrow.settle, (address(0), intent.hash(), DEST, address(settler), solverRepay, 2_500e6)
            )
        );
    }

    function test_react_ignoresUnregisteredSettler() public {
        IReactive.LogRecord memory rec = _fill(_intent(), 2_500e6);
        rec.contractAddress = makeAddr("otherSettler");
        _react(rec);
        assertEq(sys.callbackCount(), 0);
    }

    function test_react_ignoresWrongChain() public {
        IReactive.LogRecord memory rec = _fill(_intent(), 2_500e6);
        rec.chainId = 1301;
        _react(rec);
        assertEq(sys.callbackCount(), 0);
    }

    function test_react_ignoresUnknownEscrow() public {
        Intent memory intent = _intent();
        intent.originEscrow = makeAddr("evilEscrow");
        IReactive.LogRecord memory rec = _fill(intent, 2_500e6);
        _react(rec);
        assertEq(sys.callbackCount(), 0);
    }

    function test_react_ignoresOtherEvents() public {
        IReactive.LogRecord memory rec = _fill(_intent(), 2_500e6);
        rec.topic0 = uint256(keccak256("Transfer(address,address,uint256)"));
        _react(rec);
        assertEq(sys.callbackCount(), 0);
    }

    function test_withdraw_onlyOwner() public {
        vm.deal(address(reactive), 1 ether);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        reactive.withdraw(payable(address(this)), 1 ether);

        vm.prank(owner);
        reactive.withdraw(payable(owner), 1 ether);
        assertEq(owner.balance, 1 ether);
    }
}
