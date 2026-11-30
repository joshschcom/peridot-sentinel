// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {NativeExecutionPolicy} from "../../src/mainnet/NativeExecutionPolicy.sol";
import {
    MainnetSentinelAccount,
    IMainnetSwapAdapter,
    IMainnetExecutionPolicy
} from "../../src/mainnet/MainnetSentinelAccount.sol";
import {SinglePoolSwapAdapter} from "../../src/swap/SinglePoolSwapAdapter.sol";
import {ChainlinkSwapQuoteSource} from "../../src/swap/ChainlinkSwapQuoteSource.sol";
import {TestnetInventoryVenue} from "../../src/swap/TestnetInventoryVenue.sol";
import {TapeOutMainnetFixture} from "./TapeOutMainnetFixture.sol";

interface MainnetVm {
    function getCode(string calldata artifact) external returns (bytes memory);
    function readFile(string calldata path) external view returns (string memory);
    function parseJsonBytes(string calldata data, string calldata path) external pure returns (bytes memory);
    function prank(address sender) external;
    function warp(uint256 timestamp) external;
    function chainId(uint256 newChainId) external;
    function deal(address who, uint256 newBalance) external;
    function etch(address target, bytes calldata code) external;
    function store(address target, bytes32 slot, bytes32 value) external;
    function mockCall(address target, bytes calldata data, bytes calldata ret) external;
    function mockCallRevert(address target, bytes calldata data, bytes calldata ret) external;
    function clearMockedCalls() external;
    function expectRevert(bytes4 selector) external;
    function expectRevert(bytes calldata reason) external;
    function expectEmit(bool, bool, bool, bool, address) external;
}

interface IRefEvalCPU {
    function addReferenceCircuit(bytes calldata netlist) external returns (uint256);
    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory);
}

contract MockFeed {
    uint8 public constant decimals = 8;
    int256 public answer;
    uint256 public startedAt;
    uint256 public updatedAt;
    uint80 public roundId = 1;
    uint80 public answeredInRound = 1;

    function set(int256 answer_, uint256 startedAt_, uint256 updatedAt_) external {
        answer = answer_;
        startedAt = startedAt_;
        updatedAt = updatedAt_;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (roundId, answer, startedAt, updatedAt, answeredInRound);
    }
}

/// @notice ERC-20 with optional observer hook to inspect exact approvals and attempt reentrancy.
contract PilotToken is ERC20 {
    uint8 private immutable dec;
    address public watchAccount;
    address public watchSpender;
    uint256 public observedApproval;
    bool public attemptReentry;
    uint8 public reentryMode; // 0 = swapExactIn, 1 = withdraw, 2 = revokeAllOperators
    bytes4 public reentryError;
    bool public failNextApprove;
    bool public failZeroApprove;

    constructor(string memory name_, string memory symbol_, uint8 decimals_) ERC20(name_, symbol_) {
        dec = decimals_;
    }

    function decimals() public view override returns (uint8) {
        return dec;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function configureObserver(address account_, address spender_, bool reenter_, uint8 mode_) external {
        watchAccount = account_;
        watchSpender = spender_;
        attemptReentry = reenter_;
        reentryMode = mode_;
        observedApproval = 0;
        reentryError = bytes4(0);
    }

    function setApproveFaults(bool failNext_, bool failZero_) external {
        failNextApprove = failNext_;
        failZeroApprove = failZero_;
    }

    function approve(address spender, uint256 amount) public override returns (bool) {
        if (failNextApprove && amount > 0 && (watchAccount == address(0) || msg.sender == watchAccount)) {
            failNextApprove = false;
            return false;
        }
        if (failZeroApprove && amount == 0 && (watchAccount == address(0) || msg.sender == watchAccount)) {
            failZeroApprove = false;
            return false;
        }
        return super.approve(spender, amount);
    }

    function transferFrom(address from, address to, uint256 amount) public override returns (bool) {
        if (from == watchAccount && msg.sender == watchSpender) {
            observedApproval = allowance(watchAccount, watchSpender);
            if (attemptReentry) {
                attemptReentry = false;
                _tryReenter();
            }
        }
        return super.transferFrom(from, to, amount);
    }

    function transfer(address to, uint256 amount) public override returns (bool) {
        if (msg.sender == watchAccount && attemptReentry) {
            attemptReentry = false;
            _tryReenter();
        }
        return super.transfer(to, amount);
    }

    function _tryReenter() private {
        bytes memory payload;
        if (reentryMode == 0) {
            payload = abi.encodeCall(MainnetSentinelAccount.swapExactIn, (address(this), 1, 1, type(uint64).max));
        } else if (reentryMode == 1) {
            payload = abi.encodeCall(MainnetSentinelAccount.withdraw, (address(this), 1));
        } else {
            payload = abi.encodeCall(MainnetSentinelAccount.revokeAllOperators, ());
        }
        (bool ok, bytes memory ret) = watchAccount.call(payload);
        require(!ok && ret.length >= 4, "reentry unexpectedly succeeded");
        reentryError = bytes4(ret);
    }
}

/// @notice Shared offline TapeOut CPU #410 test harness. Etches exact X Layer 196 pinned runtime bytecodes
/// at CPU, BEACON, and IMPLEMENTATION so all EXTCODEHASH checks run unmodified, while wiring circuit
/// evaluation through the exact 59-gate execution.json netlist so offline Paris EVM tests stay deterministic.
abstract contract TapeOutOfflineHarness {
    MainnetVm internal constant vm = MainnetVm(address(uint160(uint256(keccak256("hevm cheat code")))));

    address internal constant CPU = 0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5;
    address internal constant FACTORY = 0x1f09DAeFA827f02CBb40967cc91b259763760761;
    address internal constant BEACON = 0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C;
    address internal constant IMPLEMENTATION = 0x977f217887E085D298Cb3819cDAD5A0ee35F29B2;

    uint256 internal constant CIRCUIT_ID = 1;
    IRefEvalCPU internal refCpu;
    uint256 internal refCircuitId;
    bytes internal execNetlist;

    function _initTapeOutHarness() internal {
        bytes memory creation = vm.getCode("../out/DevelopmentReferenceProcessor.sol/DevelopmentReferenceProcessor.json");
        address deployed;
        assembly ("memory-safe") {
            deployed := create(0, add(creation, 32), mload(creation))
        }
        require(deployed.code.length != 0, "ref cpu deploy");
        refCpu = IRefEvalCPU(deployed);
        execNetlist = vm.parseJsonBytes(vm.readFile("policy/execution.json"), ".netlist");
        refCircuitId = refCpu.addReferenceCircuit(execNetlist);

        // Etch exact X Layer 196 runtime bytecodes so EXTCODEHASH pins match production verbatim.
        vm.etch(CPU, TapeOutMainnetFixture.cpuCode());
        vm.etch(BEACON, TapeOutMainnetFixture.beaconCode());
        vm.etch(IMPLEMENTATION, TapeOutMainnetFixture.implementationCode());
        vm.etch(FACTORY, hex"00");

        _wireStandardTapeOutMocks();
    }

    function _wireStandardTapeOutMocks() internal {
        vm.mockCall(BEACON, abi.encodeWithSignature("implementation()"), abi.encode(IMPLEMENTATION));
        vm.mockCall(FACTORY, abi.encodeWithSignature("isCPU(address)", CPU), abi.encode(true));
        vm.mockCall(FACTORY, abi.encodeWithSignature("cpuAt(uint256)", uint256(410)), abi.encode(CPU));
        vm.mockCall(
            CPU,
            abi.encodeWithSignature("circuitInfo(uint256)", CIRCUIT_ID),
            abi.encode(uint32(20), uint32(1), uint32(0), uint32(59))
        );
        vm.mockCall(CPU, abi.encodeWithSignature("netlist(uint256)", CIRCUIT_ID), abi.encode(execNetlist));
    }

    function _bindEvalVector(uint8 checks, uint16 slippageBps) internal {
        bytes memory ctx = abi.encodePacked(uint8(5 | (checks << 4)), uint8(slippageBps), uint8(slippageBps >> 8));
        bytes memory out = refCpu.eval(refCircuitId, ctx);
        vm.mockCall(CPU, abi.encodeWithSignature("eval(uint256,bytes)", CIRCUIT_ID, ctx), abi.encode(out));
    }

    function _bindCommonSwapVectors() internal {
        // Bind slippage 0..105 bps with checks=0x0f and missing-check-bit vectors via real 59-gate netlist evaluation
        for (uint16 bps = 0; bps <= 105; ++bps) {
            _bindEvalVector(0x0f, bps);
        }
        for (uint8 i = 0; i < 4; ++i) {
            _bindEvalVector(0x0f ^ (uint8(1) << i), 0);
        }
    }
}

/// @notice Comprehensive 15-point mainnet release check test suite.
contract MainnetPilotReleaseChecksTest is TapeOutOfflineHarness {
    address private constant OPERATOR = address(0xB0B);
    address private constant OPERATOR_2 = address(0xCAFE);
    address private constant ATTACKER = address(0xBAD);

    PilotToken private usdc;
    PilotToken private wokb;
    MockFeed private usdcFeed;
    MockFeed private okbFeed;
    MockFeed private sequencerFeed;
    ChainlinkSwapQuoteSource private quoteSource;
    TestnetInventoryVenue private venue;
    SinglePoolSwapAdapter private swapAdapter;
    NativeExecutionPolicy private executionPolicy;
    MainnetSentinelAccount private account;

    event GrantSet(
        address indexed operator,
        address indexed adapter,
        uint8 indexed op,
        address inputAsset,
        uint256 maxPerCall,
        uint256 cumulativeLimit,
        uint64 expiry
    );
    event GrantRevoked(address indexed operator, address indexed adapter, uint8 indexed op, address inputAsset);
    event AllOperatorsRevoked(uint256 indexed newEpoch);
    event SwapSettled(
        address indexed operator,
        address indexed tokenIn,
        address indexed tokenOut,
        uint256 amountIn,
        uint256 amountOut,
        uint16 slippageBps
    );
    event Withdrawn(address indexed asset, address indexed owner, uint256 amount);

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

        quoteSource = new ChainlinkSwapQuoteSource(
            address(usdc), address(wokb), address(usdcFeed), address(okbFeed), address(sequencerFeed)
        );
        venue = new TestnetInventoryVenue(address(usdc), address(wokb), 1e18, 84e18);
        swapAdapter = new SinglePoolSwapAdapter(
            address(venue), address(venue), address(usdc), address(wokb), address(quoteSource), 86_400, 500
        );
        account = new MainnetSentinelAccount(
            address(this), IMainnetSwapAdapter(address(swapAdapter)), IMainnetExecutionPolicy(address(executionPolicy))
        );

        usdc.mint(address(venue), 100_000e6);
        wokb.mint(address(venue), 1_000e18);
        wokb.mint(address(account), 1e18);
        usdc.mint(address(account), 100e6);
    }

    function _grant(address op, address asset, uint256 perCall, uint256 cumulative, uint64 expiry) private {
        account.setGrant(op, address(swapAdapter), 5, asset, perCall, cumulative, expiry);
    }

    // Check 1: Authorized swap succeeds with exact settlement & budget debit
    function test01_AuthorizedSwapSucceeds() external {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        uint256 amountIn = 0.05e18; // ~$4.20 at $84/OKB
        _grant(OPERATOR, address(wokb), 0.1e18, 0.25e18, expiry);

        (uint256 expected,,) = swapAdapter.executionQuote(address(wokb), amountIn);
        require(expected == 4_200_000, "expected $4.20");
        uint256 minOut = (expected * 9900) / 10_000; // 100 bps exact boundary

        uint256 wokbBefore = wokb.balanceOf(address(account));
        uint256 usdcBefore = usdc.balanceOf(address(account));

        vm.expectEmit(true, true, true, true, address(account));
        emit SwapSettled(OPERATOR, address(wokb), address(usdc), amountIn, 4_197_900, 100);

        vm.prank(OPERATOR);
        uint256 out = account.swapExactIn(address(wokb), amountIn, minOut, expiry);
        require(out == 4_197_900, "venue 5 bps fee out");
        require(wokb.balanceOf(address(account)) == wokbBefore - amountIn);
        require(usdc.balanceOf(address(account)) == usdcBefore + out);
        require(usdc.balanceOf(OPERATOR) == 0 && wokb.balanceOf(OPERATOR) == 0);
        (, uint256 remaining,) = account.grants(OPERATOR, address(swapAdapter), 5, address(wokb));
        require(remaining == 0.2e18);
    }

    // Check 2: Unauthorized operator or op rejected
    function test02_UnauthorizedOperatorAndOpRejected() external {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        _grant(OPERATOR, address(wokb), 0.1e18, 0.2e18, expiry);

        vm.prank(ATTACKER);
        vm.expectRevert(MainnetSentinelAccount.OperatorNotAuthorized.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.OperatorNotAuthorized.selector);
        account.swapExactIn(address(usdc), 10e6, 0.118e18, expiry);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.OwnerOnly.selector);
        account.setGrant(OPERATOR, address(swapAdapter), 5, address(usdc), 10e6, 10e6, expiry);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.OwnerOnly.selector);
        account.revokeGrant(OPERATOR, address(swapAdapter), 5, address(wokb));

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.OwnerOnly.selector);
        account.revokeAllOperators();
    }

    // Check 3: Excess per-call budget rejected
    function test03_ExcessPerCallBudgetRejected() external {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        _grant(OPERATOR, address(wokb), 0.05e18, 0.2e18, expiry);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.BudgetExceeded.selector);
        account.swapExactIn(address(wokb), 0.05e18 + 1, 4_158_000, expiry);

        (, uint256 remaining,) = account.grants(OPERATOR, address(swapAdapter), 5, address(wokb));
        require(remaining == 0.2e18);
    }

    // Check 4: Excess cumulative budget rejected
    function test04_ExcessCumulativeBudgetRejected() external {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        _grant(OPERATOR, address(wokb), 0.06e18, 0.1e18, expiry);

        vm.prank(OPERATOR);
        account.swapExactIn(address(wokb), 0.06e18, 4_989_600, expiry);

        (, uint256 remaining,) = account.grants(OPERATOR, address(swapAdapter), 5, address(wokb));
        require(remaining == 0.04e18);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.BudgetExceeded.selector);
        account.swapExactIn(address(wokb), 0.04e18 + 1, 3_326_400, expiry);

        vm.prank(OPERATOR);
        account.swapExactIn(address(wokb), 0.04e18, 3_326_400, expiry);
        (, remaining,) = account.grants(OPERATOR, address(swapAdapter), 5, address(wokb));
        require(remaining == 0);
    }

    // Check 5: Expired grant rejected
    function test05_ExpiredGrantRejected() external {
        uint64 expiry = uint64(block.timestamp + 100);
        _grant(OPERATOR, address(wokb), 0.05e18, 0.1e18, expiry);

        vm.warp(expiry);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.OperatorExpired.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry + 100);

        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry + 100);
    }

    // Check 6: Revoked grant + constant-time emergency revokeAllOperators
    function test06_RevokedGrantAndConstantTimeEmergencyEpoch() external {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        _grant(OPERATOR, address(wokb), 0.05e18, 0.2e18, expiry);
        _grant(OPERATOR, address(usdc), 10e6, 20e6, expiry);
        _grant(OPERATOR_2, address(wokb), 0.05e18, 0.1e18, expiry);
        require(account.operatorCount() == 2);

        account.revokeGrant(OPERATOR, address(swapAdapter), 5, address(wokb));
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.OperatorNotAuthorized.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);
        require(account.operatorCount() == 2);

        require(account.operatorEpoch() == 0);
        vm.expectEmit(true, false, false, false, address(account));
        emit AllOperatorsRevoked(1);
        account.revokeAllOperators();
        require(account.operatorEpoch() == 1);
        require(account.operatorCount() == 0);

        (uint256 m, uint256 r, uint64 e) = account.grants(OPERATOR, address(swapAdapter), 5, address(usdc));
        require(m == 0 && r == 0 && e == 0);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.OperatorNotAuthorized.selector);
        account.swapExactIn(address(usdc), 5e6, 0.059e18, expiry);

        vm.prank(OPERATOR_2);
        vm.expectRevert(MainnetSentinelAccount.OperatorNotAuthorized.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);

        _grant(OPERATOR, address(wokb), 0.05e18, 0.05e18, expiry);
        require(account.operatorCount() == 1 && account.operatorAt(0) == OPERATOR);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.OperatorNotAuthorized.selector);
        account.swapExactIn(address(usdc), 5e6, 0.059e18, expiry);
    }

    // Check 7: Unauthorized withdrawal & ETH/fallback rejection
    function test07_UnauthorizedWithdrawalAndNoFallbackRejected() external {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        _grant(OPERATOR, address(wokb), 0.1e18, 0.1e18, expiry);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.OwnerOnly.selector);
        account.withdraw(address(wokb), 1);

        vm.prank(ATTACKER);
        vm.expectRevert(MainnetSentinelAccount.OwnerOnly.selector);
        account.withdraw(address(usdc), 1);

        vm.expectRevert(MainnetSentinelAccount.InvalidAmount.selector);
        account.withdraw(address(wokb), 0);

        vm.expectRevert(MainnetSentinelAccount.InsufficientInput.selector);
        account.withdraw(address(wokb), 10e18);

        (bool ethOk,) = address(account).call{value: 1 wei}("");
        require(!ethOk, "ETH transfer must fail");

        (bool arbOk,) = address(account).call(abi.encodeWithSignature("arbitraryCall(address,bytes)", ATTACKER, hex""));
        require(!arbOk, "arbitrary call must fail");
    }

    // Check 8: Unapproved target / asset / grant params rejected
    function test08_UnapprovedTargetAssetAndGrantParamsRejected() external {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        address fakeToken = address(new PilotToken("Fake", "FAKE", 18));

        vm.expectRevert(MainnetSentinelAccount.InvalidGrant.selector);
        account.setGrant(OPERATOR, address(0x1234), 5, address(wokb), 1, 1, expiry);

        vm.expectRevert(MainnetSentinelAccount.InvalidGrant.selector);
        account.setGrant(OPERATOR, address(swapAdapter), 2, address(wokb), 1, 1, expiry);

        vm.expectRevert(MainnetSentinelAccount.InvalidGrant.selector);
        account.setGrant(OPERATOR, address(swapAdapter), 5, fakeToken, 1, 1, expiry);

        vm.expectRevert(MainnetSentinelAccount.InvalidGrant.selector);
        account.setGrant(address(0), address(swapAdapter), 5, address(wokb), 1, 1, expiry);

        vm.expectRevert(MainnetSentinelAccount.InvalidGrant.selector);
        account.setGrant(address(this), address(swapAdapter), 5, address(wokb), 1, 1, expiry);

        vm.expectRevert(MainnetSentinelAccount.InvalidGrant.selector);
        account.setGrant(address(account), address(swapAdapter), 5, address(wokb), 1, 1, expiry);

        vm.expectRevert(MainnetSentinelAccount.InvalidGrant.selector);
        account.setGrant(OPERATOR, address(swapAdapter), 5, address(wokb), 0, 1, expiry);

        vm.expectRevert(MainnetSentinelAccount.InvalidGrant.selector);
        account.setGrant(OPERATOR, address(swapAdapter), 5, address(wokb), 2, 1, expiry);

        vm.expectRevert(MainnetSentinelAccount.InvalidGrant.selector);
        account.setGrant(OPERATOR, address(swapAdapter), 5, address(wokb), 1, 1, uint64(block.timestamp));

        vm.expectRevert(MainnetSentinelAccount.InvalidAsset.selector);
        account.swapExactIn(fakeToken, 1e18, 1, expiry);

        vm.expectRevert(MainnetSentinelAccount.InvalidAsset.selector);
        account.withdraw(fakeToken, 1);
    }

    // Check 9: Insufficient minOut & 101 bps policy deny
    function test09_InsufficientMinOutAnd101BpsNativeCircuitDeny() external {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        uint256 amountIn = 0.05e18; // expectedOut = 4_200_000
        _grant(OPERATOR, address(wokb), 0.1e18, 0.2e18, expiry);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.SlippageExceeded.selector);
        account.swapExactIn(address(wokb), amountIn, 0, expiry);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.SlippageExceeded.selector);
        account.swapExactIn(address(wokb), amountIn, 3_989_999, expiry);

        // 100.01 bps rounds up via Ceil to 101 bps -> denied by EXECUTION circuit
        vm.prank(OPERATOR);
        vm.expectRevert(NativeExecutionPolicy.ExecutionPolicyDenied.selector);
        account.swapExactIn(address(wokb), amountIn, 4_157_999, expiry);

        executionPolicy.enforceSwap(0x0f, 0);
        executionPolicy.enforceSwap(0x0f, 100);
        vm.expectRevert(NativeExecutionPolicy.ExecutionPolicyDenied.selector);
        executionPolicy.enforceSwap(0x0f, 101);
        for (uint8 i; i < 4; ++i) {
            vm.expectRevert(NativeExecutionPolicy.ExecutionPolicyDenied.selector);
            executionPolicy.enforceSwap(0x0f ^ (uint8(1) << i), 0);
        }
        vm.expectRevert(NativeExecutionPolicy.InvalidContext.selector);
        executionPolicy.encodeSwap(16, 0);
        vm.expectRevert(NativeExecutionPolicy.InvalidContext.selector);
        executionPolicy.encodeSwap(15, 1024);
    }

    // Check 10: Circuit failure / malformed return / pin tampering blocks swap while owner exit stays live
    function test10_CircuitFailureMalformedReturnAndPinTamperingBlockExecution() external {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        bytes4 evalSel = bytes4(keccak256("eval(uint256,bytes)"));

        // Clear exact-calldata eval mocks so 4-byte-selector fault mocks take effect
        vm.clearMockedCalls();
        _wireStandardTapeOutMocks();

        // 10a: Malformed eval returns & revert fail closed
        vm.mockCallRevert(CPU, abi.encodePacked(evalSel), bytes(""));
        vm.expectRevert(NativeExecutionPolicy.ExecutionEvaluationFailed.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);

        vm.mockCall(CPU, abi.encodePacked(evalSel), hex"01");
        vm.expectRevert(NativeExecutionPolicy.ExecutionEvaluationFailed.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);

        vm.mockCall(CPU, abi.encodePacked(evalSel), abi.encode(hex"02"));
        vm.expectRevert(NativeExecutionPolicy.ExecutionEvaluationFailed.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);

        vm.mockCall(CPU, abi.encodePacked(evalSel), bytes.concat(abi.encode(hex"01"), abi.encode(uint256(0))));
        vm.expectRevert(NativeExecutionPolicy.ExecutionEvaluationFailed.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);

        vm.clearMockedCalls();
        _wireStandardTapeOutMocks();
        _bindCommonSwapVectors();

        // 10b: Beacon implementation changed -> IdentityMismatch
        vm.mockCall(BEACON, abi.encodeWithSignature("implementation()"), abi.encode(ATTACKER));
        vm.expectRevert(NativeExecutionPolicy.IdentityMismatch.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);
        vm.mockCall(BEACON, abi.encodeWithSignature("implementation()"), abi.encode(IMPLEMENTATION));

        // 10c: Implementation codehash tampered -> IdentityMismatch
        vm.etch(IMPLEMENTATION, hex"00");
        vm.expectRevert(NativeExecutionPolicy.IdentityMismatch.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);
        vm.etch(IMPLEMENTATION, TapeOutMainnetFixture.implementationCode());

        // 10d: Beacon codehash tampered -> IdentityMismatch
        vm.etch(BEACON, hex"00");
        vm.expectRevert(NativeExecutionPolicy.IdentityMismatch.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);
        vm.etch(BEACON, TapeOutMainnetFixture.beaconCode());

        // 10e: CPU codehash tampered -> IdentityMismatch
        vm.etch(CPU, hex"00");
        vm.expectRevert(NativeExecutionPolicy.IdentityMismatch.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);
        vm.etch(CPU, TapeOutMainnetFixture.cpuCode());

        // 10f: ExecutionPolicy or SwapAdapter codehash tampered -> AdapterChanged
        bytes memory origPolicy = address(executionPolicy).code;
        vm.etch(address(executionPolicy), hex"00");
        vm.expectRevert(MainnetSentinelAccount.AdapterChanged.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);
        vm.etch(address(executionPolicy), origPolicy);

        bytes memory origSwap = address(swapAdapter).code;
        vm.etch(address(swapAdapter), hex"00");
        vm.expectRevert(MainnetSentinelAccount.AdapterChanged.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);

        // Even while swapAdapter is tampered, owner can still withdraw all idle funds!
        account.withdraw(address(wokb), 0.1e18);
        require(wokb.balanceOf(address(this)) == 0.1e18);
        vm.etch(address(swapAdapter), origSwap);
    }

    // Check 11: Bidirectional accounting, budget updates & enumeration
    function test11_BidirectionalAccountingAndBudgetUpdates() external {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        _grant(OPERATOR, address(wokb), 0.05e18, 0.1e18, expiry);
        _grant(OPERATOR, address(usdc), 20e6, 50e6, expiry);

        vm.prank(OPERATOR);
        uint256 usdcOut = account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);
        require(usdcOut == 4_197_900);

        (uint256 expWokb,,) = swapAdapter.executionQuote(address(usdc), 20e6);
        uint256 minWokb = (expWokb * 9900) / 10_000 + 1; // ceil-safe <= 100 bps
        uint256 wokbBefore = wokb.balanceOf(address(account));
        uint256 usdcBefore = usdc.balanceOf(address(account));

        vm.prank(OPERATOR);
        uint256 wokbOut = account.swapExactIn(address(usdc), 20e6, minWokb, expiry);
        require(wokbOut >= minWokb);
        require(wokb.balanceOf(address(account)) == wokbBefore + wokbOut);
        require(usdc.balanceOf(address(account)) == usdcBefore - 20e6);
        require(wokb.balanceOf(address(swapAdapter)) == 0 && usdc.balanceOf(address(swapAdapter)) == 0);

        (, uint256 remWokb,) = account.grants(OPERATOR, address(swapAdapter), 5, address(wokb));
        (, uint256 remUsdc,) = account.grants(OPERATOR, address(swapAdapter), 5, address(usdc));
        require(remWokb == 0.05e18 && remUsdc == 30e6);
    }

    // Check 12: Owner full asset recovery
    function test12_OwnerFullAssetRecovery() external {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        _grant(OPERATOR, address(wokb), 0.05e18, 0.1e18, expiry);

        vm.prank(OPERATOR);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);

        account.revokeAllOperators();

        uint256 remWokb = wokb.balanceOf(address(account));
        uint256 remUsdc = usdc.balanceOf(address(account));
        require(remWokb == 0.95e18 && remUsdc == 104_197_900);

        vm.expectEmit(true, true, false, true, address(account));
        emit Withdrawn(address(wokb), address(this), remWokb);
        account.withdraw(address(wokb), remWokb);

        vm.expectEmit(true, true, false, true, address(account));
        emit Withdrawn(address(usdc), address(this), remUsdc);
        account.withdraw(address(usdc), remUsdc);

        require(wokb.balanceOf(address(account)) == 0 && usdc.balanceOf(address(account)) == 0);
        require(wokb.balanceOf(address(this)) == remWokb && usdc.balanceOf(address(this)) == remUsdc);
    }

    // Check 13: Rejected ops leave balances, budget, and allowances unchanged
    function test13_RejectedOpsLeaveBalancesAndBudgetUnchanged() external {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        _grant(OPERATOR, address(wokb), 0.5e18, 1e18, expiry);

        uint256 wokb0 = wokb.balanceOf(address(account));
        uint256 usdc0 = usdc.balanceOf(address(account));

        vm.prank(OPERATOR);
        vm.expectRevert(NativeExecutionPolicy.ExecutionPolicyDenied.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_157_999, expiry);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.DeadlineExpired.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, uint64(block.timestamp - 1));

        // Stale USDC feed (> 86,400s Chainlink heartbeat boundary) fails closed cleanly
        usdcFeed.set(1e8, block.timestamp - 86_401, block.timestamp - 86_401);
        vm.prank(OPERATOR);
        vm.expectRevert(SinglePoolSwapAdapter.QuoteExpired.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);
        usdcFeed.set(1e8, block.timestamp - 70_000, block.timestamp - 70_000);

        // Sequencer unavailable / in 1-hour recovery grace period
        sequencerFeed.set(1, block.timestamp - 2 hours, block.timestamp - 10);
        vm.prank(OPERATOR);
        vm.expectRevert(ChainlinkSwapQuoteSource.SequencerUnavailable.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);

        sequencerFeed.set(0, block.timestamp - 30 minutes, block.timestamp - 10);
        vm.prank(OPERATOR);
        vm.expectRevert(ChainlinkSwapQuoteSource.SequencerUnavailable.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);
        sequencerFeed.set(0, block.timestamp - 2 hours, block.timestamp - 10);

        // Failed post-swap approval reset inside adapter rolls back with SettlementMismatch
        wokb.setApproveFaults(false, true);
        vm.prank(OPERATOR);
        vm.expectRevert(SinglePoolSwapAdapter.SettlementMismatch.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);

        // Failed post-swap approval reset inside account rolls back with TokenOperationFailed
        wokb.configureObserver(address(account), address(swapAdapter), false, 0);
        wokb.setApproveFaults(false, true);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.TokenOperationFailed.selector);
        account.swapExactIn(address(wokb), 0.05e18, 4_158_000, expiry);

        (, uint256 rem,) = account.grants(OPERATOR, address(swapAdapter), 5, address(wokb));
        require(rem == 1e18);
        require(wokb.balanceOf(address(account)) == wokb0 && usdc.balanceOf(address(account)) == usdc0);
        require(wokb.allowance(address(account), address(swapAdapter)) == 0);
        require(wokb.allowance(address(swapAdapter), address(venue)) == 0);
    }

    // Check 14: Exact approval set -> reset to 0, recipient == account
    function test14_ApprovalsExactResetToZeroAndRecipientIsAccount() external {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        uint256 amountIn = 0.05e18;
        _grant(OPERATOR, address(wokb), 0.1e18, 0.2e18, expiry);

        wokb.configureObserver(address(account), address(swapAdapter), false, 0);
        vm.prank(OPERATOR);
        uint256 out = account.swapExactIn(address(wokb), amountIn, 4_158_000, expiry);
        require(out == 4_197_900);
        require(wokb.observedApproval() == amountIn, "exact approval during transferFrom");
        require(wokb.allowance(address(account), address(swapAdapter)) == 0, "account approval cleared");
        require(wokb.allowance(address(swapAdapter), address(venue)) == 0, "adapter approval cleared");
        require(usdc.balanceOf(OPERATOR) == 0 && usdc.balanceOf(address(swapAdapter)) == 0);

        wokb.setApproveFaults(true, false);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetSentinelAccount.TokenOperationFailed.selector);
        account.swapExactIn(address(wokb), amountIn, 4_158_000, expiry);
    }

    // Check 15: Reentrancy lock & constructor / chainId / init validation
    function test15_ReentrancyAndConstructorValidation() external {
        uint64 expiry = uint64(block.timestamp + 1 hours);
        _grant(OPERATOR, address(wokb), 0.1e18, 0.2e18, expiry);

        // 15a: Reentrancy during swapExactIn into swapExactIn, withdraw, and revokeAllOperators
        for (uint8 mode = 0; mode < 3; ++mode) {
            wokb.configureObserver(address(account), address(swapAdapter), true, mode);
            vm.prank(OPERATOR);
            account.swapExactIn(address(wokb), 0.02e18, 1_663_200, expiry);
            require(
                wokb.reentryError() == MainnetSentinelAccount.ReentrantOperation.selector
                    || wokb.reentryError() == MainnetSentinelAccount.OwnerOnly.selector,
                "reentry blocked"
            );
            if (mode == 0) {
                require(wokb.reentryError() == MainnetSentinelAccount.ReentrantOperation.selector);
            }
        }

        // 15b: Reentrancy during withdraw into swapExactIn
        wokb.configureObserver(address(account), address(swapAdapter), true, 0);
        account.withdraw(address(wokb), 0.01e18);
        require(wokb.reentryError() == MainnetSentinelAccount.ReentrantOperation.selector);

        // 15c: ChainId restrictions on NativeExecutionPolicy and MainnetSentinelAccount
        vm.chainId(1952);
        vm.expectRevert(abi.encodeWithSelector(NativeExecutionPolicy.UnsupportedChain.selector, uint256(1952)));
        new NativeExecutionPolicy(CIRCUIT_ID);

        vm.expectRevert(abi.encodeWithSelector(MainnetSentinelAccount.UnsupportedChain.selector, uint256(1952)));
        new MainnetSentinelAccount(
            address(this), IMainnetSwapAdapter(address(swapAdapter)), IMainnetExecutionPolicy(address(executionPolicy))
        );

        // Mainnet chainId 196 is explicitly allowed
        vm.chainId(196);
        NativeExecutionPolicy p196 = new NativeExecutionPolicy(CIRCUIT_ID);
        MainnetSentinelAccount a196 = new MainnetSentinelAccount(
            address(this), IMainnetSwapAdapter(address(swapAdapter)), IMainnetExecutionPolicy(address(p196))
        );
        require(a196.owner() == address(this));
        vm.chainId(31337);

        // 15d: NativeExecutionPolicy constructor rejects wrong netlist / wrong circuitId
        vm.mockCall(
            CPU,
            abi.encodeWithSignature("circuitInfo(uint256)", uint256(99)),
            abi.encode(uint32(20), uint32(1), uint32(0), uint32(59))
        );
        vm.mockCall(CPU, abi.encodeWithSignature("netlist(uint256)", uint256(99)), abi.encode(new bytes(7 * 59)));
        vm.expectRevert(NativeExecutionPolicy.InvalidCircuit.selector);
        new NativeExecutionPolicy(99);

        // 15e: NativeExecutionPolicy constructor rejects factory mismatch
        vm.mockCall(FACTORY, abi.encodeWithSignature("isCPU(address)", CPU), abi.encode(false));
        vm.expectRevert(NativeExecutionPolicy.IdentityMismatch.selector);
        new NativeExecutionPolicy(CIRCUIT_ID);
        vm.mockCall(FACTORY, abi.encodeWithSignature("isCPU(address)", CPU), abi.encode(true));

        // 15f: MainnetSentinelAccount constructor rejects zero owner / non-contract targets
        vm.expectRevert(MainnetSentinelAccount.InvalidConfiguration.selector);
        new MainnetSentinelAccount(
            address(0), IMainnetSwapAdapter(address(swapAdapter)), IMainnetExecutionPolicy(address(executionPolicy))
        );
        vm.expectRevert(MainnetSentinelAccount.InvalidConfiguration.selector);
        new MainnetSentinelAccount(
            address(this), IMainnetSwapAdapter(address(0x1234)), IMainnetExecutionPolicy(address(executionPolicy))
        );
        vm.expectRevert(MainnetSentinelAccount.InvalidConfiguration.selector);
        new MainnetSentinelAccount(
            address(this), IMainnetSwapAdapter(address(swapAdapter)), IMainnetExecutionPolicy(address(0x1234))
        );
    }
}
