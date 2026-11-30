// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {NativeExecutionPolicy} from "../../src/mainnet/NativeExecutionPolicy.sol";
import {IMainnetSwapAdapter, IMainnetExecutionPolicy} from "../../src/mainnet/MainnetSentinelAccount.sol";
import {IMainnetSparkVault, MainnetSparkVaultAdapter} from "../../src/mainnet/MainnetSparkVaultAdapter.sol";
import {MainnetVaultAccount} from "../../src/mainnet/MainnetVaultAccount.sol";
import {SinglePoolSwapAdapter} from "../../src/swap/SinglePoolSwapAdapter.sol";
import {ChainlinkSwapQuoteSource} from "../../src/swap/ChainlinkSwapQuoteSource.sol";
import {TestnetInventoryVenue} from "../../src/swap/TestnetInventoryVenue.sol";
import {TestnetSavingsVault} from "../../src/vault/TestnetSavingsVault.sol";
import {MockFeed, PilotToken, TapeOutOfflineHarness} from "./MainnetPilotReleaseChecks.t.sol";
import {TapeOutMainnetFixture} from "./TapeOutMainnetFixture.sol";

contract DummyImpl {}

/// @notice Targeted tests for MainnetSparkVaultAdapter and MainnetVaultAccount.
contract MainnetSparkVaultTest is TapeOutOfflineHarness {
    address private constant OPERATOR = address(0xB0B);
    address private constant ATTACKER = address(0xBAD);

    PilotToken private usdc;
    PilotToken private wokb;
    MockFeed private usdcFeed;
    MockFeed private okbFeed;
    MockFeed private sequencerFeed;
    TestnetInventoryVenue private venue;
    SinglePoolSwapAdapter private swapAdapter;
    NativeExecutionPolicy private executionPolicy;
    TestnetSavingsVault private sparkVault;
    MainnetSparkVaultAdapter private vaultAdapter;
    MainnetVaultAccount private account;

    function setUp() public {
        vm.warp(1_796_040_657);
        vm.deal(address(this), 10 ether);
        _initTapeOutHarness();
        _bindCommonSwapVectors();

        executionPolicy = new NativeExecutionPolicy(CIRCUIT_ID);

        usdc = new PilotToken("USD Coin", "USDC", 6);
        wokb = new PilotToken("Wrapped OKB", "WOKB", 18);
        usdcFeed = new MockFeed();
        okbFeed = new MockFeed();
        sequencerFeed = new MockFeed();
        sequencerFeed.set(0, block.timestamp - 2 hours, block.timestamp - 10);
        usdcFeed.set(1e8, block.timestamp - 70_000, block.timestamp - 70_000);
        okbFeed.set(84e8, block.timestamp - 600, block.timestamp - 600);

        ChainlinkSwapQuoteSource quoteSource = new ChainlinkSwapQuoteSource(
            address(usdc), address(wokb), address(usdcFeed), address(okbFeed), address(sequencerFeed)
        );
        venue = new TestnetInventoryVenue(address(usdc), address(wokb), 1e18, 84e18);
        swapAdapter = new SinglePoolSwapAdapter(
            address(venue), address(venue), address(usdc), address(wokb), address(quoteSource), 86_400, 500
        );

        sparkVault = new TestnetSavingsVault(IERC20Metadata(address(usdc)));
        vaultAdapter =
            new MainnetSparkVaultAdapter(IMainnetSparkVault(address(sparkVault)), IERC20Metadata(address(usdc)));
        account = new MainnetVaultAccount(
            address(this),
            IMainnetSwapAdapter(address(swapAdapter)),
            IMainnetExecutionPolicy(address(executionPolicy)),
            vaultAdapter
        );

        usdc.mint(address(venue), 100_000e6);
        wokb.mint(address(venue), 1_000e18);
        wokb.mint(address(account), 1e18);
        // Set default cap: 50 USDC max position, >= 0.95 spUSDC per USDC
        account.setVaultDepositLimits(50e6, 0.95e18);
    }

    function test01_SwapGrantNeverAuthorizesVaultOpsAndVaultGrantsAreIndependent() external {
        uint64 exp = uint64(block.timestamp + 1 hours);
        // Grant SWAP on BOTH WOKB and USDC
        account.setGrant(OPERATOR, address(swapAdapter), 5, address(wokb), 0.1e18, 0.2e18, exp);
        account.setGrant(OPERATOR, address(swapAdapter), 5, address(usdc), 50e6, 50e6, exp);

        // Operator swaps 0.05 WOKB -> ~4.1979 USDC
        vm.prank(OPERATOR);
        uint256 usdcOut = account.swapExactIn(address(wokb), 0.05e18, 4_158_000, exp);
        require(usdcOut == 4_197_900);

        // SWAP grants MUST NEVER authorize depositToVault, redeemFromVault, or withdrawFromVault
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.OperatorNotAuthorized.selector);
        account.depositToVault(2e6, 2e6, exp);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.OperatorNotAuthorized.selector);
        account.redeemFromVault(1e6, 1e6, exp);

        // Owner deposits 1 USDC so withdrawFromVault passes quoteWithdraw and hits _charge
        account.depositToVault(1e6, 1e6, exp);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.OperatorNotAuthorized.selector);
        account.withdrawFromVault(0.5e6, 1e6, exp);

        // Grant VAULT_DEPOSIT ONLY -> still cannot redeem or withdraw
        account.setGrant(OPERATOR, address(vaultAdapter), 6, address(usdc), 2e6, 4e6, exp);
        vm.prank(OPERATOR);
        uint256 shares = account.depositToVault(2e6, 2e6, exp);
        require(shares == 2e6);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.OperatorNotAuthorized.selector);
        account.redeemFromVault(1e6, 1e6, exp);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.OperatorNotAuthorized.selector);
        account.withdrawFromVault(0.5e6, 1e6, exp);

        // Grant VAULT_REDEEM ONLY -> cannot withdrawFromVault
        account.setGrant(OPERATOR, address(vaultAdapter), 7, address(sparkVault), 1e6, 1e6, exp);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.OperatorNotAuthorized.selector);
        account.withdrawFromVault(0.5e6, 1e6, exp);

        vm.prank(OPERATOR);
        require(account.redeemFromVault(1e6, 1e6, exp) == 1e6);

        // Grant VAULT_WITHDRAW -> succeeds and debits share budget
        account.setGrant(OPERATOR, address(vaultAdapter), 8, address(sparkVault), 1e6, 1e6, exp);
        vm.prank(OPERATOR);
        require(account.withdrawFromVault(0.5e6, 0.5e6, exp) == 0.5e6);
        (, uint256 remWithdraw,) = account.grants(OPERATOR, address(vaultAdapter), 8, address(sparkVault));
        require(remWithdraw == 0.5e6);
    }

    function test02_SwapThenVaultLifecycleExactAccountingAndZeroApprovals() external {
        uint64 exp = uint64(block.timestamp + 1 hours);
        account.setGrant(OPERATOR, address(swapAdapter), 5, address(wokb), 0.1e18, 0.1e18, exp);
        account.setGrant(OPERATOR, address(vaultAdapter), 6, address(usdc), 4e6, 4e6, exp);
        account.setGrant(OPERATOR, address(vaultAdapter), 7, address(sparkVault), 4e6, 4e6, exp);
        account.setGrant(OPERATOR, address(vaultAdapter), 8, address(sparkVault), 4e6, 4e6, exp);

        vm.prank(OPERATOR);
        uint256 usdcOut = account.swapExactIn(address(wokb), 0.05e18, 4_158_000, exp);
        require(usdcOut == 4_197_900);

        usdc.configureObserver(address(account), address(sparkVault), false, 0);
        vm.prank(OPERATOR);
        uint256 shares = account.depositToVault(3e6, 3e6, exp);
        require(shares == 3e6);
        require(usdc.observedApproval() == 3e6, "exact temporary approval");
        require(usdc.allowance(address(account), address(sparkVault)) == 0, "residual vault approval");

        (uint256 s, uint256 claim, uint256 liqS, uint256 liqA) = account.vaultPosition();
        require(s == 3e6 && claim == 3e6 && liqS == 3e6 && liqA == 3e6);

        vm.prank(OPERATOR);
        uint256 burned = account.withdrawFromVault(1e6, 1e6, exp);
        require(burned == 1e6);

        vm.prank(OPERATOR);
        uint256 redeemed = account.redeemFromVault(2e6, 2e6, exp);
        require(redeemed == 2e6);

        require(sparkVault.balanceOf(address(account)) == 0);
        require(usdc.balanceOf(address(account)) == usdcOut);
        require(usdc.balanceOf(OPERATOR) == 0 && sparkVault.balanceOf(OPERATOR) == 0);
    }

    function test03_TapeOutPolicyCapAndBoundsEnforcedOnVaultDeposit() external {
        uint64 exp = uint64(block.timestamp + 1 hours);
        usdc.mint(address(account), 100e6);
        account.setGrant(OPERATOR, address(vaultAdapter), 6, address(usdc), 60e6, 100e6, exp);

        // Exceeds maxVaultPositionAssets (50 USDC) -> VaultDepositLimit
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.VaultDepositLimit.selector);
        account.depositToVault(51e6, 51e6, exp);

        // minShares > expected -> VaultBounds
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.VaultBounds.selector);
        account.depositToVault(10e6, 10e6 + 1, exp);

        // 101 bps slippage below preview (expected = 10_000_000, 101 bps = 9_899_000) -> TapeOut ExecutionPolicyDenied
        vm.prank(OPERATOR);
        vm.expectRevert(NativeExecutionPolicy.ExecutionPolicyDenied.selector);
        account.depositToVault(10e6, 9_899_000, exp);

        // 100 bps exact boundary -> passes TapeOut EXECUTION circuit
        vm.prank(OPERATOR);
        require(account.depositToVault(10e6, 9_900_000, exp) == 10e6);

        // Zero cap disables deposits completely
        account.setVaultDepositLimits(0, 0);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.VaultDepositLimit.selector);
        account.depositToVault(1e6, 1e6, exp);
    }

    function test04_EmergencyRevokeAndOwnerRecoverySurviveCpuAndVaultOutage() external {
        uint64 exp = uint64(block.timestamp + 1 hours);
        usdc.mint(address(account), 10e6);
        account.setGrant(OPERATOR, address(vaultAdapter), 6, address(usdc), 5e6, 10e6, exp);
        account.setGrant(OPERATOR, address(vaultAdapter), 7, address(sparkVault), 5e6, 10e6, exp);

        vm.prank(OPERATOR);
        uint256 shares = account.depositToVault(4e6, 4e6, exp);
        require(shares == 4e6);

        // Emergency revokeAllOperators blocks both deposit and redeem immediately
        account.revokeAllOperators();
        require(account.operatorCount() == 0 && account.operatorEpoch() == 1);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.OperatorNotAuthorized.selector);
        account.depositToVault(1e6, 1e6, exp);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.OperatorNotAuthorized.selector);
        account.redeemFromVault(1e6, 1e6, exp);

        // Non-owner cannot exitVaultShares or withdraw
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.OwnerOnly.selector);
        account.exitVaultShares(1e6);

        vm.prank(ATTACKER);
        vm.expectRevert(MainnetVaultAccount.OwnerOnly.selector);
        account.withdraw(address(usdc), 1e6);

        // Simulate complete TapeOut CPU outage -> new deposit fails closed, but owner redeem + exitVaultShares + withdraw succeed!
        vm.etch(CPU, hex"00");
        vm.expectRevert(NativeExecutionPolicy.IdentityMismatch.selector);
        account.depositToVault(1e6, 1e6, exp);

        // Owner redeems half via vault while CPU is down
        require(account.redeemFromVault(2e6, 2e6, exp) == 2e6);

        // Simulate vaultAdapter tamper too -> owner STILL exits remaining shares in kind + withdraws idle USDC & WOKB!
        bytes memory origAdapter = address(vaultAdapter).code;
        vm.etch(address(vaultAdapter), hex"00");
        account.exitVaultShares(2e6);
        account.withdraw(address(usdc), 8e6);
        account.withdraw(address(wokb), 1e18);
        require(sparkVault.balanceOf(address(this)) == 2e6);
        require(usdc.balanceOf(address(this)) == 8e6 && wokb.balanceOf(address(this)) == 1e18);
        require(sparkVault.balanceOf(address(account)) == 0 && usdc.balanceOf(address(account)) == 0);

        vm.etch(address(vaultAdapter), origAdapter);
        vm.etch(CPU, TapeOutMainnetFixture.cpuCode());
    }

    function test05_ChainIdAndIdentityPins() external {
        // Testnet chain 1952 rejected
        vm.chainId(1952);
        vm.expectRevert(abi.encodeWithSelector(MainnetSparkVaultAdapter.UnsupportedChain.selector, uint256(1952)));
        new MainnetSparkVaultAdapter(IMainnetSparkVault(address(sparkVault)), IERC20Metadata(address(usdc)));

        vm.expectRevert(abi.encodeWithSelector(MainnetVaultAccount.UnsupportedChain.selector, uint256(1952)));
        new MainnetVaultAccount(
            address(this),
            IMainnetSwapAdapter(address(swapAdapter)),
            IMainnetExecutionPolicy(address(executionPolicy)),
            vaultAdapter
        );

        // Mainnet chain 196 accepted
        vm.chainId(196);
        MainnetSparkVaultAdapter a196 =
            new MainnetSparkVaultAdapter(IMainnetSparkVault(address(sparkVault)), IERC20Metadata(address(usdc)));
        MainnetVaultAccount acc196 = new MainnetVaultAccount(
            address(this),
            IMainnetSwapAdapter(address(swapAdapter)),
            IMainnetExecutionPolicy(address(executionPolicy)),
            a196
        );
        require(acc196.owner() == address(this));
        vm.chainId(31337);

        // Vault implementation change triggers InvalidVaultIdentity
        vm.mockCall(address(sparkVault), abi.encodeWithSignature("getImplementation()"), abi.encode(ATTACKER));
        vm.expectRevert(MainnetSparkVaultAdapter.InvalidVaultIdentity.selector);
        account.vaultPosition();
    }
}
