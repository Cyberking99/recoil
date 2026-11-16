// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice A cross-chain swap intent: "lock `inputAmount` of `inputToken` on the origin chain,
///         deliver at least `minOutput` of `outputToken` to `recipient` on the destination chain".
/// @dev Origin/destination chain IDs and contract addresses are part of the hash, so an intent
///      can't be replayed against a different escrow, settler or chain.
struct Intent {
    address user; // depositor on the origin chain; receives refunds
    address inputToken; // ERC-20 locked on the origin chain
    uint256 inputAmount;
    uint256 originChainId;
    address originEscrow;
    uint256 destChainId;
    address destSettler;
    address outputToken; // ERC-20 on the destination chain, or address(0) for native
    uint256 minOutput;
    address recipient; // receives the output on the destination chain
    uint32 fillDeadline; // last timestamp at which a solver may fill
    uint256 nonce; // lets a user open otherwise identical intents
}

library IntentLib {
    function hash(Intent memory intent) internal pure returns (bytes32) {
        return keccak256(abi.encode(intent));
    }
}
