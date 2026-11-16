// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test, Vm } from "forge-std/Test.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";

import { FillSettler } from "../../src/destination/FillSettler.sol";
import { IntentEscrow } from "../../src/origin/IntentEscrow.sol";
import { RecoilReactive } from "../../src/reactive/RecoilReactive.sol";
import { Intent, IntentLib } from "../../src/libraries/IntentLib.sol";
import { MockERC20, MockSystem } from "./Mocks.sol";

/// @notice Simulates all three chains inside one EVM by switching `block.chainid`.
abstract contract RecoilFixture is Test {
    using IntentLib for Intent;

    address internal constant SYSTEM_ADDR = 0x8888888888888888888888888888888888888888;
    uint256 internal constant ORIGIN = 11155111; // Sepolia
    uint256 internal constant DEST = 84532; // Base Sepolia
    uint256 internal constant GRACE = 1 hours;

    address internal proxy = makeAddr("callbackProxy");
    address internal owner = makeAddr("owner");
    address internal user = makeAddr("user");
    address internal solver = makeAddr("solver");
    address internal solverRepay = makeAddr("solverRepay");
    address internal recipient = makeAddr("recipient");

    MockSystem internal sys;
    MockERC20 internal weth; // origin input
    MockERC20 internal usdc; // destination output
    FillSettler internal settler;
    RecoilReactive internal reactive;
    IntentEscrow internal escrow;

    function setUp() public virtual {
        vm.etch(SYSTEM_ADDR, address(new MockSystem()).code);
        sys = MockSystem(payable(SYSTEM_ADDR));

        weth = new MockERC20("Wrapped Ether", "WETH");
        usdc = new MockERC20("USD Coin", "USDC");

        settler = new FillSettler();
        reactive = new RecoilReactive(owner);
        escrow = new IntentEscrow(proxy, address(reactive), GRACE, owner);

        vm.startPrank(owner);
        reactive.addSettler(DEST, address(settler));
        reactive.setEscrow(ORIGIN, address(escrow));
        vm.stopPrank();

        weth.mint(user, 10 ether);
        usdc.mint(solver, 1_000_000e6);
        vm.prank(user);
        weth.approve(address(escrow), type(uint256).max);
        vm.prank(solver);
        usdc.approve(address(settler), type(uint256).max);

        vm.chainId(ORIGIN);
    }

    function _intent() internal view returns (Intent memory) {
        return Intent({
            user: user,
            inputToken: address(weth),
            inputAmount: 1 ether,
            originChainId: ORIGIN,
            originEscrow: address(escrow),
            destChainId: DEST,
            destSettler: address(settler),
            outputToken: address(usdc),
            minOutput: 2_500e6,
            recipient: recipient,
            fillDeadline: uint32(block.timestamp + 10 minutes),
            nonce: 0
        });
    }

    function _open(Intent memory intent) internal returns (bytes32) {
        vm.chainId(ORIGIN);
        vm.prank(user);
        return escrow.open(intent);
    }

    /// @dev Fills on DEST and returns the Filled event as a Reactive LogRecord.
    function _fill(Intent memory intent, uint256 amountOut) internal returns (IReactive.LogRecord memory rec) {
        vm.chainId(DEST);
        vm.recordLogs();
        vm.prank(solver);
        settler.fill(intent, solverRepay, amountOut);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        Vm.Log memory l = logs[logs.length - 1];

        rec.chainId = DEST;
        rec.contractAddress = l.emitter;
        rec.topic0 = uint256(l.topics[0]);
        rec.topic1 = uint256(l.topics[1]);
        rec.topic2 = uint256(l.topics[2]);
        rec.topic3 = uint256(l.topics[3]);
        rec.data = l.data;
        rec.blockNumber = block.number;
        rec.opCode = 4;
    }

    /// @dev Delivers the reaction to RecoilReactive as the system contract would.
    function _react(IReactive.LogRecord memory rec) internal {
        vm.prank(SYSTEM_ADDR);
        reactive.react(rec);
    }

    /// @dev Delivers the last requested callback on ORIGIN, as the callback proxy would:
    ///      the first argument is overwritten with the requesting reactive contract's address.
    function _deliverLastCallback() internal returns (bool ok, bytes memory ret) {
        bytes memory payload = sys.lastCallback().payload;
        address target = sys.lastCallback().recipient;
        address sender = address(reactive);
        assembly {
            mstore(add(payload, 36), sender)
        }
        vm.chainId(ORIGIN);
        vm.prank(proxy); // must be immediately before the call it applies to
        (ok, ret) = target.call(payload);
    }
}
