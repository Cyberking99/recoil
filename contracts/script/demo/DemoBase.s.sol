// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Intent } from "../../src/libraries/IntentLib.sol";
import { BaseScript } from "../Base.s.sol";

/// @notice Persists the demo intent to shared/deployments/last-intent.json so the fill
///         script (on another chain) can rebuild the exact same struct.
abstract contract DemoBase is BaseScript {
    string internal constant INTENT_PATH = "../shared/deployments/last-intent.json";

    function _saveIntent(Intent memory i, bytes32 h) internal {
        string memory o = "intent";
        vm.serializeBytes32(o, "hash", h);
        vm.serializeAddress(o, "user", i.user);
        vm.serializeAddress(o, "inputToken", i.inputToken);
        vm.serializeUint(o, "inputAmount", i.inputAmount);
        vm.serializeUint(o, "originChainId", i.originChainId);
        vm.serializeAddress(o, "originEscrow", i.originEscrow);
        vm.serializeUint(o, "destChainId", i.destChainId);
        vm.serializeAddress(o, "destSettler", i.destSettler);
        vm.serializeAddress(o, "outputToken", i.outputToken);
        vm.serializeUint(o, "minOutput", i.minOutput);
        vm.serializeAddress(o, "recipient", i.recipient);
        vm.serializeUint(o, "fillDeadline", i.fillDeadline);
        string memory json = vm.serializeUint(o, "nonce", i.nonce);
        vm.writeJson(json, INTENT_PATH);
    }

    function _loadIntent() internal view returns (Intent memory i, bytes32 h) {
        string memory j = vm.readFile(INTENT_PATH);
        h = vm.parseJsonBytes32(j, ".hash");
        i.user = vm.parseJsonAddress(j, ".user");
        i.inputToken = vm.parseJsonAddress(j, ".inputToken");
        i.inputAmount = vm.parseJsonUint(j, ".inputAmount");
        i.originChainId = vm.parseJsonUint(j, ".originChainId");
        i.originEscrow = vm.parseJsonAddress(j, ".originEscrow");
        i.destChainId = vm.parseJsonUint(j, ".destChainId");
        i.destSettler = vm.parseJsonAddress(j, ".destSettler");
        i.outputToken = vm.parseJsonAddress(j, ".outputToken");
        i.minOutput = vm.parseJsonUint(j, ".minOutput");
        i.recipient = vm.parseJsonAddress(j, ".recipient");
        i.fillDeadline = uint32(vm.parseJsonUint(j, ".fillDeadline"));
        i.nonce = vm.parseJsonUint(j, ".nonce");
    }
}
