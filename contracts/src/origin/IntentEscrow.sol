// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { ReentrancyGuard } from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { AbstractCallback } from "@reactive/src/base/AbstractCallback.sol";
import { IPayable } from "@reactive/src/interfaces/IPayable.sol";

import { IIntentEscrow } from "../interfaces/IIntentEscrow.sol";
import { Intent, IntentLib } from "../libraries/IntentLib.sol";

/// @title IntentEscrow (origin chain)
/// @notice Locks a user's input tokens until RecoilReactive reports a valid fill (pay the solver)
///         or the intent expires (refund the user).
/// @dev ERC-20 inputs only, on purpose: the callback proxy charges fees via `pay()`, which draws on this
///      contract's native balance. Keeping user funds out of the native balance means fees can never
///      eat into escrowed deposits. The native balance is the callback fee budget.
///      The owner can only withdraw that native fee budget, never escrowed ERC-20 deposits.
contract IntentEscrow is IIntentEscrow, AbstractCallback, ReentrancyGuard, Ownable {
    using SafeERC20 for IERC20;
    using IntentLib for Intent;

    struct Order {
        Status status;
        address user;
        uint32 fillDeadline;
        address inputToken;
        address destSettler;
        uint256 inputAmount;
        uint256 destChainId;
        uint256 minOutput;
    }

    /// @notice Extra time after `fillDeadline` before refunds open. Must comfortably exceed
    ///         fill -> react -> callback latency, so a last-second fill can still settle.
    uint256 public immutable SETTLEMENT_GRACE;

    mapping(bytes32 => Order) public orders;

    error WithdrawFailed();

    /// @param callbackProxy Reactive callback proxy on this chain.
    /// @param reactive The RecoilReactive contract allowed to settle.
    /// @param settlementGrace Seconds after fillDeadline before refunds are allowed.
    /// @param owner_ May withdraw the native callback fee budget (never ERC-20 deposits).
    constructor(address callbackProxy, address reactive, uint256 settlementGrace, address owner_)
        payable
        AbstractCallback(IPayable(payable(callbackProxy)), reactive)
        Ownable(owner_)
    {
        SETTLEMENT_GRACE = settlementGrace;
    }

    function open(Intent calldata intent) external nonReentrant returns (bytes32 intentHash) {
        if (
            intent.user != msg.sender || intent.originChainId != block.chainid || intent.originEscrow != address(this)
                || intent.destChainId == block.chainid || intent.destSettler == address(0)
                || intent.inputToken == address(0) || intent.inputAmount == 0 || intent.recipient == address(0)
                || intent.fillDeadline <= block.timestamp
        ) revert InvalidIntent();

        intentHash = intent.hash();
        if (orders[intentHash].status != Status.None) revert AlreadyExists();

        orders[intentHash] = Order({
            status: Status.Open,
            user: intent.user,
            fillDeadline: intent.fillDeadline,
            inputToken: intent.inputToken,
            destSettler: intent.destSettler,
            inputAmount: intent.inputAmount,
            destChainId: intent.destChainId,
            minOutput: intent.minOutput
        });

        IERC20(intent.inputToken).safeTransferFrom(msg.sender, address(this), intent.inputAmount);
        emit IntentOpened(intentHash, msg.sender, intent.destChainId, intent);
    }

    /// @dev Both guards are required: `onlyServiceProvider` proves the call came through the Reactive
    ///      callback proxy; `onlyCallbackSender` proves our reactive contract requested it.
    ///      Invalid settlements emit `SettlementRejected` instead of reverting, so they show up on-chain.
    function settle(
        address rvmId,
        bytes32 intentHash,
        uint256 fillChainId,
        address fillSettler,
        address repayTo,
        uint256 amountOut
    ) external nonReentrant onlyServiceProvider onlyCallbackSender(rvmId) {
        Order storage order = orders[intentHash];

        if (order.status != Status.Open) return _reject(intentHash, RejectReason.NotOpen);
        if (fillChainId != order.destChainId) return _reject(intentHash, RejectReason.WrongFillChain);
        if (fillSettler != order.destSettler) return _reject(intentHash, RejectReason.WrongSettler);
        if (amountOut < order.minOutput) return _reject(intentHash, RejectReason.InsufficientOutput);

        order.status = Status.Settled;
        IERC20(order.inputToken).safeTransfer(repayTo, order.inputAmount);
        emit IntentSettled(intentHash, repayTo, amountOut);
    }

    /// @notice Anyone may trigger a refund once the fill deadline plus grace period has passed.
    function refund(bytes32 intentHash) external nonReentrant {
        Order storage order = orders[intentHash];
        if (order.status != Status.Open || block.timestamp <= uint256(order.fillDeadline) + SETTLEMENT_GRACE) {
            revert NotRefundable();
        }

        order.status = Status.Refunded;
        IERC20(order.inputToken).safeTransfer(order.user, order.inputAmount);
        emit IntentRefunded(intentHash, order.user);
    }

    /// @notice Pays any outstanding callback debt from this contract's native balance.
    function coverDebt() external {
        _coverDebt();
    }

    /// @notice Withdraw unused callback fee budget (native token only).
    function withdrawFees(address payable to, uint256 amount) external onlyOwner {
        (bool ok,) = to.call{ value: amount }("");
        if (!ok) revert WithdrawFailed();
    }

    function _reject(bytes32 intentHash, RejectReason reason) private {
        emit SettlementRejected(intentHash, reason);
    }
}
