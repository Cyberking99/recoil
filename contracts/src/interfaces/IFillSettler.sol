// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Intent } from "../libraries/IntentLib.sol";

interface IFillSettler {
    /// @notice Emitted when a solver fills an intent. RecoilReactive subscribes to this event.
    /// @dev Layout matters: RecoilReactive reads topic1 = intentHash, topic2 = originChainId,
    ///      and decodes data as (originEscrow, repayTo, amountOut).
    event Filled(
        bytes32 indexed intentHash,
        uint256 indexed originChainId,
        address indexed solver,
        address originEscrow,
        address repayTo,
        uint256 amountOut
    );

    error WrongDestination();
    error FillDeadlinePassed();
    error AlreadyFilled();
    error InsufficientOutput();
    error InvalidRepayTo();
    error BadNativeValue();
    error NativeTransferFailed();

    /// @param intent The full intent, as opened on the origin chain.
    /// @param repayTo Where the solver wants to be repaid on the origin chain.
    /// @param amountOut Amount delivered to the recipient; must be >= intent.minOutput.
    function fill(Intent calldata intent, address repayTo, uint256 amountOut) external payable;
}
