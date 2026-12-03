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
    function etch(address target, bytes calldata newRuntimeBytecode) external;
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

    // Live TapeOut CPU #410 runtime addresses (for outage failure-mode verification)
    address constant TAPEOUT_CPU = 0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5;
    address constant TAPEOUT_BEACON = 0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C;
    address constant TAPEOUT_IMPL = 0x977f217887E085D298Cb3819cDAD5A0ee35F29B2;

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

    function test_fork_ExactTimestampExpiryBoundaryRejected() public {
        if (block.chainid != 196) return;

        uint64 expiry = uint64(block.timestamp + 300);
        uint64 dl = uint64(block.timestamp + 1200);

        vm.startPrank(alice);
        require(IERC20(USDC).transfer(address(aliceAcct), 2_000_000), "alice usdc");
        aliceAcct.setPositionLimits(2_000_000, 2_000_000);
        aliceAcct.setGrant(operator, address(AAVE_ADAPTER), 9, USDC, 500_000, 1_500_000, expiry);
        aliceAcct.setGrant(operator, address(SPARK_ADAPTER), 6, USDC, 500_000, 1_500_000, expiry);
        vm.stopPrank();

        // At expiry - 1, delegated operator execution still succeeds
        vm.warp(expiry - 1);
        vm.prank(operator);
        uint256 minted = aliceAcct.supplyToAave(500_000, 499_999, dl);
        require(minted >= 499_999, "pre-expiry supply failed");

        // At exact expiry (block.timestamp == grant.expiry), delegated operator execution MUST revert OperatorExpired
        vm.warp(expiry);
        vm.startPrank(operator);
        vm.expectRevert(UserMainnetPortfolioAccount.OperatorExpired.selector);
        aliceAcct.supplyToAave(500_000, 499_999, dl);

        vm.expectRevert(UserMainnetPortfolioAccount.OperatorExpired.selector);
        aliceAcct.depositToSpark(500_000, 1, dl);
        vm.stopPrank();
    }

    function test_fork_OwnerRecoveryDuringTapeOutProcessorOutage() public {
        if (block.chainid != 196) return;
        uint64 dl = uint64(block.timestamp + 600);

        // Seed Alice's clone with WOKB, USDC, Spark spUSDC shares, Aave aXlrUSDC, and an active operator grant
        vm.startPrank(alice);
        require(IERC20(WOKB).transfer(address(aliceAcct), 0.05 ether), "alice wokb");
        require(IERC20(USDC).transfer(address(aliceAcct), 3_000_000), "alice usdc");

        uint256 expectedShares = SPARK_ADAPTER.quoteDeposit(address(aliceAcct), 1_000_000);
        uint256 sparkShares = aliceAcct.ownerDepositToSpark(1_000_000, (expectedShares * 9950) / 10_000, dl);
        require(sparkShares > 0, "seed spark");

        uint256 aaveMinted = aliceAcct.ownerSupplyToAave(1_000_000, 999_999, dl);
        require(aaveMinted >= 999_999, "seed aave");

        aliceAcct.setGrant(operator, address(AAVE_ADAPTER), 9, USDC, 500_000, 1_000_000, uint64(block.timestamp + 3600));
        require(aliceAcct.operatorCount() == 1, "operator active");
        vm.stopPrank();

        // Pre-compute valid slippage-compliant bounds so calls reach the TapeOut CPU #410 policy check
        (uint256 swapExpected,,) = SWAP_ADAPTER.executionQuote(WOKB, 0.01 ether);
        uint256 swapGoodMinOut = (swapExpected * 9950) / 10_000;
        uint256 sparkDepExpected = SPARK_ADAPTER.quoteDeposit(address(aliceAcct), 500_000);
        uint256 sparkDepGoodMin = (sparkDepExpected * 9950) / 10_000;
        uint256 sparkRedExpected = SPARK_ADAPTER.quoteRedeem(address(aliceAcct), sparkShares / 2);
        uint256 sparkRedGoodMin = (sparkRedExpected * 9950) / 10_000;

        // Simulate catastrophic TapeOut CPU #410 + Beacon + Implementation outage
        vm.etch(TAPEOUT_CPU, hex"00");
        vm.etch(TAPEOUT_BEACON, hex"00");
        vm.etch(TAPEOUT_IMPL, hex"00");

        bytes4 identityMismatch = bytes4(keccak256("IdentityMismatch()"));

        // All policy-gated operations MUST fail closed during TapeOut outage
        vm.startPrank(alice);
        vm.expectRevert(identityMismatch);
        aliceAcct.ownerSwapExactIn(WOKB, 0.01 ether, swapGoodMinOut, dl);

        vm.expectRevert(identityMismatch);
        aliceAcct.ownerDepositToSpark(500_000, sparkDepGoodMin, dl);

        vm.expectRevert(identityMismatch);
        aliceAcct.ownerRedeemFromSpark(sparkShares / 2, sparkRedGoodMin, dl);

        vm.expectRevert(identityMismatch);
        aliceAcct.ownerSupplyToAave(500_000, 499_999, dl);

        vm.expectRevert(identityMismatch);
        aliceAcct.ownerWithdrawFromAave(500_000, 499_999, dl);

        // Emergency revocation & 100% owner fund recovery MUST succeed with ZERO TapeOut dependency
        aliceAcct.revokeAllOperators();
        require(aliceAcct.operatorCount() == 0, "operators revoked");
        require(aliceAcct.operatorEpoch() == 1, "epoch bumped");

        uint256 spToExit = IERC20(SPUSDC).balanceOf(address(aliceAcct));
        uint256 aToExit = IERC20(AXLR_USDC).balanceOf(address(aliceAcct));
        uint256 usdcToWithdraw = IERC20(USDC).balanceOf(address(aliceAcct));
        uint256 wokbToWithdraw = IERC20(WOKB).balanceOf(address(aliceAcct));

        uint256 ownerSpBefore = IERC20(SPUSDC).balanceOf(alice);
        uint256 ownerABefore = IERC20(AXLR_USDC).balanceOf(alice);
        uint256 ownerUsdcBefore = IERC20(USDC).balanceOf(alice);
        uint256 ownerWokbBefore = IERC20(WOKB).balanceOf(alice);

        aliceAcct.exitSparkShares(spToExit);
        aliceAcct.exitAaveATokens(aToExit);
        aliceAcct.withdraw(USDC, usdcToWithdraw);
        aliceAcct.withdraw(WOKB, wokbToWithdraw);
        vm.stopPrank();

        require(IERC20(SPUSDC).balanceOf(address(aliceAcct)) == 0, "clone sp 0");
        require(IERC20(AXLR_USDC).balanceOf(address(aliceAcct)) <= 1, "clone aToken 0");
        require(IERC20(USDC).balanceOf(address(aliceAcct)) == 0, "clone usdc 0");
        require(IERC20(WOKB).balanceOf(address(aliceAcct)) == 0, "clone wokb 0");

        require(IERC20(SPUSDC).balanceOf(alice) - ownerSpBefore == spToExit, "owner sp delta");
        require(IERC20(AXLR_USDC).balanceOf(alice) - ownerABefore >= aToExit - 1, "owner aToken delta");
        require(IERC20(USDC).balanceOf(alice) - ownerUsdcBefore == usdcToWithdraw, "owner usdc delta");
        require(IERC20(WOKB).balanceOf(alice) - ownerWokbBefore == wokbToWithdraw, "owner wokb delta");
    }
}
