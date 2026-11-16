// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script } from "forge-std/Script.sol";

/// @notice Shared helpers: chain IDs, deployer key, and the shared/deployments/<chainId>.json registry.
abstract contract BaseScript is Script {
    uint256 internal constant ORIGIN = 11155111; // Ethereum Sepolia
    uint256 internal constant DEST = 84532; // Base Sepolia
    uint256 internal constant REACTIVE = 5318007; // Reactive Lasna

    string internal constant DEPLOYMENTS_DIR = "../shared/deployments/";

    uint256 internal deployerKey;
    address internal deployer;

    function _setUp(uint256 expectedChainId) internal {
        require(block.chainid == expectedChainId, "wrong network for this script");
        deployerKey = vm.envUint("PRIVATE_KEY");
        deployer = vm.addr(deployerKey);
    }

    function _path(uint256 chainId) internal pure returns (string memory) {
        return string.concat(DEPLOYMENTS_DIR, vm.toString(chainId), ".json");
    }

    function _readAddress(uint256 chainId, string memory key) internal view returns (address) {
        string memory json = vm.readFile(_path(chainId));
        return vm.parseJsonAddress(json, string.concat(".", key));
    }
}
