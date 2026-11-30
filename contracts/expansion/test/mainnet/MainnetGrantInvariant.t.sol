// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {NativeExecutionPolicy} from "../../src/mainnet/NativeExecutionPolicy.sol";
import {
    MainnetSentinelAccount,
    IMainnetSwapAdapter,
    IMainnetExecutionPolicy
} from "../../src/mainnet/MainnetSentinelAccount.sol";
import {SinglePoolSwapAdapter} from "../../src/swap/SinglePoolSwapAdapter.sol";
import {ChainlinkSwapQuoteSource} from "../../src/swap/ChainlinkSwapQuoteSource.sol";
import {TestnetInventoryVenue} from "../../src/swap/TestnetInventoryVenue.sol";
import {
    MainnetVm,
    MockFeed,
    PilotToken,
    TapeOutOfflineHarness
} from "./MainnetPilotReleaseChecks.t.sol";

/// @notice Stateful fuzz handler modeling two independent operators + owner withdrawals on MainnetSentinelAccount.
/// Tracks explicit coverage counters across every authorization, budget, expiry, revocation, and policy path.
contract MainnetGrantHandler {
    MainnetVm private constant vm = MainnetVm(address(uint160(uint256(keccak256("hevm cheat code")))));

    struct Model {
        uint256 maxPerCall;
        uint256 remaining;
        uint64 expiry;
        bool wasRevoked;
    }

    address public constant FIRST = address(0x101);
    address public constant SECOND = address(0x202);
    address public constant UNLISTED = address(0x303);

    MainnetSentinelAccount public immutable account;
    SinglePoolSwapAdapter public immutable swapAdapter;
    PilotToken public immutable wokb;
    PilotToken public immutable usdc;
    MockFeed public immutable usdcFeed;
    MockFeed public immutable okbFeed;

    mapping(address operator => Model) public model;

    // Conservation accounting
    uint256 public totalWokbSpent;
    uint256 public totalUsdcReceived;
    uint256 public totalOwnerWithdrawnWokb;
    uint256 public totalOwnerWithdrawnUsdc;

    // Explicit §4 handler coverage counters
    uint256 public successfulSwaps;
    uint256 public rejectedUnauthorized;
    uint256 public rejectedOverPerCall;
    uint256 public rejectedOverCumulative;
    uint256 public rejectedExpired;
    uint256 public rejectedRevoked;
    uint256 public rejectedPolicy101Bps;
    uint256 public budgetExhaustions;
    uint256 public grantsSet;
    uint256 public grantsRevoked;
    uint256 public emergencyRevokes;
    uint256 public ownerWithdraws;

    constructor(
        MainnetSentinelAccount account_,
        SinglePoolSwapAdapter swapAdapter_,
        PilotToken wokb_,
        PilotToken usdc_,
        MockFeed usdcFeed_,
        MockFeed okbFeed_
    ) {
        account = account_;
        swapAdapter = swapAdapter_;
        wokb = wokb_;
        usdc = usdc_;
        usdcFeed = usdcFeed_;
        okbFeed = okbFeed_;
    }

    function actor(bool second) public pure returns (address) {
        return second ? SECOND : FIRST;
    }

    function setGrant(bool second, uint32 perCallRaw, uint32 extraRaw) external {
        address who = actor(second);
        uint256 perCall = (1 + (uint256(perCallRaw) % 30)) * 0.001e18; // 0.001..0.030 WOKB
        uint256 cumulative = perCall + (uint256(extraRaw) % 40) * 0.001e18;
        uint64 expiry = uint64(block.timestamp + 300);
        vm.prank(account.owner());
        account.setGrant(who, address(swapAdapter), 5, address(wokb), perCall, cumulative, expiry);
        model[who] = Model(perCall, cumulative, expiry, false);
        ++grantsSet;
    }

    function revokeGrant(bool second) external {
        address who = actor(second);
        bool hadActive = model[who].expiry != 0;
        vm.prank(account.owner());
        account.revokeGrant(who, address(swapAdapter), 5, address(wokb));
        delete model[who];
        if (hadActive) {
            model[who].wasRevoked = true;
            ++grantsRevoked;
        }
    }

    function emergencyRevoke() external {
        bool hadFirst = model[FIRST].expiry != 0;
        bool hadSecond = model[SECOND].expiry != 0;
        vm.prank(account.owner());
        account.revokeAllOperators();
        delete model[FIRST];
        delete model[SECOND];
        if (hadFirst) model[FIRST].wasRevoked = true;
        if (hadSecond) model[SECOND].wasRevoked = true;
        ++emergencyRevokes;
    }

    function advance(uint16 delta) external {
        uint256 step = 1 + (uint256(delta) % 400);
        vm.warp(block.timestamp + step);
        usdcFeed.set(1e8, block.timestamp - 100, block.timestamp - 100);
        okbFeed.set(84e8, block.timestamp - 10, block.timestamp - 10);
    }

    function swap(uint8 actorPick, uint32 amountRaw, bool pushOverPolicy, bool exhaustExact) external {
        address who = actorPick % 5 == 0 ? UNLISTED : actor((actorPick & 1) == 1);
        Model storage g = model[who];

        uint256 amountIn;
        if (exhaustExact && g.expiry != 0 && g.remaining > 0 && g.remaining <= g.maxPerCall) {
            amountIn = g.remaining;
        } else {
            amountIn = (1 + (uint256(amountRaw) % 60)) * 0.001e18;
        }

        // Guard against draining the whole test account below amountIn so we isolate grant accounting
        uint256 avail = wokb.balanceOf(address(account));
        if (amountIn > avail) {
            if (avail == 0) return;
            amountIn = avail;
        }

        (uint256 expected,,) = swapAdapter.executionQuote(address(wokb), amountIn);
        uint256 minOut = pushOverPolicy ? (expected * 9899) / 10_000 : (expected * 9905) / 10_000 + 1;

        bytes4 expectedErr;
        uint8 errKind; // 1=unauth, 2=revoked, 3=expired, 4=overPerCall, 5=overCumulative, 6=policy101
        if (g.expiry == 0) {
            expectedErr = MainnetSentinelAccount.OperatorNotAuthorized.selector;
            errKind = g.wasRevoked ? 2 : 1;
        } else if (block.timestamp >= g.expiry) {
            expectedErr = MainnetSentinelAccount.OperatorExpired.selector;
            errKind = 3;
        } else if (amountIn > g.maxPerCall) {
            expectedErr = MainnetSentinelAccount.BudgetExceeded.selector;
            errKind = 4;
        } else if (amountIn > g.remaining) {
            expectedErr = MainnetSentinelAccount.BudgetExceeded.selector;
            errKind = 5;
        } else if (pushOverPolicy) {
            expectedErr = NativeExecutionPolicy.ExecutionPolicyDenied.selector;
            errKind = 6;
        }

        vm.prank(who);
        try account.swapExactIn(address(wokb), amountIn, minOut, type(uint64).max) returns (uint256 amountOut) {
            require(expectedErr == bytes4(0) && amountOut >= minOut, "unexpected settlement");
            g.remaining -= amountIn;
            if (g.remaining == 0) ++budgetExhaustions;
            totalWokbSpent += amountIn;
            totalUsdcReceived += amountOut;
            ++successfulSwaps;
        } catch (bytes memory err) {
            require(expectedErr != bytes4(0) && bytes4(err) == expectedErr, "unexpected revert");
            if (errKind == 1) ++rejectedUnauthorized;
            else if (errKind == 2) ++rejectedRevoked;
            else if (errKind == 3) ++rejectedExpired;
            else if (errKind == 4) ++rejectedOverPerCall;
            else if (errKind == 5) ++rejectedOverCumulative;
            else if (errKind == 6) ++rejectedPolicy101Bps;
        }
    }

    function ownerWithdraw(bool takeUsdc, uint16 fracRaw) external {
        if (takeUsdc) {
            uint256 bal = usdc.balanceOf(address(account));
            if (bal == 0) return;
            uint256 amt = 1 + (uint256(fracRaw) % bal);
            vm.prank(account.owner());
            account.withdraw(address(usdc), amt);
            totalOwnerWithdrawnUsdc += amt;
            ++ownerWithdraws;
        } else {
            uint256 bal = wokb.balanceOf(address(account));
            // Keep at least 10 WOKB in the account for ongoing fuzz swaps
            if (bal <= 10e18) return;
            uint256 maxTake = bal - 10e18;
            uint256 amt = 1 + (uint256(fracRaw) % (maxTake > 1e18 ? 1e18 : maxTake));
            vm.prank(account.owner());
            account.withdraw(address(wokb), amt);
            totalOwnerWithdrawnWokb += amt;
            ++ownerWithdraws;
        }
    }
}

contract MainnetGrantInvariantTest is TapeOutOfflineHarness {
    uint256 private constant INITIAL_WOKB = 1_000e18;

    PilotToken private usdc;
    PilotToken private wokb;
    MockFeed private usdcFeed;
    MockFeed private okbFeed;
    MockFeed private sequencerFeed;
    TestnetInventoryVenue private venue;
    SinglePoolSwapAdapter private swapAdapter;
    NativeExecutionPolicy private executionPolicy;
    MainnetSentinelAccount private account;
    MainnetGrantHandler private handler;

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
        usdcFeed.set(1e8, block.timestamp - 100, block.timestamp - 100);
        okbFeed.set(84e8, block.timestamp - 10, block.timestamp - 10);

        ChainlinkSwapQuoteSource quoteSource = new ChainlinkSwapQuoteSource(
            address(usdc), address(wokb), address(usdcFeed), address(okbFeed), address(sequencerFeed)
        );
        venue = new TestnetInventoryVenue(address(usdc), address(wokb), 1e18, 84e18);
        swapAdapter = new SinglePoolSwapAdapter(
            address(venue), address(venue), address(usdc), address(wokb), address(quoteSource), 86_400, 500
        );
        account = new MainnetSentinelAccount(
            address(this), IMainnetSwapAdapter(address(swapAdapter)), IMainnetExecutionPolicy(address(executionPolicy))
        );

        usdc.mint(address(venue), 10_000_000e6);
        wokb.mint(address(account), INITIAL_WOKB);

        handler = new MainnetGrantHandler(account, swapAdapter, wokb, usdc, usdcFeed, okbFeed);

        // Deterministic seed prefix guaranteeing every §4 coverage bucket is reachable and exercised in every run:
        // 1. Unlisted unauthorized rejection
        handler.swap(0, 5, false, false);
        // 2. Grant FIRST: perCall=0.015, cumulative=0.025 -> over-per-call, success, over-cumulative, 101bps deny, exact exhaustion
        handler.setGrant(false, 14, 10); // perCall=0.015, cumulative=0.025
        handler.swap(2, 20, false, false); // 0.021 > 0.015 -> rejectedOverPerCall
        handler.swap(2, 14, false, false); // 0.015 -> successfulSwaps (remaining=0.010)
        handler.swap(2, 11, false, false); // 0.012 <= 0.015, > 0.010 -> rejectedOverCumulative
        handler.swap(2, 4, true, false); // 101 bps -> rejectedPolicy101Bps
        handler.swap(2, 9, false, true); // exact remaining 0.010 -> budgetExhaustions
        // 3. Grant SECOND, expire it, verify rejectedExpired
        handler.setGrant(true, 10, 10);
        handler.advance(350);
        handler.swap(1, 5, false, false); // rejectedExpired
        // 4. Re-grant FIRST, revoke single grant, verify rejectedRevoked
        handler.setGrant(false, 10, 10);
        handler.revokeGrant(false);
        handler.swap(2, 5, false, false); // rejectedRevoked
        // 5. Grant SECOND, emergency revoke all, verify owner withdrawal works immediately
        handler.setGrant(true, 10, 10);
        handler.emergencyRevoke();
        handler.swap(1, 5, false, false); // rejectedRevoked
        handler.ownerWithdraw(true, 500);
        handler.ownerWithdraw(false, 500);
        // 6. Leave an active grant for fuzzing continuation
        handler.setGrant(true, 15, 30);
    }

    function targetContracts() public view returns (address[] memory targets) {
        targets = new address[](1);
        targets[0] = address(handler);
    }

    function testFuzz_SlippageBoundaryMatchesNativeCircuit(uint16 bps) external {
        uint16 clamped = uint16(uint256(bps) % 1024);
        _bindEvalVector(0x0f, clamped);
        if (clamped <= 100) {
            executionPolicy.enforceSwap(0x0f, clamped);
        } else {
            try executionPolicy.enforceSwap(0x0f, clamped) {
                revert("expected ExecutionPolicyDenied");
            } catch (bytes memory err) {
                require(bytes4(err) == NativeExecutionPolicy.ExecutionPolicyDenied.selector);
            }
        }
    }

    function testAudit_HandlerCoverageBucketsAllNonZero() external view {
        require(handler.successfulSwaps() >= 2, "successfulSwaps");
        require(handler.rejectedUnauthorized() >= 1, "rejectedUnauthorized");
        require(handler.rejectedOverPerCall() >= 1, "rejectedOverPerCall");
        require(handler.rejectedOverCumulative() >= 1, "rejectedOverCumulative");
        require(handler.rejectedExpired() >= 1, "rejectedExpired");
        require(handler.rejectedRevoked() >= 2, "rejectedRevoked");
        require(handler.rejectedPolicy101Bps() >= 1, "rejectedPolicy101Bps");
        require(handler.budgetExhaustions() >= 1, "budgetExhaustions");
        require(handler.grantsSet() >= 5, "grantsSet");
        require(handler.grantsRevoked() >= 1, "grantsRevoked");
        require(handler.emergencyRevokes() >= 1, "emergencyRevokes");
        require(handler.ownerWithdraws() >= 2, "ownerWithdraws");
    }

    function invariant_MainnetGrantAccountingAndZeroLeakage() public view {
        uint256 expectedCount;
        for (uint256 i; i < 2; ++i) {
            address who = handler.actor(i == 1);
            (uint256 mMax, uint256 mRem, uint64 mExp,) = handler.model(who);
            (uint256 aMax, uint256 aRem, uint64 aExp) = account.grants(who, address(swapAdapter), 5, address(wokb));
            require(aMax == mMax && aRem == mRem && aExp == mExp, "grant state drift");
            if (aExp != 0) {
                ++expectedCount;
                bool found;
                for (uint256 j; j < account.operatorCount(); ++j) {
                    if (account.operatorAt(j) == who) found = true;
                }
                require(found, "operator missing from enumeration");
            }
            require(wokb.balanceOf(who) == 0 && usdc.balanceOf(who) == 0, "operator received funds");
        }
        require(wokb.balanceOf(handler.UNLISTED()) == 0 && usdc.balanceOf(handler.UNLISTED()) == 0, "unlisted received funds");
        require(account.operatorCount() == expectedCount, "operator count mismatch");
        require(account.operatorEpoch() == handler.emergencyRevokes(), "epoch mismatch");
        require(wokb.allowance(address(account), address(swapAdapter)) == 0, "account allowance leaked");
        require(wokb.allowance(address(swapAdapter), address(venue)) == 0, "adapter allowance leaked");
        require(wokb.balanceOf(address(swapAdapter)) == 0 && usdc.balanceOf(address(swapAdapter)) == 0, "adapter balance");
        require(
            wokb.balanceOf(address(account)) + handler.totalWokbSpent() + handler.totalOwnerWithdrawnWokb()
                == INITIAL_WOKB,
            "wokb conservation"
        );
        require(
            usdc.balanceOf(address(account)) + handler.totalOwnerWithdrawnUsdc() == handler.totalUsdcReceived(),
            "usdc conservation"
        );
        require(wokb.balanceOf(address(this)) == handler.totalOwnerWithdrawnWokb(), "owner wokb recovery mismatch");
        require(usdc.balanceOf(address(this)) == handler.totalOwnerWithdrawnUsdc(), "owner usdc recovery mismatch");
        // Assert all 12 §4 coverage buckets remain non-zero across every invariant run
        require(
            handler.successfulSwaps() > 0 && handler.rejectedUnauthorized() > 0 && handler.rejectedOverPerCall() > 0
                && handler.rejectedOverCumulative() > 0 && handler.rejectedExpired() > 0
                && handler.rejectedRevoked() > 0 && handler.rejectedPolicy101Bps() > 0
                && handler.budgetExhaustions() > 0 && handler.grantsSet() > 0 && handler.grantsRevoked() > 0
                && handler.emergencyRevokes() > 0 && handler.ownerWithdraws() > 0,
            "coverage bucket missing"
        );
    }
}
