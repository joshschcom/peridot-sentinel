// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {NativeExecutionPolicy} from "../../src/mainnet/NativeExecutionPolicy.sol";
import {NativeVaultPolicy} from "../../src/mainnet/NativeVaultPolicy.sol";
import {IMainnetSwapAdapter, IMainnetExecutionPolicy} from "../../src/mainnet/MainnetSentinelAccount.sol";
import {IMainnetSparkVault, MainnetSparkVaultAdapter} from "../../src/mainnet/MainnetSparkVaultAdapter.sol";
import {MainnetVaultAccount, IMainnetVaultPolicy} from "../../src/mainnet/MainnetVaultAccount.sol";
import {SinglePoolSwapAdapter} from "../../src/swap/SinglePoolSwapAdapter.sol";
import {ChainlinkSwapQuoteSource} from "../../src/swap/ChainlinkSwapQuoteSource.sol";
import {TestnetInventoryVenue} from "../../src/swap/TestnetInventoryVenue.sol";
import {TestnetSavingsVault} from "../../src/vault/TestnetSavingsVault.sol";
import {MockFeed, PilotToken, TapeOutOfflineHarness} from "./MainnetPilotReleaseChecks.t.sol";
import {TapeOutMainnetFixture} from "./TapeOutMainnetFixture.sol";

/// @notice Comprehensive Foundry tests for dedicated NativeVaultPolicy (VAULT_POLICY_V1 66-gate NAND circuit),
/// MainnetSparkVaultAdapter, and MainnetVaultAccount covering all 11 Spark ERC-4626 P1 safety checks.
contract MainnetSparkVaultTest is TapeOutOfflineHarness {
    address private constant OPERATOR = address(0xB0B);
    address private constant ATTACKER = address(0xBAD);
    uint256 private constant VAULT_CIRCUIT_ID = 5;

    uint256 private refVaultCircuitId;
    bytes private vaultNetlist;

    PilotToken private usdc;
    PilotToken private wokb;
    MockFeed private usdcFeed;
    MockFeed private okbFeed;
    MockFeed private sequencerFeed;
    TestnetInventoryVenue private venue;
    SinglePoolSwapAdapter private swapAdapter;
    NativeExecutionPolicy private executionPolicy;
    NativeVaultPolicy private vaultPolicy;
    TestnetSavingsVault private sparkVault;
    MainnetSparkVaultAdapter private vaultAdapter;
    MainnetVaultAccount private account;

    function setUp() public {
        vm.warp(1_796_064_986);
        vm.deal(address(this), 10 ether);
        _initTapeOutHarness();
        _bindCommonSwapVectors();

        // Register dedicated 66-gate VAULT_POLICY_V1 netlist on local reference interpreter & wire circuit #5
        vaultNetlist = vm.parseJsonBytes(vm.readFile("policy/vault.json"), ".netlist");
        refVaultCircuitId = refCpu.addReferenceCircuit(vaultNetlist);
        _wireVaultCircuitMocks();
        _bindCommonVaultVectors();

        executionPolicy = new NativeExecutionPolicy(CIRCUIT_ID);
        vaultPolicy = new NativeVaultPolicy(VAULT_CIRCUIT_ID);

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
            IMainnetVaultPolicy(address(vaultPolicy)),
            vaultAdapter
        );

        usdc.mint(address(venue), 100_000e6);
        wokb.mint(address(venue), 1_000e18);
        wokb.mint(address(account), 1e18);
        account.setVaultDepositLimits(50e6, 0.95e18);
    }

    function _wireVaultCircuitMocks() private {
        vm.mockCall(
            CPU,
            abi.encodeWithSignature("circuitInfo(uint256)", VAULT_CIRCUIT_ID),
            abi.encode(uint32(20), uint32(1), uint32(0), uint32(66))
        );
        vm.mockCall(CPU, abi.encodeWithSignature("netlist(uint256)", VAULT_CIRCUIT_ID), abi.encode(vaultNetlist));
    }

    function _bindVaultEvalVector(uint8 op, uint8 checks, uint16 slippageBps) private {
        bytes memory ctx = abi.encodePacked(uint8(op | (checks << 4)), uint8(slippageBps), uint8(slippageBps >> 8));
        bytes memory out = refCpu.eval(refVaultCircuitId, ctx);
        vm.mockCall(CPU, abi.encodeWithSignature("eval(uint256,bytes)", VAULT_CIRCUIT_ID, ctx), abi.encode(out));
    }

    function _bindCommonVaultVectors() private {
        for (uint8 op = 0; op < 16; ++op) {
            _bindVaultEvalVector(op, 0x0f, 0);
        }
        for (uint8 op = 6; op <= 8; ++op) {
            for (uint16 bps = 0; bps <= 105; ++bps) {
                _bindVaultEvalVector(op, 0x0f, bps);
            }
            for (uint8 i = 0; i < 4; ++i) {
                _bindVaultEvalVector(op, 0x0f ^ (uint8(1) << i), 0);
            }
        }
    }

    function test01_NativeVaultPolicyOpsSafetyBitsCrossCircuitIsolationAndMalformedReturns() external {
        // Ops 6, 7, 8 allowed; SWAP=5 and all other ops 0..4, 9..15 rejected by VAULT_POLICY_V1
        for (uint8 op = 0; op < 16; ++op) {
            if (op == 6 || op == 7 || op == 8) {
                vaultPolicy.enforceVault(op, 0x0f, 0);
                vaultPolicy.enforceVault(op, 0x0f, 100);
                vm.expectRevert(NativeVaultPolicy.VaultPolicyDenied.selector);
                vaultPolicy.enforceVault(op, 0x0f, 101);
            } else {
                vm.expectRevert(NativeVaultPolicy.VaultPolicyDenied.selector);
                vaultPolicy.enforceVault(op, 0x0f, 0);
            }
        }

        // Cross-circuit isolation: executionPolicy allows SWAP=5 while vaultPolicy rejects SWAP=5
        executionPolicy.enforceSwap(0x0f, 0);
        vm.expectRevert(NativeVaultPolicy.VaultPolicyDenied.selector);
        vaultPolicy.enforceVault(5, 0x0f, 0);

        // Missing any safety bit rejected for all vault ops
        for (uint8 op = 6; op <= 8; ++op) {
            for (uint8 i = 0; i < 4; ++i) {
                vm.expectRevert(NativeVaultPolicy.VaultPolicyDenied.selector);
                vaultPolicy.enforceVault(op, 0x0f ^ (uint8(1) << i), 0);
            }
        }

        // Invalid context bounds
        vm.expectRevert(NativeVaultPolicy.InvalidContext.selector);
        vaultPolicy.encodeVault(16, 15, 0);
        vm.expectRevert(NativeVaultPolicy.InvalidContext.selector);
        vaultPolicy.encodeVault(6, 16, 0);
        vm.expectRevert(NativeVaultPolicy.InvalidContext.selector);
        vaultPolicy.encodeVault(6, 15, 1024);

        // Malformed CPU eval returns fail closed with VaultEvaluationFailed()
        bytes4 evalSel = bytes4(keccak256("eval(uint256,bytes)"));
        vm.clearMockedCalls();
        _wireStandardTapeOutMocks();
        _wireVaultCircuitMocks();

        vm.mockCallRevert(CPU, abi.encodePacked(evalSel), bytes(""));
        vm.expectRevert(NativeVaultPolicy.VaultEvaluationFailed.selector);
        vaultPolicy.enforceVault(6, 0x0f, 0);

        vm.mockCall(CPU, abi.encodePacked(evalSel), hex"01");
        vm.expectRevert(NativeVaultPolicy.VaultEvaluationFailed.selector);
        vaultPolicy.enforceVault(6, 0x0f, 0);

        vm.mockCall(CPU, abi.encodePacked(evalSel), abi.encode(hex"02"));
        vm.expectRevert(NativeVaultPolicy.VaultEvaluationFailed.selector);
        vaultPolicy.enforceVault(6, 0x0f, 0);

        vm.mockCall(CPU, abi.encodePacked(evalSel), bytes.concat(abi.encode(hex"01"), abi.encode(uint256(0))));
        vm.expectRevert(NativeVaultPolicy.VaultEvaluationFailed.selector);
        vaultPolicy.enforceVault(6, 0x0f, 0);
    }

    function testFuzz_VaultPolicyOpAndSlippageBoundaries(uint8 opRaw, uint16 bpsRaw) external {
        uint8 op = opRaw % 16;
        uint16 bps = uint16(uint256(bpsRaw) % 1024);
        _bindVaultEvalVector(op, 0x0f, bps);
        bool shouldAllow = (op == 6 || op == 7 || op == 8) && bps <= 100;
        if (shouldAllow) {
            vaultPolicy.enforceVault(op, 0x0f, bps);
        } else {
            vm.expectRevert(NativeVaultPolicy.VaultPolicyDenied.selector);
            vaultPolicy.enforceVault(op, 0x0f, bps);
        }
    }

    function test02_SwapGrantNeverAuthorizesVaultOpsAndVaultGrantsAreIndependent() external {
        uint64 exp = uint64(block.timestamp + 1 hours);
        account.setGrant(OPERATOR, address(swapAdapter), 5, address(wokb), 0.1e18, 0.2e18, exp);
        account.setGrant(OPERATOR, address(swapAdapter), 5, address(usdc), 50e6, 50e6, exp);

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

        account.depositToVault(1e6, 1e6, exp);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.OperatorNotAuthorized.selector);
        account.withdrawFromVault(0.5e6, 0.5e6, exp);

        // Grant VAULT_DEPOSIT (1.50 per-call / 2.00 cumulative) -> excess per-call rejected, deposit succeeds, cannot redeem/withdraw
        account.setGrant(OPERATOR, address(vaultAdapter), 6, address(usdc), 1_500_000, 2_000_000, exp);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.BudgetExceeded.selector);
        account.depositToVault(1_600_000, 1_600_000, exp);

        vm.prank(OPERATOR);
        require(account.depositToVault(1_500_000, 1_500_000, exp) == 1_500_000);
        (, uint256 remDep,) = account.grants(OPERATOR, address(vaultAdapter), 6, address(usdc));
        require(remDep == 500_000);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.BudgetExceeded.selector);
        account.depositToVault(600_000, 600_000, exp);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.OperatorNotAuthorized.selector);
        account.redeemFromVault(1e6, 1e6, exp);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.OperatorNotAuthorized.selector);
        account.withdrawFromVault(0.5e6, 0.5e6, exp);

        // Grant VAULT_REDEEM ONLY -> cannot withdrawFromVault
        account.setGrant(OPERATOR, address(vaultAdapter), 7, address(sparkVault), 1e6, 1e6, exp);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.OperatorNotAuthorized.selector);
        account.withdrawFromVault(0.5e6, 0.5e6, exp);

        vm.prank(OPERATOR);
        require(account.redeemFromVault(1e6, 1e6, exp) == 1e6);

        // Grant VAULT_WITHDRAW -> succeeds and debits share budget
        account.setGrant(OPERATOR, address(vaultAdapter), 8, address(sparkVault), 1e6, 1e6, exp);
        vm.prank(OPERATOR);
        require(account.withdrawFromVault(0.5e6, 0.5e6, exp) == 0.5e6);
        (, uint256 remWithdraw,) = account.grants(OPERATOR, address(vaultAdapter), 8, address(sparkVault));
        require(remWithdraw == 0.5e6);
    }

    function test03_SwapThenVaultLifecycleExactAccountingAndZeroApprovals() external {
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

    function test04_DedicatedVaultPolicyEnforcedAcrossDepositRedeemAndWithdraw() external {
        uint64 exp = uint64(block.timestamp + 1 hours);
        usdc.mint(address(account), 100e6);
        account.setGrant(OPERATOR, address(vaultAdapter), 6, address(usdc), 60e6, 100e6, exp);
        account.setGrant(OPERATOR, address(vaultAdapter), 7, address(sparkVault), 20e6, 20e6, exp);
        account.setGrant(OPERATOR, address(vaultAdapter), 8, address(sparkVault), 20e6, 20e6, exp);

        // Exceeds maxVaultPositionAssets -> VaultDepositLimit
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.VaultDepositLimit.selector);
        account.depositToVault(51e6, 51e6, exp);

        // depositToVault: 101 bps denied by NativeVaultPolicy (VaultPolicyDenied), 100 bps allowed
        vm.prank(OPERATOR);
        vm.expectRevert(NativeVaultPolicy.VaultPolicyDenied.selector);
        account.depositToVault(10e6, 9_899_000, exp);

        vm.prank(OPERATOR);
        require(account.depositToVault(10e6, 9_900_000, exp) == 10e6);

        // redeemFromVault: 101 bps denied by NativeVaultPolicy (VaultPolicyDenied), 100 bps allowed
        vm.prank(OPERATOR);
        vm.expectRevert(NativeVaultPolicy.VaultPolicyDenied.selector);
        account.redeemFromVault(5e6, 4_949_500, exp);

        vm.prank(OPERATOR);
        require(account.redeemFromVault(5e6, 4_950_000, exp) == 5e6);

        // withdrawFromVault: huge maxShares (type(uint256).max) reverts SlippageExceeded (no mulDiv overflow)
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.SlippageExceeded.selector);
        account.withdrawFromVault(2e6, type(uint256).max, exp);

        // withdrawFromVault: 101 bps excess maxShares denied by NativeVaultPolicy (VaultPolicyDenied), 100 bps allowed
        vm.prank(OPERATOR);
        vm.expectRevert(NativeVaultPolicy.VaultPolicyDenied.selector);
        account.withdrawFromVault(2e6, 2_020_200, exp); // +101 bps

        vm.prank(OPERATOR);
        require(account.withdrawFromVault(2e6, 2_020_000, exp) == 2e6); // +100 bps

        // Zero cap disables deposits
        account.setVaultDepositLimits(0, 0);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.VaultDepositLimit.selector);
        account.depositToVault(1e6, 1e6, exp);
    }

    function test05_EmergencyRevokeAndOwnerRecoverySurviveCpuAndVaultOutage() external {
        uint64 exp = uint64(block.timestamp + 1 hours);
        usdc.mint(address(account), 10e6);
        account.setGrant(OPERATOR, address(vaultAdapter), 6, address(usdc), 5e6, 10e6, exp);
        account.setGrant(OPERATOR, address(vaultAdapter), 7, address(sparkVault), 5e6, 10e6, exp);

        vm.prank(OPERATOR);
        require(account.depositToVault(4e6, 4e6, exp) == 4e6);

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

        // Complete TapeOut CPU outage -> vault deposit & redeem fail closed (IdentityMismatch),
        // while owner exitVaultShares() + withdraw() STILL succeed 100%!
        vm.etch(CPU, hex"00");
        vm.expectRevert(NativeVaultPolicy.IdentityMismatch.selector);
        account.depositToVault(1e6, 1e6, exp);

        vm.expectRevert(NativeVaultPolicy.IdentityMismatch.selector);
        account.redeemFromVault(1e6, 1e6, exp);

        // Simulate vaultAdapter tamper too -> owner STILL exits 100% of shares in kind + withdraws idle USDC & WOKB!
        bytes memory origAdapter = address(vaultAdapter).code;
        vm.etch(address(vaultAdapter), hex"00");
        account.exitVaultShares(4e6);
        account.withdraw(address(usdc), 6e6);
        account.withdraw(address(wokb), 1e18);
        require(sparkVault.balanceOf(address(this)) == 4e6);
        require(usdc.balanceOf(address(this)) == 6e6 && wokb.balanceOf(address(this)) == 1e18);
        require(sparkVault.balanceOf(address(account)) == 0 && usdc.balanceOf(address(account)) == 0);

        vm.etch(address(vaultAdapter), origAdapter);
        vm.etch(CPU, TapeOutMainnetFixture.cpuCode());
    }

    function test06_ChainIdAndIdentityPinsAndDistinctPolicies() external {
        // Testnet chain 1952 rejected
        vm.chainId(1952);
        vm.expectRevert(abi.encodeWithSelector(NativeVaultPolicy.UnsupportedChain.selector, uint256(1952)));
        new NativeVaultPolicy(VAULT_CIRCUIT_ID);

        vm.expectRevert(abi.encodeWithSelector(MainnetSparkVaultAdapter.UnsupportedChain.selector, uint256(1952)));
        new MainnetSparkVaultAdapter(IMainnetSparkVault(address(sparkVault)), IERC20Metadata(address(usdc)));

        vm.expectRevert(abi.encodeWithSelector(MainnetVaultAccount.UnsupportedChain.selector, uint256(1952)));
        new MainnetVaultAccount(
            address(this),
            IMainnetSwapAdapter(address(swapAdapter)),
            IMainnetExecutionPolicy(address(executionPolicy)),
            IMainnetVaultPolicy(address(vaultPolicy)),
            vaultAdapter
        );

        // Mainnet chain 196 accepted
        vm.chainId(196);
        NativeVaultPolicy vp196 = new NativeVaultPolicy(VAULT_CIRCUIT_ID);
        MainnetSparkVaultAdapter a196 =
            new MainnetSparkVaultAdapter(IMainnetSparkVault(address(sparkVault)), IERC20Metadata(address(usdc)));
        MainnetVaultAccount acc196 = new MainnetVaultAccount(
            address(this),
            IMainnetSwapAdapter(address(swapAdapter)),
            IMainnetExecutionPolicy(address(executionPolicy)),
            IMainnetVaultPolicy(address(vp196)),
            a196
        );
        require(acc196.owner() == address(this));
        vm.chainId(31337);

        // Constructor rejects wiring executionPolicy as vaultPolicy (must be distinct contracts)
        vm.expectRevert(MainnetVaultAccount.InvalidConfiguration.selector);
        new MainnetVaultAccount(
            address(this),
            IMainnetSwapAdapter(address(swapAdapter)),
            IMainnetExecutionPolicy(address(executionPolicy)),
            IMainnetVaultPolicy(address(executionPolicy)),
            vaultAdapter
        );

        // NativeVaultPolicy rejects wrong netlist / wrong circuit (#1 EXECUTION_V2 has 59 gates, not 66)
        vm.expectRevert(NativeVaultPolicy.InvalidCircuit.selector);
        new NativeVaultPolicy(CIRCUIT_ID);

        // Vault implementation change triggers InvalidVaultIdentity
        vm.mockCall(address(sparkVault), abi.encodeWithSignature("getImplementation()"), abi.encode(ATTACKER));
        vm.expectRevert(MainnetSparkVaultAdapter.InvalidVaultIdentity.selector);
        account.vaultPosition();
    }

    /// @notice Explicitly verifies ChatGPT Section 4 requirement: granting BOTH deposit and redeem
    /// to the same operator never overwrites, silently broadens, or resets the other grant.
    function test07_SameOperatorDualGrantsNeverOverwriteBroadenOrResetEachOther() external {
        usdc.mint(address(account), 5e6);
        uint64 expDeposit = uint64(block.timestamp + 1 days);
        uint64 expRedeem = uint64(block.timestamp + 2 days);

        // 1. Grant VAULT_DEPOSIT first
        account.setGrant(OPERATOR, address(vaultAdapter), account.VAULT_DEPOSIT(), address(usdc), 1_500_000, 2_000_000, expDeposit);
        require(account.operatorCount() == 1);

        // 2. Grant VAULT_REDEEM to the SAME operator with different limits & expiry
        account.setGrant(OPERATOR, address(vaultAdapter), account.VAULT_REDEEM(), address(sparkVault), 1_000_000, 1_500_000, expRedeem);
        require(account.operatorCount() == 1);

        // Assert VAULT_DEPOSIT was NOT overwritten, broadened, or reset
        (uint256 depMax, uint256 depRem, uint64 depExp) =
            account.grants(OPERATOR, address(vaultAdapter), account.VAULT_DEPOSIT(), address(usdc));
        (uint256 redMax, uint256 redRem, uint64 redExp) =
            account.grants(OPERATOR, address(vaultAdapter), account.VAULT_REDEEM(), address(sparkVault));
        require(depMax == 1_500_000 && depRem == 2_000_000 && depExp == expDeposit);
        require(redMax == 1_000_000 && redRem == 1_500_000 && redExp == expRedeem);

        // 3. Spending VAULT_DEPOSIT does NOT alter VAULT_REDEEM
        vm.prank(OPERATOR);
        uint256 mintedShares = account.depositToVault(1_000_000, 1_000_000, expDeposit);
        require(mintedShares == 1_000_000);
        (, depRem,) = account.grants(OPERATOR, address(vaultAdapter), account.VAULT_DEPOSIT(), address(usdc));
        (, redRem,) = account.grants(OPERATOR, address(vaultAdapter), account.VAULT_REDEEM(), address(sparkVault));
        require(depRem == 1_000_000 && redRem == 1_500_000);

        // 4. Updating VAULT_DEPOSIT does NOT reset or broaden VAULT_REDEEM
        account.setGrant(OPERATOR, address(vaultAdapter), account.VAULT_DEPOSIT(), address(usdc), 800_000, 1_200_000, expDeposit + 100);
        (redMax, redRem, redExp) = account.grants(OPERATOR, address(vaultAdapter), account.VAULT_REDEEM(), address(sparkVault));
        require(redMax == 1_000_000 && redRem == 1_500_000 && redExp == expRedeem);

        // 5. Spending VAULT_REDEEM does NOT alter VAULT_DEPOSIT
        vm.prank(OPERATOR);
        uint256 redeemedAssets = account.redeemFromVault(500_000, 500_000, expRedeem);
        require(redeemedAssets == 500_000);
        (, depRem,) = account.grants(OPERATOR, address(vaultAdapter), account.VAULT_DEPOSIT(), address(usdc));
        (, redRem,) = account.grants(OPERATOR, address(vaultAdapter), account.VAULT_REDEEM(), address(sparkVault));
        require(depRem == 1_200_000 && redRem == 1_000_000);

        // 6. Revoking VAULT_DEPOSIT leaves VAULT_REDEEM intact and active; revoking both drops operatorCount to 0
        account.revokeGrant(OPERATOR, address(vaultAdapter), account.VAULT_DEPOSIT(), address(usdc));
        require(account.operatorCount() == 1);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetVaultAccount.OperatorNotAuthorized.selector);
        account.depositToVault(100_000, 100_000, expDeposit);

        vm.prank(OPERATOR);
        account.redeemFromVault(500_000, 500_000, expRedeem);
        (, redRem,) = account.grants(OPERATOR, address(vaultAdapter), account.VAULT_REDEEM(), address(sparkVault));
        require(redRem == 500_000);

        account.revokeGrant(OPERATOR, address(vaultAdapter), account.VAULT_REDEEM(), address(sparkVault));
        require(account.operatorCount() == 0);
    }
}
