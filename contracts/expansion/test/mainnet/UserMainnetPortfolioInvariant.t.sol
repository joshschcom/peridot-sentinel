// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {NativeExecutionPolicy} from "../../src/mainnet/NativeExecutionPolicy.sol";
import {NativeVaultPolicy} from "../../src/mainnet/NativeVaultPolicy.sol";
import {NativeAavePolicy} from "../../src/mainnet/NativeAavePolicy.sol";
import {IMainnetExecutionPolicy, IMainnetSwapAdapter} from "../../src/mainnet/MainnetSentinelAccount.sol";
import {IMainnetSparkVault, MainnetSparkVaultAdapter} from "../../src/mainnet/MainnetSparkVaultAdapter.sol";
import {IMainnetVaultPolicy} from "../../src/mainnet/MainnetVaultAccount.sol";
import {
    IAavePoolAddressesProvider,
    IAaveProtocolDataProvider,
    MainnetAaveV3Adapter
} from "../../src/mainnet/MainnetAaveV3Adapter.sol";
import {IMainnetAavePolicy} from "../../src/mainnet/MainnetAaveAccount.sol";
import {UserMainnetPortfolioAccount} from "../../src/mainnet/UserMainnetPortfolioAccount.sol";
import {MainnetAccountFactory} from "../../src/mainnet/MainnetAccountFactory.sol";
import {SinglePoolSwapAdapter} from "../../src/swap/SinglePoolSwapAdapter.sol";
import {ChainlinkSwapQuoteSource} from "../../src/swap/ChainlinkSwapQuoteSource.sol";
import {TestnetInventoryVenue} from "../../src/swap/TestnetInventoryVenue.sol";
import {TestnetSavingsVault} from "../../src/vault/TestnetSavingsVault.sol";
import {MainnetVm, MockFeed, PilotToken, TapeOutOfflineHarness} from "./MainnetPilotReleaseChecks.t.sol";
import {
    MockAaveAToken,
    MockAaveDataProvider,
    MockAavePool,
    MockAavePoolImpl,
    MockAaveProvider
} from "./MainnetAaveV3.t.sol";

/// @notice ERC-20 mock capable of simulating USDT-style non-zero approve guards, silent allowance drift,
/// and fee-on-transfer withdrawal shortfalls to verify hardening assertions in UserMainnetPortfolioAccount.
contract AdversarialERC20 is ERC20 {
    uint8 private immutable dec;
    bool public requireZeroBeforeNonZero;
    bool public corruptNextApprove;
    bool public blockZeroReset;
    uint256 public transferFeeWei;

    constructor(string memory name_, string memory symbol_, uint8 decimals_) ERC20(name_, symbol_) {
        dec = decimals_;
    }

    function decimals() public view override returns (uint8) {
        return dec;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function setFaults(bool requireZero_, bool corruptApprove_, bool blockZero_, uint256 feeWei_) external {
        requireZeroBeforeNonZero = requireZero_;
        corruptNextApprove = corruptApprove_;
        blockZeroReset = blockZero_;
        transferFeeWei = feeWei_;
    }

    function forceAllowance(address holder, address spender, uint256 amount) external {
        _approve(holder, spender, amount);
    }

    function approve(address spender, uint256 amount) public override returns (bool) {
        if (blockZeroReset && amount == 0) {
            return true; // silently leaves allowance non-zero
        }
        if (requireZeroBeforeNonZero && amount != 0 && allowance(msg.sender, spender) != 0) {
            revert("USDT: reset to zero first");
        }
        if (corruptNextApprove && amount != 0) {
            corruptNextApprove = false;
            super.approve(spender, amount - 1);
            return true;
        }
        return super.approve(spender, amount);
    }

    function transfer(address to, uint256 amount) public override returns (bool) {
        if (transferFeeWei > 0 && amount > transferFeeWei) {
            _burn(msg.sender, transferFeeWei);
            return super.transfer(to, amount - transferFeeWei);
        }
        return super.transfer(to, amount);
    }
}

/// @notice Offline stateful fuzz handler for MainnetAccountFactory + UserMainnetPortfolioAccount.
/// Exercises multi-user isolation, 10-account capped beta, deterministic clones, operator grants,
/// cross-operation isolation, revocations, exact expiry boundaries, Spark & Aave accounting,
/// and zero factory/admin/attacker custody across arbitrary call sequences.
contract UserPortfolioInvariantHandler {
    MainnetVm private constant vm = MainnetVm(address(uint160(uint256(keccak256("hevm cheat code")))));

    address public constant ADMIN = address(0xAD01);
    address public constant ALICE = address(0xA11CE);
    address public constant BOB = address(0xB0B01);
    address public constant OP_SWAP = address(0x0901);
    address public constant OP_YIELD = address(0x0902);
    address public constant REVOKED_OP = address(0x0903);
    address public constant ATTACKER = address(0xBAD01);

    uint256 public constant INITIAL_WOKB_PER_USER = 50e18;
    uint256 public constant INITIAL_USDC_PER_USER = 20_000e6;

    MainnetAccountFactory public immutable factory;
    UserMainnetPortfolioAccount public immutable impl;
    UserMainnetPortfolioAccount[2] public accounts;
    address[2] public owners;
    address[3] public operators;

    PilotToken public immutable usdc;
    PilotToken public immutable wokb;
    MockFeed public immutable usdcFeed;
    MockFeed public immutable okbFeed;
    SinglePoolSwapAdapter public immutable swapAdapter;
    TestnetSavingsVault public immutable sparkVault;
    MainnetSparkVaultAdapter public immutable sparkAdapter;
    MockAavePool public immutable aavePool;
    MockAaveAToken public immutable aToken;
    MainnetAaveV3Adapter public immutable aaveAdapter;

    struct GrantModel {
        uint256 maxPerCall;
        uint256 remaining;
        uint64 expiry;
    }

    // [userIdx 0..1][opIdx 0..2][routeIdx 0..5]
    // routeIdx: 0=SWAP WOKB, 1=SWAP USDC, 2=VAULT_DEPOSIT, 3=VAULT_REDEEM, 4=AAVE_SUPPLY, 5=AAVE_WITHDRAW
    mapping(uint8 => mapping(uint8 => mapping(uint8 => GrantModel))) public grantModel;

    // Track all accounts created through the factory (index 0..accountCount-1)
    address[] public deployedUsers;
    address[] public deployedClones;
    uint256 public nextCandidateIdx = 2;

    // Exact per-user conservation accounting
    uint256[2] public totalWokbSwappedIn;
    uint256[2] public totalUsdcSwappedOut;
    uint256[2] public totalUsdcToSpark;
    uint256[2] public totalSharesMinted;
    uint256[2] public totalSharesRedeemed;
    uint256[2] public totalUsdcFromSpark;
    uint256[2] public totalUsdcToAave;
    uint256[2] public totalATokensMinted;
    uint256[2] public totalUsdcFromAave;
    uint256[2] public totalATokensBurned;
    uint256[2] public totalOwnerWithdrawnWokb;
    uint256[2] public totalOwnerWithdrawnUsdc;
    uint256[2] public totalOwnerExitedShares;
    uint256[2] public totalOwnerExitedATokens;
    uint256[2] public expectedEpoch;

    // Coverage buckets
    uint256 public factoryCapRejections;
    uint256 public factoryAllowlistRejections;
    uint256 public implReinitRejections;
    uint256 public successfulSwaps;
    uint256 public successfulSparkOps;
    uint256 public successfulAaveOps;
    uint256 public crossOpRejections;
    uint256 public crossUserRejections;
    uint256 public adminCustodyRejections;
    uint256 public attackerWithdrawRejections;
    uint256 public revokedOpRejections;
    uint256 public expiredBoundaryRejections;
    uint256 public policySlippageRejections;
    uint256 public ownerRecoveries;

    constructor(
        MainnetAccountFactory factory_,
        UserMainnetPortfolioAccount impl_,
        UserMainnetPortfolioAccount aliceAcct_,
        UserMainnetPortfolioAccount bobAcct_,
        PilotToken usdc_,
        PilotToken wokb_,
        MockFeed usdcFeed_,
        MockFeed okbFeed_,
        SinglePoolSwapAdapter swapAdapter_,
        TestnetSavingsVault sparkVault_,
        MainnetSparkVaultAdapter sparkAdapter_,
        MockAavePool aavePool_,
        MockAaveAToken aToken_,
        MainnetAaveV3Adapter aaveAdapter_
    ) {
        factory = factory_;
        impl = impl_;
        accounts[0] = aliceAcct_;
        accounts[1] = bobAcct_;
        owners[0] = ALICE;
        owners[1] = BOB;
        operators[0] = OP_SWAP;
        operators[1] = OP_YIELD;
        operators[2] = REVOKED_OP;

        usdc = usdc_;
        wokb = wokb_;
        usdcFeed = usdcFeed_;
        okbFeed = okbFeed_;
        swapAdapter = swapAdapter_;
        sparkVault = sparkVault_;
        sparkAdapter = sparkAdapter_;
        aavePool = aavePool_;
        aToken = aToken_;
        aaveAdapter = aaveAdapter_;

        deployedUsers.push(ALICE);
        deployedClones.push(address(aliceAcct_));
        deployedUsers.push(BOB);
        deployedClones.push(address(bobAcct_));
    }

    function deployedCount() external view returns (uint256) {
        return deployedUsers.length;
    }

    function _routeParams(uint8 routeIdx) private view returns (address adapter, uint8 op, address inputAsset) {
        if (routeIdx == 0) return (address(swapAdapter), 5, address(wokb));
        if (routeIdx == 1) return (address(swapAdapter), 5, address(usdc));
        if (routeIdx == 2) return (address(sparkAdapter), 6, address(usdc));
        if (routeIdx == 3) return (address(sparkAdapter), 7, address(sparkVault));
        if (routeIdx == 4) return (address(aaveAdapter), 9, address(usdc));
        return (address(aaveAdapter), 10, address(aToken));
    }

    function _userIdx(bool isBob) private pure returns (uint8) {
        return isBob ? 1 : 0;
    }

    // -------------------------------------------------------------------------
    // Factory Beta Cap, Allowlist, Determinism & Implementation Lock Actions
    // -------------------------------------------------------------------------

    function createNextBetaAccount(bool allowlistFirst) external {
        uint256 idx = nextCandidateIdx;
        if (idx > 14) idx = 2 + (idx % 13);
        address candidate = address(uint160(0xBEEF0000 + idx));

        // Always confirm implementation cannot be re-initialized
        vm.prank(candidate);
        try impl.initialize(candidate) {
            revert("impl reinit unexpectedly succeeded");
        } catch (bytes memory err) {
            require(bytes4(err) == UserMainnetPortfolioAccount.AlreadyInitialized.selector, "wrong impl err");
            ++implReinitRejections;
        }

        if (factory.accountOf(candidate) != address(0)) {
            vm.prank(candidate);
            try factory.createAccount() returns (address) {
                revert("duplicate create succeeded");
            } catch (bytes memory err) {
                require(bytes4(err) == MainnetAccountFactory.AccountAlreadyExists.selector, "wrong dup err");
            }
            return;
        }

        if (!allowlistFirst && !factory.isBetaParticipant(candidate)) {
            vm.prank(candidate);
            try factory.createAccount() returns (address) {
                revert("unlisted create succeeded");
            } catch (bytes memory err) {
                require(bytes4(err) == MainnetAccountFactory.BetaAccessRequired.selector, "wrong beta err");
                ++factoryAllowlistRejections;
            }
            return;
        }

        vm.prank(ADMIN);
        factory.setBetaParticipant(candidate, true);

        address predicted = factory.predictAccount(candidate);
        uint256 beforeCount = factory.accountCount();
        vm.prank(candidate);
        try factory.createAccount() returns (address created) {
            require(beforeCount < factory.maxAccounts(), "exceeded maxAccounts");
            require(created == predicted, "predict mismatch");
            require(UserMainnetPortfolioAccount(created).owner() == candidate, "clone owner mismatch");
            deployedUsers.push(candidate);
            deployedClones.push(created);
            ++nextCandidateIdx;
        } catch (bytes memory err) {
            require(beforeCount >= factory.maxAccounts(), "unexpected cap revert");
            require(bytes4(err) == MainnetAccountFactory.BetaCapReached.selector, "wrong cap err");
            ++factoryCapRejections;
            ++nextCandidateIdx;
        }
    }

    // -------------------------------------------------------------------------
    // Grant Management & Revocation Actions
    // -------------------------------------------------------------------------

    function setGrant(bool isBob, uint8 opRaw, uint8 routeRaw, uint32 perCallRaw, uint32 extraRaw, uint16 ttlRaw)
        external
    {
        uint8 u = _userIdx(isBob);
        uint8 opIdx = opRaw % 3;
        uint8 routeIdx = routeRaw % 6;
        (address adapter, uint8 op, address inputAsset) = _routeParams(routeIdx);

        uint256 unit = (routeIdx == 0) ? 0.01e18 : 10e6;
        uint256 perCall = (1 + (uint256(perCallRaw) % 10)) * unit;
        uint256 cumulative = perCall + (uint256(extraRaw) % 20) * unit;
        uint64 expiry = uint64(block.timestamp + 60 + (uint256(ttlRaw) % 600));

        vm.prank(owners[u]);
        accounts[u].setGrant(operators[opIdx], adapter, op, inputAsset, perCall, cumulative, expiry);
        grantModel[u][opIdx][routeIdx] = GrantModel(perCall, cumulative, expiry);
    }

    function revokeSingleGrant(bool isBob, uint8 opRaw, uint8 routeRaw) external {
        uint8 u = _userIdx(isBob);
        uint8 opIdx = opRaw % 3;
        uint8 routeIdx = routeRaw % 6;
        (address adapter, uint8 op, address inputAsset) = _routeParams(routeIdx);

        vm.prank(owners[u]);
        accounts[u].revokeGrant(operators[opIdx], adapter, op, inputAsset);
        delete grantModel[u][opIdx][routeIdx];
    }

    function revokeAll(bool isBob) external {
        uint8 u = _userIdx(isBob);
        vm.prank(owners[u]);
        accounts[u].revokeAllOperators();
        ++expectedEpoch[u];
        for (uint8 opIdx; opIdx < 3; ++opIdx) {
            for (uint8 r; r < 6; ++r) {
                delete grantModel[u][opIdx][r];
            }
        }
    }

    function advanceTime(uint16 stepRaw) external {
        uint256 step = 1 + (uint256(stepRaw) % 400);
        vm.warp(block.timestamp + step);
        usdcFeed.set(1e8, block.timestamp - 30, block.timestamp - 30);
        okbFeed.set(84e8, block.timestamp - 10, block.timestamp - 10);
    }

    // -------------------------------------------------------------------------
    // Swap, Spark, and Aave Operations (Owner & Delegated Operator)
    // -------------------------------------------------------------------------

    function executeSwap(bool isBob, bool asOwner, uint8 opRaw, uint16 amountRaw, bool push101Bps) external {
        uint8 u = _userIdx(isBob);
        UserMainnetPortfolioAccount acct = accounts[u];
        uint256 avail = wokb.balanceOf(address(acct));
        if (avail < 0.01e18) return;

        uint256 amountIn = (1 + (uint256(amountRaw) % 10)) * 0.01e18;
        if (amountIn > avail) amountIn = avail;

        (uint256 expected,,) = swapAdapter.executionQuote(address(wokb), amountIn);
        uint256 minOut = push101Bps ? (expected * 9899) / 10_000 : (expected * 9950) / 10_000;
        uint64 dl = uint64(block.timestamp + 300);

        if (asOwner) {
            vm.prank(owners[u]);
            try acct.ownerSwapExactIn(address(wokb), amountIn, minOut, dl) returns (uint256 out) {
                require(!push101Bps && out >= minOut, "unexpected owner swap");
                totalWokbSwappedIn[u] += amountIn;
                totalUsdcSwappedOut[u] += out;
                ++successfulSwaps;
            } catch (bytes memory err) {
                require(push101Bps && bytes4(err) == NativeExecutionPolicy.ExecutionPolicyDenied.selector, "owner swap err");
                ++policySlippageRejections;
            }
            return;
        }

        uint8 opIdx = opRaw % 3;
        GrantModel storage g = grantModel[u][opIdx][0];
        bytes4 expectedErr = _expectedGrantError(g, amountIn, push101Bps, NativeExecutionPolicy.ExecutionPolicyDenied.selector);

        vm.prank(operators[opIdx]);
        try acct.swapExactIn(address(wokb), amountIn, minOut, dl) returns (uint256 out) {
            require(expectedErr == bytes4(0) && out >= minOut, "unexpected op swap");
            g.remaining -= amountIn;
            totalWokbSwappedIn[u] += amountIn;
            totalUsdcSwappedOut[u] += out;
            ++successfulSwaps;
        } catch (bytes memory err) {
            require(expectedErr != bytes4(0) && bytes4(err) == expectedErr, "wrong op swap err");
            _recordErrorBucket(expectedErr, opIdx);
        }
    }

    function executeSparkDeposit(bool isBob, bool asOwner, uint8 opRaw, uint16 amountRaw, bool push101Bps) external {
        uint8 u = _userIdx(isBob);
        UserMainnetPortfolioAccount acct = accounts[u];
        uint256 avail = usdc.balanceOf(address(acct));
        if (avail < 10e6) return;

        uint256 assets = (1 + (uint256(amountRaw) % 10)) * 10e6;
        if (assets > avail) assets = avail;

        uint256 expected = sparkAdapter.quoteDeposit(address(acct), assets);
        uint256 minShares = push101Bps ? (expected * 9899) / 10_000 : (expected * 9950) / 10_000;
        uint64 dl = uint64(block.timestamp + 300);

        if (asOwner) {
            vm.prank(owners[u]);
            try acct.ownerDepositToSpark(assets, minShares, dl) returns (uint256 shares) {
                require(!push101Bps && shares >= minShares, "unexpected owner spark dep");
                totalUsdcToSpark[u] += assets;
                totalSharesMinted[u] += shares;
                ++successfulSparkOps;
            } catch (bytes memory err) {
                require(push101Bps && bytes4(err) == NativeVaultPolicy.VaultPolicyDenied.selector, "owner spark dep err");
                ++policySlippageRejections;
            }
            return;
        }

        uint8 opIdx = opRaw % 3;
        GrantModel storage g = grantModel[u][opIdx][2];
        bytes4 expectedErr = _expectedGrantError(g, assets, false, bytes4(0));
        if (expectedErr == bytes4(0)) {
            uint256 curAssets = sparkVault.convertToAssets(sparkVault.balanceOf(address(acct)));
            if (curAssets + assets > acct.maxSparkPositionAssets()) {
                expectedErr = UserMainnetPortfolioAccount.VaultDepositLimit.selector;
            } else if (push101Bps) {
                expectedErr = NativeVaultPolicy.VaultPolicyDenied.selector;
            }
        }

        vm.prank(operators[opIdx]);
        try acct.depositToSpark(assets, minShares, dl) returns (uint256 shares) {
            require(expectedErr == bytes4(0) && shares >= minShares, "unexpected op spark dep");
            g.remaining -= assets;
            totalUsdcToSpark[u] += assets;
            totalSharesMinted[u] += shares;
            ++successfulSparkOps;
        } catch (bytes memory err) {
            require(expectedErr != bytes4(0) && bytes4(err) == expectedErr, "wrong op spark dep err");
            _recordErrorBucket(expectedErr, opIdx);
        }
    }

    function executeSparkRedeem(bool isBob, bool asOwner, uint8 opRaw, uint16 fracRaw) external {
        uint8 u = _userIdx(isBob);
        UserMainnetPortfolioAccount acct = accounts[u];
        uint256 availShares = sparkVault.balanceOf(address(acct));
        if (availShares < 1e6) return;

        uint256 shares = 1e6 + (uint256(fracRaw) % availShares);
        if (shares > availShares) shares = availShares;
        uint256 expected = sparkAdapter.quoteRedeem(address(acct), shares);
        uint256 minAssets = (expected * 9950) / 10_000;
        uint64 dl = uint64(block.timestamp + 300);

        if (asOwner) {
            vm.prank(owners[u]);
            uint256 assetsOut = acct.ownerRedeemFromSpark(shares, minAssets, dl);
            require(assetsOut >= minAssets, "owner spark redeem");
            totalSharesRedeemed[u] += shares;
            totalUsdcFromSpark[u] += assetsOut;
            ++successfulSparkOps;
            return;
        }

        uint8 opIdx = opRaw % 3;
        GrantModel storage g = grantModel[u][opIdx][3];
        bytes4 expectedErr = _expectedGrantError(g, shares, false, bytes4(0));

        vm.prank(operators[opIdx]);
        try acct.redeemFromSpark(shares, minAssets, dl) returns (uint256 assetsOut) {
            require(expectedErr == bytes4(0) && assetsOut >= minAssets, "unexpected op spark redeem");
            g.remaining -= shares;
            totalSharesRedeemed[u] += shares;
            totalUsdcFromSpark[u] += assetsOut;
            ++successfulSparkOps;
        } catch (bytes memory err) {
            require(expectedErr != bytes4(0) && bytes4(err) == expectedErr, "wrong op spark redeem err");
            _recordErrorBucket(expectedErr, opIdx);
        }
    }

    function executeAaveSupply(bool isBob, bool asOwner, uint8 opRaw, uint16 amountRaw, bool push101Bps) external {
        uint8 u = _userIdx(isBob);
        UserMainnetPortfolioAccount acct = accounts[u];
        uint256 avail = usdc.balanceOf(address(acct));
        if (avail < 10e6) return;

        uint256 assets = (1 + (uint256(amountRaw) % 10)) * 10e6;
        if (assets > avail) assets = avail;
        uint256 minATokens = push101Bps ? (assets * 9899) / 10_000 : assets;
        uint64 dl = uint64(block.timestamp + 300);

        if (asOwner) {
            vm.prank(owners[u]);
            try acct.ownerSupplyToAave(assets, minATokens, dl) returns (uint256 minted) {
                require(!push101Bps && minted >= minATokens, "unexpected owner aave sup");
                totalUsdcToAave[u] += assets;
                totalATokensMinted[u] += minted;
                ++successfulAaveOps;
            } catch (bytes memory err) {
                require(push101Bps && bytes4(err) == NativeAavePolicy.AavePolicyDenied.selector, "owner aave sup err");
                ++policySlippageRejections;
            }
            return;
        }

        uint8 opIdx = opRaw % 3;
        GrantModel storage g = grantModel[u][opIdx][4];
        bytes4 expectedErr = _expectedGrantError(g, assets, false, bytes4(0));
        if (expectedErr == bytes4(0)) {
            if (aToken.balanceOf(address(acct)) + assets > acct.maxAaveSupplyAssets()) {
                expectedErr = UserMainnetPortfolioAccount.SupplyLimitExceeded.selector;
            } else if (push101Bps) {
                expectedErr = NativeAavePolicy.AavePolicyDenied.selector;
            }
        }

        vm.prank(operators[opIdx]);
        try acct.supplyToAave(assets, minATokens, dl) returns (uint256 minted) {
            require(expectedErr == bytes4(0) && minted >= minATokens, "unexpected op aave sup");
            g.remaining -= assets;
            totalUsdcToAave[u] += assets;
            totalATokensMinted[u] += minted;
            ++successfulAaveOps;
        } catch (bytes memory err) {
            require(expectedErr != bytes4(0) && bytes4(err) == expectedErr, "wrong op aave sup err");
            _recordErrorBucket(expectedErr, opIdx);
        }
    }

    function executeAaveWithdraw(bool isBob, bool asOwner, uint8 opRaw, uint16 fracRaw) external {
        uint8 u = _userIdx(isBob);
        UserMainnetPortfolioAccount acct = accounts[u];
        uint256 availATokens = aToken.balanceOf(address(acct));
        if (availATokens < 1e6) return;

        uint256 assets = 1e6 + (uint256(fracRaw) % availATokens);
        if (assets > availATokens) assets = availATokens;
        uint64 dl = uint64(block.timestamp + 300);

        if (asOwner) {
            vm.prank(owners[u]);
            uint256 out = acct.ownerWithdrawFromAave(assets, assets, dl);
            require(out == assets, "owner aave wd");
            totalUsdcFromAave[u] += out;
            totalATokensBurned[u] += assets;
            ++successfulAaveOps;
            return;
        }

        uint8 opIdx = opRaw % 3;
        GrantModel storage g = grantModel[u][opIdx][5];
        bytes4 expectedErr = _expectedGrantError(g, assets, false, bytes4(0));

        vm.prank(operators[opIdx]);
        try acct.withdrawFromAave(assets, assets, dl) returns (uint256 out) {
            require(expectedErr == bytes4(0) && out == assets, "unexpected op aave wd");
            g.remaining -= assets;
            totalUsdcFromAave[u] += out;
            totalATokensBurned[u] += assets;
            ++successfulAaveOps;
        } catch (bytes memory err) {
            require(expectedErr != bytes4(0) && bytes4(err) == expectedErr, "wrong op aave wd err");
            _recordErrorBucket(expectedErr, opIdx);
        }
    }

    // -------------------------------------------------------------------------
    // Owner Recovery & Unauthorized / Cross-User / Cross-Op Adversarial Probes
    // -------------------------------------------------------------------------

    function ownerRecover(bool isBob, uint8 kindRaw, uint16 fracRaw) external {
        uint8 u = _userIdx(isBob);
        UserMainnetPortfolioAccount acct = accounts[u];
        uint8 kind = kindRaw % 4;

        if (kind == 0) {
            uint256 bal = wokb.balanceOf(address(acct));
            if (bal <= 5e18) return;
            uint256 amt = 1 + (uint256(fracRaw) % (bal - 5e18 > 1e18 ? 1e18 : bal - 5e18));
            vm.prank(owners[u]);
            acct.withdraw(address(wokb), amt);
            totalOwnerWithdrawnWokb[u] += amt;
            ++ownerRecoveries;
        } else if (kind == 1) {
            uint256 bal = usdc.balanceOf(address(acct));
            if (bal <= 1_000e6) return;
            uint256 amt = 1 + (uint256(fracRaw) % (bal - 1_000e6 > 100e6 ? 100e6 : bal - 1_000e6));
            vm.prank(owners[u]);
            acct.withdraw(address(usdc), amt);
            totalOwnerWithdrawnUsdc[u] += amt;
            ++ownerRecoveries;
        } else if (kind == 2) {
            uint256 bal = sparkVault.balanceOf(address(acct));
            if (bal == 0) return;
            uint256 amt = 1 + (uint256(fracRaw) % (bal > 20e6 ? 20e6 : bal));
            vm.prank(owners[u]);
            acct.exitSparkShares(amt);
            totalOwnerExitedShares[u] += amt;
            ++ownerRecoveries;
        } else {
            uint256 bal = aToken.balanceOf(address(acct));
            if (bal == 0) return;
            uint256 amt = 1 + (uint256(fracRaw) % (bal > 20e6 ? 20e6 : bal));
            vm.prank(owners[u]);
            acct.exitAaveATokens(amt);
            totalOwnerExitedATokens[u] += amt;
            ++ownerRecoveries;
        }
    }

    function probeAdversarialIsolation(bool targetBob, uint8 probeRaw) external {
        uint8 u = _userIdx(targetBob);
        uint8 other = 1 - u;
        UserMainnetPortfolioAccount acct = accounts[u];
        uint8 probe = probeRaw % 5;
        uint64 dl = uint64(block.timestamp + 300);

        if (probe == 0) {
            // Factory admin MUST have zero custody over user clones
            vm.prank(ADMIN);
            try acct.withdraw(address(usdc), 1e6) {
                revert("admin withdrew user funds");
            } catch (bytes memory err) {
                require(bytes4(err) == UserMainnetPortfolioAccount.OwnerOnly.selector, "admin wd err");
                ++adminCustodyRejections;
            }
            vm.prank(ADMIN);
            try acct.setGrant(ATTACKER, address(swapAdapter), 5, address(wokb), 1e18, 1e18, dl) {
                revert("admin set user grant");
            } catch (bytes memory err) {
                require(bytes4(err) == UserMainnetPortfolioAccount.OwnerOnly.selector, "admin grant err");
                ++adminCustodyRejections;
            }
            vm.prank(address(factory));
            try acct.withdraw(address(usdc), 1e6) {
                revert("factory withdrew user funds");
            } catch (bytes memory err) {
                require(bytes4(err) == UserMainnetPortfolioAccount.OwnerOnly.selector, "factory wd err");
                ++adminCustodyRejections;
            }
        } else if (probe == 1) {
            // Attacker & operators MUST NEVER be able to withdraw or exit positions
            vm.prank(ATTACKER);
            try acct.withdraw(address(usdc), 1e6) {
                revert("attacker withdrew");
            } catch (bytes memory err) {
                require(bytes4(err) == UserMainnetPortfolioAccount.OwnerOnly.selector, "attacker wd err");
                ++attackerWithdrawRejections;
            }
            vm.prank(OP_SWAP);
            try acct.exitSparkShares(1) {
                revert("op exited spark");
            } catch (bytes memory err) {
                require(bytes4(err) == UserMainnetPortfolioAccount.OwnerOnly.selector, "op exit spark err");
                ++attackerWithdrawRejections;
            }
            vm.prank(OP_YIELD);
            try acct.exitAaveATokens(1) {
                revert("op exited aave");
            } catch (bytes memory err) {
                require(bytes4(err) == UserMainnetPortfolioAccount.OwnerOnly.selector, "op exit aave err");
                ++attackerWithdrawRejections;
            }
        } else if (probe == 2) {
            // Cross-user isolation: other owner cannot touch target's account
            vm.prank(owners[other]);
            try acct.withdraw(address(usdc), 1e6) {
                revert("cross-user withdraw");
            } catch (bytes memory err) {
                require(bytes4(err) == UserMainnetPortfolioAccount.OwnerOnly.selector, "cross-user wd err");
                ++crossUserRejections;
            }
            vm.prank(owners[other]);
            try acct.ownerSupplyToAave(1e6, 1e6, dl) {
                revert("cross-user aave");
            } catch (bytes memory err) {
                require(bytes4(err) == UserMainnetPortfolioAccount.OwnerOnly.selector, "cross-user aave err");
                ++crossUserRejections;
            }
        } else if (probe == 3) {
            // Cross-operation grant isolation: if OP_SWAP has no Spark/Aave grant, both revert OperatorNotAuthorized
            if (grantModel[u][0][2].expiry == 0) {
                vm.prank(OP_SWAP);
                try acct.depositToSpark(10e6, 1, dl) returns (uint256) {
                    revert("swap op deposited spark");
                } catch (bytes memory err) {
                    require(bytes4(err) == UserMainnetPortfolioAccount.OperatorNotAuthorized.selector, "cross-op spark");
                    ++crossOpRejections;
                }
            }
            if (grantModel[u][0][4].expiry == 0) {
                vm.prank(OP_SWAP);
                try acct.supplyToAave(10e6, 10e6, dl) returns (uint256) {
                    revert("swap op supplied aave");
                } catch (bytes memory err) {
                    require(bytes4(err) == UserMainnetPortfolioAccount.OperatorNotAuthorized.selector, "cross-op aave");
                    ++crossOpRejections;
                }
            }
            if (grantModel[u][1][0].expiry == 0) {
                vm.prank(OP_YIELD);
                try acct.swapExactIn(address(wokb), 0.01e18, 1, dl) returns (uint256) {
                    revert("yield op swapped");
                } catch (bytes memory err) {
                    require(bytes4(err) == UserMainnetPortfolioAccount.OperatorNotAuthorized.selector, "cross-op swap");
                    ++crossOpRejections;
                }
            }
        } else {
            // Exact-timestamp expiry boundary check: if grant expires at T, calling at block.timestamp == T reverts OperatorExpired
            uint64 exactExpiry = uint64(block.timestamp + 10);
            vm.prank(owners[u]);
            acct.setGrant(REVOKED_OP, address(aaveAdapter), 9, address(usdc), 10e6, 20e6, exactExpiry);
            grantModel[u][2][4] = GrantModel(10e6, 20e6, exactExpiry);

            vm.warp(exactExpiry);
            usdcFeed.set(1e8, block.timestamp - 10, block.timestamp - 10);
            okbFeed.set(84e8, block.timestamp - 10, block.timestamp - 10);

            vm.prank(REVOKED_OP);
            try acct.supplyToAave(10e6, 10e6, uint64(block.timestamp + 300)) returns (uint256) {
                revert("exact expiry succeeded");
            } catch (bytes memory err) {
                require(bytes4(err) == UserMainnetPortfolioAccount.OperatorExpired.selector, "exact expiry err");
                ++expiredBoundaryRejections;
            }
        }
    }

    function _expectedGrantError(GrantModel storage g, uint256 amount, bool push101Bps, bytes4 policyErr)
        private
        view
        returns (bytes4)
    {
        if (g.expiry == 0) return UserMainnetPortfolioAccount.OperatorNotAuthorized.selector;
        if (block.timestamp >= g.expiry) return UserMainnetPortfolioAccount.OperatorExpired.selector;
        if (amount > g.maxPerCall || amount > g.remaining) return UserMainnetPortfolioAccount.BudgetExceeded.selector;
        if (push101Bps) return policyErr;
        return bytes4(0);
    }

    function _recordErrorBucket(bytes4 err, uint8 opIdx) private {
        if (err == UserMainnetPortfolioAccount.OperatorNotAuthorized.selector) {
            if (opIdx == 2) ++revokedOpRejections;
            else ++crossOpRejections;
        } else if (err == UserMainnetPortfolioAccount.OperatorExpired.selector) {
            ++expiredBoundaryRejections;
        } else if (
            err == NativeExecutionPolicy.ExecutionPolicyDenied.selector
                || err == NativeVaultPolicy.VaultPolicyDenied.selector
                || err == NativeAavePolicy.AavePolicyDenied.selector
        ) {
            ++policySlippageRejections;
        }
    }
}

/// @notice Offline stateful invariant + hardening unit verification suite for
/// MainnetAccountFactory and UserMainnetPortfolioAccount (runs fast without RPC).
contract UserMainnetPortfolioInvariantTest is TapeOutOfflineHarness {
    uint256 private constant VAULT_CIRCUIT_ID = 5;
    uint256 private constant AAVE_CIRCUIT_ID = 6;

    uint256 private refVaultCircuitId;
    uint256 private refAaveCircuitId;
    bytes private vaultNetlist;
    bytes private aaveNetlist;

    PilotToken private usdc;
    PilotToken private wokb;
    MockFeed private usdcFeed;
    MockFeed private okbFeed;
    MockFeed private sequencerFeed;
    TestnetInventoryVenue private venue;
    SinglePoolSwapAdapter private swapAdapter;
    NativeExecutionPolicy private executionPolicy;
    NativeVaultPolicy private vaultPolicy;
    NativeAavePolicy private aavePolicy;
    TestnetSavingsVault private sparkVault;
    MainnetSparkVaultAdapter private sparkAdapter;
    MockAavePool private aavePool;
    MockAavePoolImpl private aavePoolImpl;
    MockAaveAToken private aToken;
    MockAaveDataProvider private dataProvider;
    MockAaveProvider private aaveProvider;
    MainnetAaveV3Adapter private aaveAdapter;

    UserMainnetPortfolioAccount private impl;
    MainnetAccountFactory private factory;
    UserMainnetPortfolioAccount private aliceAcct;
    UserMainnetPortfolioAccount private bobAcct;
    UserPortfolioInvariantHandler private handler;

    function setUp() public {
        vm.warp(1_796_200_000);
        vm.deal(address(this), 10 ether);
        _initTapeOutHarness();
        _bindCommonSwapVectors();

        // Register VAULT_POLICY_V1 (#5, 66 NAND) and AAVE_LENDING_POLICY_V1 (#6, 58 NAND) offline
        vaultNetlist = vm.parseJsonBytes(vm.readFile("policy/vault.json"), ".netlist");
        refVaultCircuitId = refCpu.addReferenceCircuit(vaultNetlist);
        _wireVaultCircuitMocks();
        _bindCommonVaultVectors();

        aaveNetlist = vm.parseJsonBytes(vm.readFile("policy/aave.json"), ".netlist");
        refAaveCircuitId = refCpu.addReferenceCircuit(aaveNetlist);
        _wireAaveCircuitMocks();
        _bindCommonAaveVectors();

        executionPolicy = new NativeExecutionPolicy(CIRCUIT_ID);
        vaultPolicy = new NativeVaultPolicy(VAULT_CIRCUIT_ID);
        aavePolicy = new NativeAavePolicy(AAVE_CIRCUIT_ID);

        usdc = new PilotToken("USD Coin", "USDC", 6);
        wokb = new PilotToken("Wrapped OKB", "WOKB", 18);
        usdcFeed = new MockFeed();
        okbFeed = new MockFeed();
        sequencerFeed = new MockFeed();
        sequencerFeed.set(0, block.timestamp - 2 hours, block.timestamp - 10);
        usdcFeed.set(1e8, block.timestamp - 30, block.timestamp - 30);
        okbFeed.set(84e8, block.timestamp - 10, block.timestamp - 10);

        ChainlinkSwapQuoteSource quoteSource = new ChainlinkSwapQuoteSource(
            address(usdc), address(wokb), address(usdcFeed), address(okbFeed), address(sequencerFeed)
        );
        venue = new TestnetInventoryVenue(address(usdc), address(wokb), 1e18, 84e18);
        swapAdapter = new SinglePoolSwapAdapter(
            address(venue), address(venue), address(usdc), address(wokb), address(quoteSource), 86_400, 500
        );

        sparkVault = new TestnetSavingsVault(IERC20Metadata(address(usdc)));
        sparkAdapter =
            new MainnetSparkVaultAdapter(IMainnetSparkVault(address(sparkVault)), IERC20Metadata(address(usdc)));

        aavePool = new MockAavePool();
        aavePoolImpl = new MockAavePoolImpl();
        aToken = new MockAaveAToken(address(usdc), address(aavePool));
        aavePool.init(address(usdc), aToken);
        dataProvider = new MockAaveDataProvider(address(aToken));
        aaveProvider = new MockAaveProvider(address(aavePool), address(dataProvider));
        aaveAdapter = new MainnetAaveV3Adapter(
            IAavePoolAddressesProvider(address(aaveProvider)),
            IAaveProtocolDataProvider(address(dataProvider)),
            IERC20Metadata(address(usdc)),
            address(aavePoolImpl)
        );

        impl = new UserMainnetPortfolioAccount(
            UserMainnetPortfolioAccount.Config({
                swapAdapter: IMainnetSwapAdapter(address(swapAdapter)),
                executionPolicy: IMainnetExecutionPolicy(address(executionPolicy)),
                sparkAdapter: sparkAdapter,
                sparkPolicy: IMainnetVaultPolicy(address(vaultPolicy)),
                aaveAdapter: aaveAdapter,
                aavePolicy: IMainnetAavePolicy(address(aavePolicy))
            })
        );
        factory = new MainnetAccountFactory(address(0xAD01), impl, 10);

        // Allowlist Alice & Bob and create deterministic clones
        vm.prank(address(0xAD01));
        factory.setBetaParticipant(address(0xA11CE), true);
        vm.prank(address(0xAD01));
        factory.setBetaParticipant(address(0xB0B01), true);

        vm.prank(address(0xA11CE));
        aliceAcct = UserMainnetPortfolioAccount(factory.createAccount());
        vm.prank(address(0xB0B01));
        bobAcct = UserMainnetPortfolioAccount(factory.createAccount());

        vm.prank(address(0xA11CE));
        aliceAcct.setPositionLimits(10_000e6, 10_000e6);
        vm.prank(address(0xB0B01));
        bobAcct.setPositionLimits(10_000e6, 10_000e6);

        // Liquidity & initial user funding
        usdc.mint(address(venue), 10_000_000e6);
        wokb.mint(address(venue), 100_000e18);
        usdc.mint(address(aToken), 3_000_000e6);
        aavePool.setVirtualUnderlying(3_000_000e6);

        wokb.mint(address(aliceAcct), 50e18);
        usdc.mint(address(aliceAcct), 20_000e6);
        wokb.mint(address(bobAcct), 50e18);
        usdc.mint(address(bobAcct), 20_000e6);

        handler = new UserPortfolioInvariantHandler(
            factory,
            impl,
            aliceAcct,
            bobAcct,
            usdc,
            wokb,
            usdcFeed,
            okbFeed,
            swapAdapter,
            sparkVault,
            sparkAdapter,
            aavePool,
            aToken,
            aaveAdapter
        );

        // Deterministic seed prefix ensuring every invariant & coverage bucket is exercised in every run
        // 1. Grant OP_SWAP ONLY SWAP on Alice -> verify cross-op rejections on Spark & Aave, and swap success
        handler.setGrant(false, 0, 0, 5, 10, 300);
        handler.executeSwap(false, false, 0, 2, false);
        handler.executeSwap(false, false, 0, 2, true); // 101 bps policy denial
        handler.probeAdversarialIsolation(false, 3); // cross-op rejection

        // 2. Grant OP_YIELD Spark & Aave on Alice & Bob -> verify operations + cross-op rejection on swap
        handler.setGrant(false, 1, 2, 5, 10, 300);
        handler.setGrant(false, 1, 3, 5, 10, 300);
        handler.setGrant(true, 1, 4, 5, 10, 300);
        handler.setGrant(true, 1, 5, 5, 10, 300);
        handler.executeSparkDeposit(false, false, 1, 2, false);
        handler.executeSparkRedeem(false, false, 1, 5);
        handler.executeAaveSupply(true, false, 1, 2, false);
        handler.executeAaveWithdraw(true, false, 1, 5);

        // 3. Grant & revoke REVOKED_OP, verify rejected after revokeGrant and revokeAll
        handler.setGrant(false, 2, 0, 2, 5, 300);
        handler.revokeSingleGrant(false, 2, 0);
        handler.executeSwap(false, false, 2, 1, false);
        handler.revokeAll(true);

        // 4. Probe admin custody, attacker withdrawal, cross-user isolation, exact-expiry boundary
        handler.probeAdversarialIsolation(false, 0);
        handler.probeAdversarialIsolation(false, 1);
        handler.probeAdversarialIsolation(false, 2);
        handler.probeAdversarialIsolation(false, 4);

        // 5. Exercise allowlist rejection + beta account creation up to 10-account cap + cap rejection
        handler.createNextBetaAccount(false); // BetaAccessRequired
        for (uint256 i; i < 9; ++i) {
            handler.createNextBetaAccount(true); // creates 8 more (total=10), 9th hits BetaCapReached
        }

        // 6. Owner recovery across all 4 asset types
        handler.executeSparkDeposit(false, true, 0, 2, false);
        handler.executeAaveSupply(false, true, 0, 2, false);
        handler.ownerRecover(false, 0, 10);
        handler.ownerRecover(false, 1, 10);
        handler.ownerRecover(false, 2, 10);
        handler.ownerRecover(false, 3, 10);
    }

    function targetContracts() public view returns (address[] memory targets) {
        targets = new address[](1);
        targets[0] = address(handler);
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
        for (uint8 op = 6; op <= 7; ++op) {
            for (uint16 bps = 0; bps <= 105; ++bps) {
                _bindVaultEvalVector(op, 0x0f, bps);
            }
        }
    }

    function _wireAaveCircuitMocks() private {
        vm.mockCall(
            CPU,
            abi.encodeWithSignature("circuitInfo(uint256)", AAVE_CIRCUIT_ID),
            abi.encode(uint32(20), uint32(1), uint32(0), uint32(58))
        );
        vm.mockCall(CPU, abi.encodeWithSignature("netlist(uint256)", AAVE_CIRCUIT_ID), abi.encode(aaveNetlist));
    }

    function _bindAaveEvalVector(uint8 op, uint8 checks, uint16 lossBps) private {
        bytes memory ctx = abi.encodePacked(uint8(op | (checks << 4)), uint8(lossBps), uint8(lossBps >> 8));
        bytes memory out = refCpu.eval(refAaveCircuitId, ctx);
        vm.mockCall(CPU, abi.encodeWithSignature("eval(uint256,bytes)", AAVE_CIRCUIT_ID, ctx), abi.encode(out));
    }

    function _bindCommonAaveVectors() private {
        for (uint8 op = 9; op <= 10; ++op) {
            for (uint16 bps = 0; bps <= 105; ++bps) {
                _bindAaveEvalVector(op, 0x0f, bps);
            }
        }
    }

    // -------------------------------------------------------------------------
    // Hardening Unit Tests (Bytecode Size, Allowance Readback, Withdraw Delta)
    // -------------------------------------------------------------------------

    function test_RuntimeBytecodeStrictlyUnderEip170() external view {
        require(address(impl).code.length <= 24_576, "impl exceeds EIP-170");
        require(address(factory).code.length <= 24_576, "factory exceeds EIP-170");
        require(impl.owner() == address(0x000000000000000000000000000000000000dEaD), "impl not locked");
    }

    function test_Hardening_ApproveReadbackResetAndWithdrawBalanceDelta() external {
        // Deploy an isolated portfolio instance backed by AdversarialERC20 to verify:
        // (1) pre-existing non-zero allowance is reset to 0 before approving amount (USDT-style)
        // (2) corrupted approve (returns true without matching allowance) reverts TokenOperationFailed
        // (3) post-operation zero-reset failure reverts TokenOperationFailed
        // (4) fee-on-transfer withdrawal shortfall reverts UnexpectedSettlement
        AdversarialERC20 advUsdc = new AdversarialERC20("Adv USDC", "aUSDC", 6);
        AdversarialERC20 advWokb = new AdversarialERC20("Adv WOKB", "aWOKB", 18);

        ChainlinkSwapQuoteSource advQuote = new ChainlinkSwapQuoteSource(
            address(advUsdc), address(advWokb), address(usdcFeed), address(okbFeed), address(sequencerFeed)
        );
        TestnetInventoryVenue advVenue = new TestnetInventoryVenue(address(advUsdc), address(advWokb), 1e18, 84e18);
        SinglePoolSwapAdapter advSwapAdapter = new SinglePoolSwapAdapter(
            address(advVenue), address(advVenue), address(advUsdc), address(advWokb), address(advQuote), 86_400, 500
        );
        TestnetSavingsVault advSparkVault = new TestnetSavingsVault(IERC20Metadata(address(advUsdc)));
        MainnetSparkVaultAdapter advSparkAdapter =
            new MainnetSparkVaultAdapter(IMainnetSparkVault(address(advSparkVault)), IERC20Metadata(address(advUsdc)));

        MockAavePool advAavePool = new MockAavePool();
        MockAavePoolImpl advAavePoolImpl = new MockAavePoolImpl();
        MockAaveAToken advAToken = new MockAaveAToken(address(advUsdc), address(advAavePool));
        advAavePool.init(address(advUsdc), advAToken);
        MockAaveDataProvider advDataProvider = new MockAaveDataProvider(address(advAToken));
        MockAaveProvider advAaveProvider = new MockAaveProvider(address(advAavePool), address(advDataProvider));
        MainnetAaveV3Adapter advAaveAdapter = new MainnetAaveV3Adapter(
            IAavePoolAddressesProvider(address(advAaveProvider)),
            IAaveProtocolDataProvider(address(advDataProvider)),
            IERC20Metadata(address(advUsdc)),
            address(advAavePoolImpl)
        );

        UserMainnetPortfolioAccount advImpl = new UserMainnetPortfolioAccount(
            UserMainnetPortfolioAccount.Config({
                swapAdapter: IMainnetSwapAdapter(address(advSwapAdapter)),
                executionPolicy: IMainnetExecutionPolicy(address(executionPolicy)),
                sparkAdapter: advSparkAdapter,
                sparkPolicy: IMainnetVaultPolicy(address(vaultPolicy)),
                aaveAdapter: advAaveAdapter,
                aavePolicy: IMainnetAavePolicy(address(aavePolicy))
            })
        );
        MainnetAccountFactory advFactory = new MainnetAccountFactory(address(this), advImpl, 10);
        advFactory.setBetaParticipant(address(this), true);
        UserMainnetPortfolioAccount advAcct = UserMainnetPortfolioAccount(advFactory.createAccount());

        advUsdc.mint(address(advAcct), 5_000e6);
        advUsdc.mint(address(advAToken), 100_000e6);
        advAavePool.setVirtualUnderlying(100_000e6);
        uint64 dl = uint64(block.timestamp + 300);

        // (1) Pre-existing non-zero allowance + USDT-style guard: _approve resets to 0 first, then approves & clears to 0
        advUsdc.forceAllowance(address(advAcct), address(advSparkVault), 123);
        advUsdc.setFaults(true, false, false, 0);
        advAcct.ownerDepositToSpark(100e6, 99e6, dl);
        require(advUsdc.allowance(address(advAcct), address(advSparkVault)) == 0, "post-spark allowance must be 0");

        // (2) Corrupted pre-op approve (returns true but sets allowance = amount - 1) MUST revert TokenOperationFailed
        advUsdc.setFaults(false, true, false, 0);
        vm.expectRevert(UserMainnetPortfolioAccount.TokenOperationFailed.selector);
        advAcct.ownerDepositToSpark(100e6, 99e6, dl);

        // (3) Corrupted post-op zero reset (approve(0) returns true while leaving allowance non-zero) MUST revert TokenOperationFailed
        advUsdc.setFaults(false, false, true, 0);
        // Set allowance to 0 first while blockZeroReset=false? Already 0 from step (1), wait: Spark deposit consumes full 100e6
        // so allowance becomes 0 naturally unless we pre-seed non-zero allowance or test Aave/reset-before-approve!
        advUsdc.forceAllowance(address(advAcct), address(advSparkVault), 55);
        vm.expectRevert(UserMainnetPortfolioAccount.TokenOperationFailed.selector);
        advAcct.ownerDepositToSpark(100e6, 99e6, dl);
        advUsdc.forceAllowance(address(advAcct), address(advSparkVault), 0);

        // (4) Fee-on-transfer withdrawal shortfall MUST revert UnexpectedSettlement
        advUsdc.setFaults(false, false, false, 1);
        vm.expectRevert(UserMainnetPortfolioAccount.UnexpectedSettlement.selector);
        advAcct.withdraw(address(advUsdc), 100e6);

        // Clean withdrawal with 0 fee succeeds and preserves exact delta
        advUsdc.setFaults(false, false, false, 0);
        uint256 beforeOwner = advUsdc.balanceOf(address(this));
        advAcct.withdraw(address(advUsdc), 100e6);
        require(advUsdc.balanceOf(address(this)) - beforeOwner == 100e6, "clean withdraw delta");
    }

    // -------------------------------------------------------------------------
    // Stateful Invariants (Checked after EVERY fuzzed call sequence)
    // -------------------------------------------------------------------------

    function invariant_FactoryBetaCapDeterminismAndLockedImplementation() public view {
        // 1. Implementation is permanently locked to 0x...dEaD
        require(impl.owner() == address(0x000000000000000000000000000000000000dEaD), "impl owner unlocked");
        require(address(factory.implementation()) == address(impl), "factory impl drift");
        require(factory.implementationCodeHash() == address(impl).codehash, "impl codehash drift");

        // 2. 10-account capped beta invariants
        require(factory.betaAllowlistEnabled(), "beta allowlist disabled");
        require(factory.maxAccounts() == 10, "maxAccounts drifted");
        require(factory.accountCount() <= factory.maxAccounts(), "beta cap exceeded");
        require(factory.accountCount() == handler.deployedCount(), "deployedCount mismatch");

        // 3. Deterministic clone deployment & independent user ownership
        for (uint256 i; i < handler.deployedCount(); ++i) {
            address user = handler.deployedUsers(i);
            address clone = handler.deployedClones(i);
            require(factory.predictAccount(user) == clone, "deterministic prediction mismatch");
            require(factory.accountOf(user) == clone, "accountOf mismatch");
            require(UserMainnetPortfolioAccount(clone).owner() == user, "clone owner mismatch");
            require(UserMainnetPortfolioAccount(clone).factory() == address(factory), "clone factory mismatch");
        }
    }

    function invariant_CrossUserIsolationZeroCustodyAndExactAccounting() public view {
        require(aliceAcct.owner() == handler.ALICE(), "alice owner changed");
        require(bobAcct.owner() == handler.BOB(), "bob owner changed");
        require(address(aliceAcct) != address(bobAcct), "alice == bob clone");

        // Zero custody / zero leakage to Factory Admin, Factory, Attacker, and all Operators
        address[6] memory nonOwners = [
            handler.ADMIN(),
            address(factory),
            handler.ATTACKER(),
            handler.OP_SWAP(),
            handler.OP_YIELD(),
            handler.REVOKED_OP()
        ];
        for (uint256 i; i < nonOwners.length; ++i) {
            address who = nonOwners[i];
            require(wokb.balanceOf(who) == 0, "non-owner received wokb");
            require(usdc.balanceOf(who) == 0, "non-owner received usdc");
            require(sparkVault.balanceOf(who) == 0, "non-owner received spUSDC");
            require(aToken.balanceOf(who) == 0, "non-owner received aXlrUSDC");
        }

        // Adapter never retains user funds or allowances
        require(wokb.balanceOf(address(swapAdapter)) == 0, "swapAdapter retained wokb");
        require(usdc.balanceOf(address(swapAdapter)) == 0, "swapAdapter retained usdc");

        for (uint8 u; u < 2; ++u) {
            UserMainnetPortfolioAccount acct = handler.accounts(u);
            address ownerAddr = handler.owners(u);

            // Epoch matches expected
            require(acct.operatorEpoch() == handler.expectedEpoch(u), "epoch mismatch");

            // Exact shadow-model grant parity across all 3 operators x 6 routes
            for (uint8 opIdx; opIdx < 3; ++opIdx) {
                address opAddr = handler.operators(opIdx);
                for (uint8 r; r < 6; ++r) {
                    (uint256 mMax, uint256 mRem, uint64 mExp) = handler.grantModel(u, opIdx, r);
                    (address adapter, uint8 op, address inputAsset) = _routeInfo(r);
                    (uint256 aMax, uint256 aRem, uint64 aExp) = acct.grants(opAddr, adapter, op, inputAsset);
                    require(aMax == mMax && aRem == mRem && aExp == mExp, "grant state drift");
                }
            }

            // Zero residual allowances across router/adapter, Spark vault, and Aave pool
            require(wokb.allowance(address(acct), address(swapAdapter)) == 0, "wokb swap allowance leaked");
            require(usdc.allowance(address(acct), address(swapAdapter)) == 0, "usdc swap allowance leaked");
            require(usdc.allowance(address(acct), address(sparkVault)) == 0, "usdc spark allowance leaked");
            require(usdc.allowance(address(acct), address(aavePool)) == 0, "usdc aave allowance leaked");
            require(sparkVault.allowance(address(acct), address(sparkVault)) == 0, "spUSDC allowance leaked");
            require(aToken.allowance(address(acct), address(aavePool)) == 0, "aToken allowance leaked");

            // Exact conservation of WOKB, USDC, spUSDC shares, and aXlrUSDC aTokens per user
            require(
                wokb.balanceOf(address(acct)) + handler.totalWokbSwappedIn(u) + handler.totalOwnerWithdrawnWokb(u)
                    == handler.INITIAL_WOKB_PER_USER(),
                "wokb conservation mismatch"
            );
            require(
                usdc.balanceOf(address(acct)) + handler.totalUsdcToSpark(u) + handler.totalUsdcToAave(u)
                    + handler.totalOwnerWithdrawnUsdc(u)
                    == handler.INITIAL_USDC_PER_USER() + handler.totalUsdcSwappedOut(u) + handler.totalUsdcFromSpark(u)
                        + handler.totalUsdcFromAave(u),
                "usdc conservation mismatch"
            );
            require(
                sparkVault.balanceOf(address(acct)) + handler.totalSharesRedeemed(u)
                    + handler.totalOwnerExitedShares(u) == handler.totalSharesMinted(u),
                "spUSDC share conservation mismatch"
            );
            require(
                aToken.balanceOf(address(acct)) + handler.totalATokensBurned(u) + handler.totalOwnerExitedATokens(u)
                    == handler.totalATokensMinted(u),
                "aXlrUSDC conservation mismatch"
            );

            // Owner recovery balances match exact withdrawn/exited totals
            require(wokb.balanceOf(ownerAddr) == handler.totalOwnerWithdrawnWokb(u), "owner wokb balance");
            require(usdc.balanceOf(ownerAddr) == handler.totalOwnerWithdrawnUsdc(u), "owner usdc balance");
            require(sparkVault.balanceOf(ownerAddr) == handler.totalOwnerExitedShares(u), "owner spUSDC balance");
            require(aToken.balanceOf(ownerAddr) == handler.totalOwnerExitedATokens(u), "owner aToken balance");
        }

        // Assert every adversarial & operational coverage bucket was exercised
        require(
            handler.factoryCapRejections() > 0 && handler.factoryAllowlistRejections() > 0
                && handler.implReinitRejections() > 0 && handler.successfulSwaps() > 0
                && handler.successfulSparkOps() > 0 && handler.successfulAaveOps() > 0
                && handler.crossOpRejections() > 0 && handler.crossUserRejections() > 0
                && handler.adminCustodyRejections() > 0 && handler.attackerWithdrawRejections() > 0
                && handler.revokedOpRejections() > 0 && handler.expiredBoundaryRejections() > 0
                && handler.policySlippageRejections() > 0 && handler.ownerRecoveries() >= 4,
            "missing coverage bucket"
        );
    }

    function _routeInfo(uint8 r) private view returns (address, uint8, address) {
        if (r == 0) return (address(swapAdapter), 5, address(wokb));
        if (r == 1) return (address(swapAdapter), 5, address(usdc));
        if (r == 2) return (address(sparkAdapter), 6, address(usdc));
        if (r == 3) return (address(sparkAdapter), 7, address(sparkVault));
        if (r == 4) return (address(aaveAdapter), 9, address(usdc));
        return (address(aaveAdapter), 10, address(aToken));
    }
}
