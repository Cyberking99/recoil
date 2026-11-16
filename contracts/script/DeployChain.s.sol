// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { FillSettler } from "../src/destination/FillSettler.sol";
import { TestToken } from "../src/mocks/TestToken.sol";
import { IntentEscrow } from "../src/origin/IntentEscrow.sol";
import { BaseScript } from "./Base.s.sol";

/// @notice Run on Unichain Sepolia or Base Sepolia. Deploys whatever this chain is missing so it can be
///         both an origin (IntentEscrow) and a destination (FillSettler), plus demo tokens. Idempotent:
///         existing contracts in shared/deployments/<chainId>.json are kept.
contract DeployChain is BaseScript {
    function run() external {
        require(block.chainid == UNICHAIN || block.chainid == BASE, "run on Unichain Sepolia or Base Sepolia");
        _init();

        address reactive = _readAddress(LASNA, "RecoilReactive");
        uint256 grace = vm.envOr("SETTLEMENT_GRACE", uint256(600));
        uint256 feeBudget = vm.envOr("ESCROW_FEE_BUDGET", uint256(0.001 ether)); // native, pays settle() callbacks

        ChainDeploy memory d = _load(block.chainid);

        vm.startBroadcast(deployerKey);
        if (d.settler == address(0)) {
            d.settler = address(new FillSettler());
            d.settlerStartBlock = block.number;
        }
        if (d.escrow == address(0)) {
            d.escrow = address(
                new IntentEscrow{ value: feeBudget }(_callbackProxy(block.chainid), reactive, grace, deployer)
            );
            d.escrowStartBlock = block.number;
        }
        if (d.weth == address(0)) d.weth = address(new TestToken("Test WETH", "tWETH", 18));
        if (d.usdc == address(0)) d.usdc = address(new TestToken("Test USDC", "tUSDC", 6));
        vm.stopBroadcast();

        _store(block.chainid, d);
    }
}
