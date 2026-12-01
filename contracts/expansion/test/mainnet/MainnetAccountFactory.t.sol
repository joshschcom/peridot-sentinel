// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IMainnetExecutionPolicy, IMainnetSwapAdapter} from "../../src/mainnet/MainnetSentinelAccount.sol";
import {MainnetSparkVaultAdapter} from "../../src/mainnet/MainnetSparkVaultAdapter.sol";
import {IMainnetVaultPolicy} from "../../src/mainnet/MainnetVaultAccount.sol";
import {MainnetAaveV3Adapter} from "../../src/mainnet/MainnetAaveV3Adapter.sol";
import {IMainnetAavePolicy} from "../../src/mainnet/MainnetAaveAccount.sol";
import {UserMainnetPortfolioAccount} from "../../src/mainnet/UserMainnetPortfolioAccount.sol";
import {MainnetAccountFactory} from "../../src/mainnet/MainnetAccountFactory.sol";

interface Vm {
    function prank(address msgSender) external;
    function startPrank(address msgSender) external;
    function stopPrank() external;
    function deal(address who, uint256 newBalance) external;
    function warp(uint256 newTimestamp) external;
    function chainId(uint256 newChainId) external;
    function expectRevert() external;
    function expectRevert(bytes4 revertData) external;
    function expectRevert(bytes calldata revertData) external;
}

interface IWOKB {
    function deposit() external payable;
}

/// @notice 2-Independent-Wallet (Alice & Bob) Live X Layer Mainnet (196) Fork Rehearsal
/// for UserMainnetPortfolioAccount + MainnetAccountFactory reusing live TapeOut circuits #4, #5, #6.
contract MainnetAccountFactoryForkTest {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    // Live verified X Layer Mainnet (196) addresses
    address constant FOUNDER_ADMIN = 0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937;
    address constant WOKB = 0xe538905cf8410324e03A5A23C1c177a474D59b2b;
    address constant USDC = 0xB6CEceAB302E2E4948951eE7843FC24E92933061;
    address constant SPUSDC = 0xf90E63079D97a0A1f479b2b168457F420CAFf6ba;
    address constant AXLR_USDC = 0x7Da9B238CBd6A227ff054704Ec5cF7e700f03414;
    address constant AAVE_POOL = 0xE3F3Caefdd7180F884c01E57f65Df979Af84f116;

    // 6 live immutable mainnet adapters & TapeOut CPU #410 policies (#4, #5, #6)
    IMainnetSwapAdapter constant SWAP_ADAPTER = IMainnetSwapAdapter(0xEccBcD919d9A229CFb69D0a06696A2FAc7D9fC66);
    IMainnetExecutionPolicy constant EXEC_POLICY = IMainnetExecutionPolicy(0x5d27B559D483b56D674929958015c1A8D24eFb48);
    MainnetSparkVaultAdapter constant SPARK_ADAPTER =
        MainnetSparkVaultAdapter(0x6d1ace638a5eEe3E2B473266CFe58ec8D49e94b5);
    IMainnetVaultPolicy constant SPARK_POLICY = IMainnetVaultPolicy(0x64E7A8e38EfA5941a035b4595C589826495764Af);
    MainnetAaveV3Adapter constant AAVE_ADAPTER = MainnetAaveV3Adapter(0x756Ee54795Ac1A7D03c73a7B7Bf1AAdE2BAB3eaB);
    IMainnetAavePolicy constant AAVE_POLICY = IMainnetAavePolicy(0x9706B667D05FCde7F92157e6A2957F8593013FD1);

    address constant alice = address(0xA11CE);
    address constant bob = address(0xB0B01);
    address constant carol = address(0xCA201);
    address constant operator = address(0x09E2A);

    UserMainnetPortfolioAccount impl;
    MainnetAccountFactory factory;
    UserMainnetPortfolioAccount aliceAcct;
    UserMainnetPortfolioAccount bobAcct;

    function setUp() public {
        if (block.chainid != 196) return;

        impl = new UserMainnetPortfolioAccount(
            UserMainnetPortfolioAccount.Config({
                swapAdapter: SWAP_ADAPTER,
                executionPolicy: EXEC_POLICY,
                sparkAdapter: SPARK_ADAPTER,
                sparkPolicy: SPARK_POLICY,
                aaveAdapter: AAVE_ADAPTER,
                aavePolicy: AAVE_POLICY
            })
        );
        factory = new MainnetAccountFactory(FOUNDER_ADMIN, impl, 2);

        // Allowlist Alice and Bob during capped beta
        vm.startPrank(FOUNDER_ADMIN);
        factory.setBetaParticipant(alice, true);
        factory.setBetaParticipant(bob, true);
        vm.stopPrank();

        // Alice & Bob each deploy their own deterministic clone
        address predictedAlice = factory.predictAccount(alice);
        vm.prank(alice);
        aliceAcct = UserMainnetPortfolioAccount(factory.createAccount());
        require(address(aliceAcct) == predictedAlice, "alice predict mismatch");

        address predictedBob = factory.predictAccount(bob);
        vm.prank(bob);
        bobAcct = UserMainnetPortfolioAccount(factory.createAccount());
        require(address(bobAcct) == predictedBob, "bob predict mismatch");

        // Fund Alice with WOKB (by wrapping OKB) and Alice+Bob with USDC (from live Aave aXlrUSDC reserve)
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        IWOKB(WOKB).deposit{value: 0.1 ether}();

        vm.startPrank(AXLR_USDC);
        require(IERC20(USDC).transfer(alice, 5_000_000), "fund alice usdc");
        require(IERC20(USDC).transfer(bob, 5_000_000), "fund bob usdc");
        vm.stopPrank();
    }

    function test_fork_WrongChainRevertsConstructor() public {
        vm.chainId(1952);
        vm.expectRevert(abi.encodeWithSelector(UserMainnetPortfolioAccount.UnsupportedChain.selector, 1952));
        new UserMainnetPortfolioAccount(
            UserMainnetPortfolioAccount.Config({
                swapAdapter: SWAP_ADAPTER,
                executionPolicy: EXEC_POLICY,
                sparkAdapter: SPARK_ADAPTER,
                sparkPolicy: SPARK_POLICY,
                aaveAdapter: AAVE_ADAPTER,
                aavePolicy: AAVE_POLICY
            })
        );
    }

    function test_fork_TwoWalletOwnershipBetaCapAndCrossUserIsolation() public {
        if (block.chainid != 196) return;

        require(aliceAcct.owner() == alice, "alice owner");
        require(bobAcct.owner() == bob, "bob owner");
        require(address(aliceAcct) != address(bobAcct), "distinct accounts");

        // Implementation itself is permanently locked
        vm.expectRevert(UserMainnetPortfolioAccount.AlreadyInitialized.selector);
        impl.initialize(alice);

        // Non-allowlisted Carol blocked by beta allowlist
        vm.prank(carol);
        vm.expectRevert(MainnetAccountFactory.BetaAccessRequired.selector);
        factory.createAccount();

        // Even after opening public creation, maxAccounts=2 canary cap blocks Carol
        vm.prank(FOUNDER_ADMIN);
        factory.openPublicCreation();
        vm.prank(carol);
        vm.expectRevert(MainnetAccountFactory.BetaCapReached.selector);
        factory.createAccount();

        // Non-admin cannot modify factory settings
        vm.prank(bob);
        vm.expectRevert(MainnetAccountFactory.AdminOnly.selector);
        factory.setMaxAccounts(100);

        // Fund Alice's account; verify neither Bob nor Founder Admin can touch Alice's account
        vm.prank(alice);
        require(IERC20(USDC).transfer(address(aliceAcct), 2_000_000), "alice transfer");

        vm.prank(bob);
        vm.expectRevert(UserMainnetPortfolioAccount.OwnerOnly.selector);
        aliceAcct.withdraw(USDC, 1_000_000);

        vm.prank(FOUNDER_ADMIN);
        vm.expectRevert(UserMainnetPortfolioAccount.OwnerOnly.selector);
        aliceAcct.withdraw(USDC, 1_000_000);

        vm.prank(bob);
        vm.expectRevert(UserMainnetPortfolioAccount.OwnerOnly.selector);
        aliceAcct.ownerDepositToSpark(1_000_000, 990_000, uint64(block.timestamp + 300));

        // Alice granting operator has zero effect on Bob's account
        vm.prank(alice);
        aliceAcct.setGrant(operator, address(AAVE_ADAPTER), 9, USDC, 1_000_000, 1_000_000, uint64(block.timestamp + 3600));
        vm.prank(operator);
        vm.expectRevert(UserMainnetPortfolioAccount.OperatorNotAuthorized.selector);
        bobAcct.supplyToAave(500_000, 499_999, uint64(block.timestamp + 300));
    }

    function test_fork_OwnerSignedSwapSparkAndAaveWithTapeOutPoliciesAndRecovery() public {
        if (block.chainid != 196) return;
        uint64 dl = uint64(block.timestamp + 600);

        // --- 1. Alice: Owner-signed Uniswap V3 Swap (TapeOut #4) ---
        vm.startPrank(alice);
        require(IERC20(WOKB).transfer(address(aliceAcct), 0.03 ether), "alice wokb");
        (uint256 expectedOut,,) = SWAP_ADAPTER.executionQuote(WOKB, 0.03 ether);

        // 101 bps slippage rejected natively by TapeOut CPU #410 circuit #4
        uint256 badMinOut = (expectedOut * 9899) / 10_000;
        vm.expectRevert(); // ExecutionPolicyDenied
        aliceAcct.ownerSwapExactIn(WOKB, 0.03 ether, badMinOut, dl);

        // 50 bps slippage succeeds & cleans allowance to 0
        uint256 goodMinOut = (expectedOut * 9950) / 10_000;
        uint256 swappedUsdc = aliceAcct.ownerSwapExactIn(WOKB, 0.03 ether, goodMinOut, dl);
        require(swappedUsdc >= goodMinOut, "swap out");
        require(IERC20(WOKB).allowance(address(aliceAcct), address(SWAP_ADAPTER)) == 0, "swap allow 0");

        // --- 2. Alice: Owner-signed Spark spUSDC Deposit & Partial Redeem (TapeOut #5) ---
        require(IERC20(USDC).transfer(address(aliceAcct), 2_000_000), "alice usdc");
        uint256 expectedShares = SPARK_ADAPTER.quoteDeposit(address(aliceAcct), 1_000_000);

        // 101 bps rejected by TapeOut CPU #410 circuit #5
        vm.expectRevert(); // VaultPolicyDenied
        aliceAcct.ownerDepositToSpark(1_000_000, (expectedShares * 9899) / 10_000, dl);

        uint256 mintedShares = aliceAcct.ownerDepositToSpark(1_000_000, (expectedShares * 9950) / 10_000, dl);
        require(mintedShares > 0, "spark shares");
        require(IERC20(USDC).allowance(address(aliceAcct), SPUSDC) == 0, "spark allow 0");

        uint256 halfShares = mintedShares / 2;
        uint256 expectedRedeem = SPARK_ADAPTER.quoteRedeem(address(aliceAcct), halfShares);
        uint256 redeemedAssets = aliceAcct.ownerRedeemFromSpark(halfShares, (expectedRedeem * 9950) / 10_000, dl);
        require(redeemedAssets > 0, "spark redeem");

        // Outage-resilient Spark share exit & USDC withdrawal reconcile Alice's account to 0
        aliceAcct.exitSparkShares(IERC20(SPUSDC).balanceOf(address(aliceAcct)));
        aliceAcct.withdraw(USDC, IERC20(USDC).balanceOf(address(aliceAcct)));
        require(IERC20(SPUSDC).balanceOf(address(aliceAcct)) == 0, "alice sp 0");
        require(IERC20(USDC).balanceOf(address(aliceAcct)) == 0, "alice usdc 0");
        require(IERC20(WOKB).balanceOf(address(aliceAcct)) == 0, "alice wokb 0");
        vm.stopPrank();

        // --- 3. Bob: Owner-signed Aave V3 Supply & Partial Withdraw (TapeOut #6) + Delegated Revoke ---
        vm.startPrank(bob);
        require(IERC20(USDC).transfer(address(bobAcct), 3_000_000), "bob usdc");

        // 101 bps rejected by TapeOut CPU #410 circuit #6
        vm.expectRevert(); // AavePolicyDenied
        bobAcct.ownerSupplyToAave(1_000_000, 989_900, dl);

        uint256 mintedATokens = bobAcct.ownerSupplyToAave(1_000_000, 999_999, dl);
        require(mintedATokens >= 999_999, "aave mint");
        require(IERC20(USDC).allowance(address(bobAcct), AAVE_POOL) == 0, "aave allow 0");

        uint256 withdrawnUsdc = bobAcct.ownerWithdrawFromAave(500_000, 499_999, dl);
        require(withdrawnUsdc == 500_000, "aave withdraw");

        // Delegated grant -> operator supply -> emergency revoke -> post-revoke OperatorNotAuthorized
        bobAcct.setPositionLimits(0, 2_500_000);
        bobAcct.setGrant(operator, address(AAVE_ADAPTER), 9, USDC, 1_000_000, 1_000_000, uint64(block.timestamp + 3600));
        vm.stopPrank();

        vm.prank(operator);
        bobAcct.supplyToAave(500_000, 499_999, dl);

        vm.prank(bob);
        bobAcct.revokeAllOperators();

        vm.prank(operator);
        vm.expectRevert(UserMainnetPortfolioAccount.OperatorNotAuthorized.selector);
        bobAcct.supplyToAave(500_000, 499_999, dl);

        // Outage-resilient Aave aToken exit & USDC withdrawal reconcile Bob's account to 0
        vm.startPrank(bob);
        bobAcct.exitAaveATokens(IERC20(AXLR_USDC).balanceOf(address(bobAcct)));
        bobAcct.withdraw(USDC, IERC20(USDC).balanceOf(address(bobAcct)));
        require(IERC20(AXLR_USDC).balanceOf(address(bobAcct)) == 0, "bob atoken 0");
        require(IERC20(USDC).balanceOf(address(bobAcct)) == 0, "bob usdc 0");
        vm.stopPrank();
    }

    function test_fork_StaleOracleAndExpiredDeadlineReject() public {
        if (block.chainid != 196) return;

        vm.startPrank(alice);
        require(IERC20(WOKB).transfer(address(aliceAcct), 0.03 ether), "alice wokb");

        // Past deadline rejected
        vm.expectRevert(UserMainnetPortfolioAccount.DeadlineExpired.selector);
        aliceAcct.ownerSwapExactIn(WOKB, 0.03 ether, 1, uint64(block.timestamp - 1));

        // Warp past Chainlink maxAge -> ChainlinkSwapQuoteSource reverts with QuoteExpired()
        vm.warp(block.timestamp + aliceAcct.swapMaxAge() + 10);
        vm.expectRevert(bytes4(keccak256("QuoteExpired()")));
        aliceAcct.ownerSwapExactIn(WOKB, 0.03 ether, 1, uint64(block.timestamp + 600));
        vm.stopPrank();
    }
}
