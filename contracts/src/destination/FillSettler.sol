// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { ReentrancyGuard } from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import { IFillSettler } from "../interfaces/IFillSettler.sol";
import { Intent, IntentLib } from "../libraries/IntentLib.sol";

/// @title FillSettler (destination chain)
/// @notice Solvers deliver the output here. Each intent can be filled exactly once, before its deadline.
/// @dev This contract never learns about intents in advance. A solver who fills an intent that was
///      never opened only loses their own funds: the origin escrow refuses to settle unknown hashes.
contract FillSettler is IFillSettler, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using IntentLib for Intent;

    /// @notice intentHash => solver that filled it (address(0) if unfilled).
    mapping(bytes32 => address) public filledBy;

    function fill(Intent calldata intent, address repayTo, uint256 amountOut) external payable nonReentrant {
        if (intent.destChainId != block.chainid || intent.destSettler != address(this)) revert WrongDestination();
        if (block.timestamp > intent.fillDeadline) revert FillDeadlinePassed();
        if (amountOut < intent.minOutput) revert InsufficientOutput();
        if (repayTo == address(0)) revert InvalidRepayTo();

        bytes32 intentHash = intent.hash();
        if (filledBy[intentHash] != address(0)) revert AlreadyFilled();
        filledBy[intentHash] = msg.sender;

        if (intent.outputToken == address(0)) {
            if (msg.value != amountOut) revert BadNativeValue();
            (bool ok,) = intent.recipient.call{ value: amountOut }("");
            if (!ok) revert NativeTransferFailed();
        } else {
            if (msg.value != 0) revert BadNativeValue();
            IERC20(intent.outputToken).safeTransferFrom(msg.sender, intent.recipient, amountOut);
        }

        emit Filled(intentHash, intent.originChainId, msg.sender, intent.originEscrow, repayTo, amountOut);
    }
}
