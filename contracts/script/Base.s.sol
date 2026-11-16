// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script } from "forge-std/Script.sol";

/// @notice Shared helpers: chain IDs, callback proxies, deployer key, and the
///         shared/deployments/<chainId>.json registry (one file per chain, merged on write).
abstract contract BaseScript is Script {
    uint256 internal constant SEPOLIA = 11155111; // legacy origin (not used by the current routes)
    uint256 internal constant BASE = 84532; // Base Sepolia
    uint256 internal constant UNICHAIN = 1301; // Unichain Sepolia
    uint256 internal constant LASNA = 5318007; // Reactive Lasna

    string internal constant DEPLOYMENTS_DIR = "../shared/deployments/";

    /// @notice Everything Recoil deploys on an EVM chain that hosts intents.
    struct ChainDeploy {
        address escrow; // IntentEscrow (this chain as origin)
        address settler; // FillSettler (this chain as destination)
        address weth; // TestToken tWETH (intent input)
        address usdc; // TestToken tUSDC (intent output)
        uint256 escrowStartBlock;
        uint256 settlerStartBlock;
    }

    uint256 internal deployerKey;
    address internal deployer;

    function _init() internal {
        deployerKey = vm.envUint("PRIVATE_KEY");
        deployer = vm.addr(deployerKey);
    }

    function _setUp(uint256 expectedChainId) internal {
        require(block.chainid == expectedChainId, "wrong network for this script");
        _init();
    }

    /// @dev Reactive callback proxies (dev.reactive.network/origins-and-destinations).
    function _callbackProxy(uint256 chainId) internal pure returns (address) {
        if (chainId == UNICHAIN) return 0x775c9B990ADe401060B78D0e98684eEf8d2466C1;
        if (chainId == BASE) return 0x476F44b11F5C942c58f4c8E3d0300E5710743585;
        if (chainId == SEPOLIA) return 0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4;
        revert("no callback proxy for chain");
    }

    function _path(uint256 chainId) internal pure returns (string memory) {
        return string.concat(DEPLOYMENTS_DIR, vm.toString(chainId), ".json");
    }

    function _json(uint256 chainId) internal view returns (string memory) {
        return vm.exists(_path(chainId)) ? vm.readFile(_path(chainId)) : "{}";
    }

    function _readAddress(uint256 chainId, string memory key) internal view returns (address) {
        return vm.parseJsonAddress(vm.readFile(_path(chainId)), string.concat(".", key));
    }

    function _addr(string memory json, string memory key) private view returns (address) {
        string memory k = string.concat(".", key);
        return vm.keyExistsJson(json, k) ? vm.parseJsonAddress(json, k) : address(0);
    }

    function _uint(string memory json, string memory key) private view returns (uint256) {
        string memory k = string.concat(".", key);
        return vm.keyExistsJson(json, k) ? vm.parseJsonUint(json, k) : 0;
    }

    function _load(uint256 chainId) internal view returns (ChainDeploy memory d) {
        string memory j = _json(chainId);
        d.escrow = _addr(j, "IntentEscrow");
        d.settler = _addr(j, "FillSettler");
        d.weth = _addr(j, "TestWETH");
        d.usdc = _addr(j, "TestUSDC");
        d.escrowStartBlock = _uint(j, "escrowStartBlock");
        d.settlerStartBlock = _uint(j, "settlerStartBlock");
        // Files written by the first (single-route) deploy only had one shared "startBlock".
        uint256 legacy = _uint(j, "startBlock");
        if (d.escrow != address(0) && d.escrowStartBlock == 0) d.escrowStartBlock = legacy;
        if (d.settler != address(0) && d.settlerStartBlock == 0) d.settlerStartBlock = legacy;
    }

    function _store(uint256 chainId, ChainDeploy memory d) internal {
        string memory o = vm.toString(chainId);
        string memory json = vm.serializeUint(o, "chainId", chainId);
        if (d.escrow != address(0)) {
            vm.serializeAddress(o, "IntentEscrow", d.escrow);
            json = vm.serializeUint(o, "escrowStartBlock", d.escrowStartBlock);
        }
        if (d.settler != address(0)) {
            vm.serializeAddress(o, "FillSettler", d.settler);
            json = vm.serializeUint(o, "settlerStartBlock", d.settlerStartBlock);
        }
        if (d.weth != address(0)) json = vm.serializeAddress(o, "TestWETH", d.weth);
        if (d.usdc != address(0)) json = vm.serializeAddress(o, "TestUSDC", d.usdc);
        vm.writeJson(json, _path(chainId));
    }
}
