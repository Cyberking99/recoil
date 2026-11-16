// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { AbstractReactive } from "@reactive/src/base/AbstractReactive.sol";
import { ISystemContract } from "@reactive/src/interfaces/ISystemContract.sol";

import { IIntentEscrow } from "../interfaces/IIntentEscrow.sol";

/// @title RecoilReactive (Reactive Network)
/// @notice Watches `Filled` events on registered FillSettlers and asks the origin chain's IntentEscrow
///         to repay the solver. Replaces the relayer / optimistic oracle of a classic intent system.
/// @dev Deployment order: FillSettler(s) -> RecoilReactive -> IntentEscrow(callbackProxy, this)
///      -> addSettler() / setEscrow(). The escrow address comes from the event and is checked
///      against `escrowOf`, so there is no circular constructor dependency.
contract RecoilReactive is AbstractReactive, Ownable {
    /// @dev Must equal IFillSettler.Filled.selector (asserted in tests).
    uint256 public constant FILLED_TOPIC_0 =
        uint256(keccak256("Filled(bytes32,uint256,address,address,address,uint256)"));
    /// @notice Gas limit requested for settle() callbacks. The callback proxy withholds its own overhead
    ///         (on Sepolia: _extraGas 150k + _maxChargeGas 50k) before forwarding, and settle() itself
    ///         needs ~190k on Sepolia, so this must cover both. Fees are charged on gas used, not the limit.
    uint64 public callbackGasLimit = 800_000;

    /// @notice chainId => FillSettler => registered
    mapping(uint256 => mapping(address => bool)) public isSettler;
    /// @notice origin chainId => IntentEscrow allowed to receive settlements
    mapping(uint256 => address) public escrowOf;

    event SettlerAdded(uint256 indexed chainId, address indexed settler);
    event SettlerRemoved(uint256 indexed chainId, address indexed settler);
    event EscrowSet(uint256 indexed chainId, address indexed escrow);
    event CallbackGasLimitSet(uint64 gasLimit);
    event SettlementRequested(
        bytes32 indexed intentHash,
        uint256 indexed originChainId,
        uint256 indexed fillChainId,
        address repayTo,
        uint256 amountOut
    );

    error SettlerAlreadyAdded();
    error SettlerNotFound();
    error WithdrawFailed();

    constructor(address owner_) payable Ownable(owner_) { }

    // ------------------------------------------------------------------
    // Reactive entry point
    // ------------------------------------------------------------------

    /// @dev Never reverts to filter: reverted reactions are still billed. Irrelevant logs fall through.
    function react(LogRecord calldata log_) external onlySystem {
        if (log_.topic0 != FILLED_TOPIC_0) return;
        if (!isSettler[log_.chainId][log_.contractAddress]) return;

        uint256 originChainId = log_.topic2;
        (address originEscrow, address repayTo, uint256 amountOut) =
            abi.decode(log_.data, (address, address, uint256));

        address escrow = escrowOf[originChainId];
        if (escrow == address(0) || escrow != originEscrow) return;

        bytes32 intentHash = bytes32(log_.topic1);

        // First argument is a placeholder: Reactive Network overwrites it with this contract's address,
        // which IntentEscrow checks via `onlyCallbackSender`.
        bytes memory payload = abi.encodeCall(
            IIntentEscrow.settle, (address(0), intentHash, log_.chainId, log_.contractAddress, repayTo, amountOut)
        );

        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: originChainId, recipient: escrow, gasLimit: callbackGasLimit, payload: payload
            })
        );

        emit SettlementRequested(intentHash, originChainId, log_.chainId, repayTo, amountOut);
    }

    // ------------------------------------------------------------------
    // Admin
    // ------------------------------------------------------------------

    function addSettler(uint256 chainId, address settler) external onlyOwner {
        if (isSettler[chainId][settler]) revert SettlerAlreadyAdded();
        isSettler[chainId][settler] = true;
        SYSTEM.subscribe(chainId, settler, FILLED_TOPIC_0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        emit SettlerAdded(chainId, settler);
    }

    function removeSettler(uint256 chainId, address settler) external onlyOwner {
        if (!isSettler[chainId][settler]) revert SettlerNotFound();
        isSettler[chainId][settler] = false;
        // Must match the subscribe() arguments exactly, or it silently does nothing.
        SYSTEM.unsubscribe(chainId, settler, FILLED_TOPIC_0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        emit SettlerRemoved(chainId, settler);
    }

    function setEscrow(uint256 chainId, address escrow) external onlyOwner {
        escrowOf[chainId] = escrow;
        emit EscrowSet(chainId, escrow);
    }

    function setCallbackGasLimit(uint64 gasLimit) external onlyOwner {
        callbackGasLimit = gasLimit;
        emit CallbackGasLimitSet(gasLimit);
    }

    /// @notice Pays any outstanding debt to the system contract from this contract's balance.
    function coverDebt() external {
        _coverDebt();
    }

    /// @notice Recover unused REACT.
    function withdraw(address payable to, uint256 amount) external onlyOwner {
        (bool ok,) = to.call{ value: amount }("");
        if (!ok) revert WithdrawFailed();
    }
}
