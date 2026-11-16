// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Intent } from "../libraries/IntentLib.sol";

interface IIntentEscrow {
    enum Status {
        None,
        Open,
        Settled,
        Refunded
    }

    enum RejectReason {
        NotOpen,
        WrongFillChain,
        WrongSettler,
        InsufficientOutput
    }

    event IntentOpened(bytes32 indexed intentHash, address indexed user, uint256 indexed destChainId, Intent intent);
    event IntentSettled(bytes32 indexed intentHash, address indexed repayTo, uint256 amountOut);
    event SettlementRejected(bytes32 indexed intentHash, RejectReason reason);
    event IntentRefunded(bytes32 indexed intentHash, address indexed user);

    error InvalidIntent();
    error AlreadyExists();
    error NotRefundable();

    function open(Intent calldata intent) external returns (bytes32 intentHash);

    /// @notice Reactive callback. `rvmId` is overwritten by Reactive Network with the address of
    ///         the reactive contract that requested the callback.
    function settle(
        address rvmId,
        bytes32 intentHash,
        uint256 fillChainId,
        address fillSettler,
        address repayTo,
        uint256 amountOut
    ) external;

    function refund(bytes32 intentHash) external;
}
