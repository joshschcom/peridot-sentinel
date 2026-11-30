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

/// @notice Stateful fuzz handler modeling two independent operators on MainnetSentinelAccount.
contract MainnetGrantHandler {
    MainnetVm private constant vm = MainnetVm(address(uint160(uint256(keccak256("hevm cheat code")))));

    struct Model {
        uint256 maxPerCall;
        uint256 remaining;
        uint64 expiry;
    }

    address public constant FIRST = address(0x101);
    address public constant SECOND = address(0x202);

    MainnetSentinelAccount public immutable account;
    SinglePoolSwapAdapter public immutable swapAdapter;
    PilotToken public immutable wokb;
    PilotToken public immutable usdc;
    MockFeed public immutable usdcFeed;
    MockFeed public immutable okbFeed;

    mapping(address operator => Model) public model;
    uint256 public totalWokbSpent;
    uint256 public totalUsdcReceived;
    uint256 public completed;
    uint256 public rejected;
    uint256 public epochChanges;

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
        uint256 perCall = (1 + (uint256(perCallRaw) % 50)) * 0.001e18; // 0.001..0.05 WOKB
        uint256 cumulative = perCall + (uint256(extraRaw) % 100) * 0.001e18;
        uint64 expiry = uint64(block.timestamp + 300);
        vm.prank(account.owner());
        account.setGrant(who, address(swapAdapter), 5, address(wokb), perCall, cumulative, expiry);
        model[who] = Model(perCall, cumulative, expiry);
    }

    function revokeGrant(bool second) external {
        address who = actor(second);
        vm.prank(account.owner());
        account.revokeGrant(who, address(swapAdapter), 5, address(wokb));
        delete model[who];
    }

    function emergencyRevoke() external {
        vm.prank(account.owner());
        account.revokeAllOperators();
        delete model[FIRST];
        delete model[SECOND];
        ++epochChanges;
    }

    function advance(uint16 delta) external {
        uint256 step = 1 + (uint256(delta) % 400);
        vm.warp(block.timestamp + step);
        usdcFeed.set(1e8, block.timestamp - 100, block.timestamp - 100);
        okbFeed.set(84e8, block.timestamp - 10, block.timestamp - 10);
    }

    function swap(bool second, uint32 amountRaw, bool pushOverPolicy) external {
        address who = actor(second);
        Model storage g = model[who];
        uint256 amountIn = (1 + (uint256(amountRaw) % 60)) * 0.001e18;
        (uint256 expected,,) = swapAdapter.executionQuote(address(wokb), amountIn);
        // Either 95 bps (allowed) or 101 bps (denied by TapeOut EXECUTION circuit)
        uint256 minOut = pushOverPolicy ? (expected * 9899) / 10_000 : (expected * 9905) / 10_000 + 1;

        bytes4 expectedErr;
        if (g.expiry == 0) expectedErr = MainnetSentinelAccount.OperatorNotAuthorized.selector;
        else if (block.timestamp >= g.expiry) expectedErr = MainnetSentinelAccount.OperatorExpired.selector;
        else if (amountIn > g.maxPerCall || amountIn > g.remaining) expectedErr = MainnetSentinelAccount.BudgetExceeded.selector;
        else if (pushOverPolicy) expectedErr = NativeExecutionPolicy.ExecutionPolicyDenied.selector;

        vm.prank(who);
        try account.swapExactIn(address(wokb), amountIn, minOut, type(uint64).max) returns (uint256 amountOut) {
            require(expectedErr == bytes4(0) && amountOut >= minOut, "unexpected settlement");
            g.remaining -= amountIn;
            totalWokbSpent += amountIn;
            totalUsdcReceived += amountOut;
            ++completed;
        } catch (bytes memory err) {
            require(expectedErr != bytes4(0) && bytes4(err) == expectedErr, "unexpected revert");
            ++rejected;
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

        // Deterministic prefix guarantees live swaps, 101-bps TapeOut deny, and epoch revocation in every run.
        handler.setGrant(false, 20, 40);
        handler.swap(false, 10, false);
        handler.swap(false, 10, true);
        handler.emergencyRevoke();
        handler.swap(false, 5, false);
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

    function invariant_MainnetGrantAccountingAndZeroLeakage() public view {
        uint256 expectedCount;
        for (uint256 i; i < 2; ++i) {
            address who = handler.actor(i == 1);
            (uint256 mMax, uint256 mRem, uint64 mExp) = handler.model(who);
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
        require(account.operatorCount() == expectedCount, "operator count mismatch");
        require(account.operatorEpoch() == handler.epochChanges(), "epoch mismatch");
        require(wokb.allowance(address(account), address(swapAdapter)) == 0, "account allowance leaked");
        require(wokb.allowance(address(swapAdapter), address(venue)) == 0, "adapter allowance leaked");
        require(wokb.balanceOf(address(swapAdapter)) == 0 && usdc.balanceOf(address(swapAdapter)) == 0, "adapter balance");
        require(wokb.balanceOf(address(account)) + handler.totalWokbSpent() == INITIAL_WOKB, "wokb conservation");
        require(usdc.balanceOf(address(account)) == handler.totalUsdcReceived(), "usdc conservation");
        require(handler.completed() > 0 && handler.rejected() >= 2 && handler.epochChanges() > 0, "reachability");
    }
}
