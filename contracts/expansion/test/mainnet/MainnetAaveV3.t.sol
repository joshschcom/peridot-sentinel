// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {NativeAavePolicy} from "../../src/mainnet/NativeAavePolicy.sol";
import {
    IAavePoolAddressesProvider,
    IAaveProtocolDataProvider,
    MainnetAaveV3Adapter
} from "../../src/mainnet/MainnetAaveV3Adapter.sol";
import {IMainnetAavePolicy, MainnetAaveAccount} from "../../src/mainnet/MainnetAaveAccount.sol";
import {PilotToken, TapeOutOfflineHarness} from "./MainnetPilotReleaseChecks.t.sol";
import {TapeOutMainnetFixture} from "./TapeOutMainnetFixture.sol";

contract MockAaveAToken is ERC20 {
    address public immutable UNDERLYING_ASSET_ADDRESS;
    address public immutable POOL;

    constructor(address underlying_, address pool_) ERC20("Aave XLayer USDC", "aXlrUSDC") {
        UNDERLYING_ASSET_ADDRESS = underlying_;
        POOL = pool_;
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mintTo(address to, uint256 amount) external {
        require(msg.sender == POOL);
        _mint(to, amount);
    }

    function burnFrom(address from, uint256 amount) external {
        require(msg.sender == POOL);
        _burn(from, amount);
    }

    function transferUnderlyingTo(address to, uint256 amount) external {
        require(msg.sender == POOL);
        require(IERC20(UNDERLYING_ASSET_ADDRESS).transfer(to, amount));
    }
}

contract MockAavePoolImpl {}

contract MockAavePool {
    address public asset;
    MockAaveAToken public aToken;
    uint128 public virtualUnderlying;

    function init(address asset_, MockAaveAToken aToken_) external {
        asset = asset_;
        aToken = aToken_;
    }

    function setVirtualUnderlying(uint128 v) external {
        virtualUnderlying = v;
    }

    function getVirtualUnderlyingBalance(address) external view returns (uint128) {
        return virtualUnderlying;
    }

    function supply(address asset_, uint256 amount, address onBehalfOf, uint16) external {
        require(asset_ == asset);
        require(IERC20(asset).transferFrom(msg.sender, address(aToken), amount));
        virtualUnderlying += uint128(amount);
        aToken.mintTo(onBehalfOf, amount);
    }

    function withdraw(address asset_, uint256 amount, address to) external returns (uint256) {
        require(asset_ == asset);
        aToken.burnFrom(msg.sender, amount);
        virtualUnderlying -= uint128(amount);
        aToken.transferUnderlyingTo(to, amount);
        return amount;
    }
}

contract MockAaveDataProvider {
    address public aToken;
    bool public active = true;
    bool public frozen = false;
    bool public paused = false;
    uint256 public supplyCapWhole = 25_000_000;
    uint256 public borrowCapWhole = 20_000_000;
    uint256 public liquidityRate = 27_419_258_808_011_643_698_284_499;
    uint256 public variableBorrowRate = 39_029_375_552_276_606_621_518_618;

    constructor(address aToken_) {
        aToken = aToken_;
    }

    function setState(bool active_, bool frozen_, bool paused_, uint256 supplyCapWhole_) external {
        active = active_;
        frozen = frozen_;
        paused = paused_;
        supplyCapWhole = supplyCapWhole_;
    }

    function getReserveTokensAddresses(address) external view returns (address, address, address) {
        return (aToken, address(0), address(0xDEAD));
    }

    function getReserveConfigurationData(address)
        external
        view
        returns (uint256, uint256, uint256, uint256, uint256, bool, bool, bool, bool, bool)
    {
        return (6, 0, 7800, 10750, 1000, true, true, false, active, frozen);
    }

    function getReserveCaps(address) external view returns (uint256, uint256) {
        return (borrowCapWhole, supplyCapWhole);
    }

    function getPaused(address) external view returns (bool) {
        return paused;
    }

    function getReserveData(address)
        external
        view
        returns (uint256, uint256, uint256, uint256, uint256, uint256, uint256, uint256, uint256, uint256, uint256, uint40)
    {
        return (0, 0, IERC20(aToken).totalSupply(), 0, 0, liquidityRate, variableBorrowRate, 0, 0, 1e27, 1e27, uint40(block.timestamp));
    }
}

contract MockAaveProvider {
    address public pool;
    address public dataProvider;

    constructor(address pool_, address dataProvider_) {
        pool = pool_;
        dataProvider = dataProvider_;
    }

    function getPool() external view returns (address) {
        return pool;
    }

    function getPoolDataProvider() external view returns (address) {
        return dataProvider;
    }
}

/// @notice Comprehensive Foundry tests for NativeAavePolicy (AAVE_LENDING_POLICY_V1 58-gate NAND),
/// MainnetAaveV3Adapter, and MainnetAaveAccount.
contract MainnetAaveV3Test is TapeOutOfflineHarness {
    address private constant OPERATOR = address(0xB0B);
    address private constant ATTACKER = address(0xBAD);
    uint256 private constant AAVE_CIRCUIT_ID = 6;

    uint256 private refAaveCircuitId;
    bytes private aaveNetlist;

    PilotToken private usdc;
    MockAavePool private mockPool;
    MockAavePoolImpl private mockPoolImpl;
    MockAaveAToken private aToken;
    MockAaveDataProvider private dataProvider;
    MockAaveProvider private provider;

    NativeAavePolicy private aavePolicy;
    MainnetAaveV3Adapter private aaveAdapter;
    MainnetAaveAccount private account;

    function setUp() public {
        vm.warp(1_796_129_088);
        vm.deal(address(this), 10 ether);
        _initTapeOutHarness();

        aaveNetlist = vm.parseJsonBytes(vm.readFile("policy/aave.json"), ".netlist");
        refAaveCircuitId = refCpu.addReferenceCircuit(aaveNetlist);
        _wireAaveCircuitMocks();
        _bindCommonAaveVectors();

        aavePolicy = new NativeAavePolicy(AAVE_CIRCUIT_ID);

        usdc = new PilotToken("USD Coin", "USDC", 6);
        mockPool = new MockAavePool();
        mockPoolImpl = new MockAavePoolImpl();
        aToken = new MockAaveAToken(address(usdc), address(mockPool));
        mockPool.init(address(usdc), aToken);
        dataProvider = new MockAaveDataProvider(address(aToken));
        provider = new MockAaveProvider(address(mockPool), address(dataProvider));

        aaveAdapter = new MainnetAaveV3Adapter(
            IAavePoolAddressesProvider(address(provider)),
            IAaveProtocolDataProvider(address(dataProvider)),
            IERC20Metadata(address(usdc)),
            address(mockPoolImpl)
        );
        account = new MainnetAaveAccount(address(this), aaveAdapter, IMainnetAavePolicy(address(aavePolicy)));

        usdc.mint(address(aToken), 3_000_000e6);
        mockPool.setVirtualUnderlying(3_000_000e6);
        usdc.mint(address(account), 10e6);
        account.setSupplyLimit(5e6);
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
        for (uint8 op = 0; op < 16; ++op) {
            _bindAaveEvalVector(op, 0x0f, 0);
        }
        for (uint8 op = 9; op <= 10; ++op) {
            for (uint16 bps = 0; bps <= 105; ++bps) {
                _bindAaveEvalVector(op, 0x0f, bps);
            }
            for (uint8 i = 0; i < 4; ++i) {
                _bindAaveEvalVector(op, 0x0f ^ (uint8(1) << i), 0);
            }
        }
    }

    function test01_NativeAavePolicyOpsSafetyBitsAndMalformedReturns() external {
        for (uint8 op = 0; op < 16; ++op) {
            if (op == 9 || op == 10) {
                aavePolicy.enforceAave(op, 0x0f, 0);
                aavePolicy.enforceAave(op, 0x0f, 100);
                vm.expectRevert(NativeAavePolicy.AavePolicyDenied.selector);
                aavePolicy.enforceAave(op, 0x0f, 101);
            } else {
                vm.expectRevert(NativeAavePolicy.AavePolicyDenied.selector);
                aavePolicy.enforceAave(op, 0x0f, 0);
            }
        }
        for (uint8 op = 9; op <= 10; ++op) {
            for (uint8 i = 0; i < 4; ++i) {
                vm.expectRevert(NativeAavePolicy.AavePolicyDenied.selector);
                aavePolicy.enforceAave(op, 0x0f ^ (uint8(1) << i), 0);
            }
        }
        vm.expectRevert(NativeAavePolicy.InvalidContext.selector);
        aavePolicy.encodeAave(16, 15, 0);
        vm.expectRevert(NativeAavePolicy.InvalidContext.selector);
        aavePolicy.encodeAave(9, 16, 0);
        vm.expectRevert(NativeAavePolicy.InvalidContext.selector);
        aavePolicy.encodeAave(9, 15, 1024);

        bytes4 evalSel = bytes4(keccak256("eval(uint256,bytes)"));
        vm.clearMockedCalls();
        _wireStandardTapeOutMocks();
        _wireAaveCircuitMocks();

        vm.mockCallRevert(CPU, abi.encodePacked(evalSel), bytes(""));
        vm.expectRevert(NativeAavePolicy.AaveEvaluationFailed.selector);
        aavePolicy.enforceAave(9, 0x0f, 0);

        vm.mockCall(CPU, abi.encodePacked(evalSel), hex"01");
        vm.expectRevert(NativeAavePolicy.AaveEvaluationFailed.selector);
        aavePolicy.enforceAave(9, 0x0f, 0);

        vm.mockCall(CPU, abi.encodePacked(evalSel), abi.encode(hex"02"));
        vm.expectRevert(NativeAavePolicy.AaveEvaluationFailed.selector);
        aavePolicy.enforceAave(9, 0x0f, 0);
    }

    function testFuzz_AavePolicyOpAndLossBoundaries(uint8 opRaw, uint16 bpsRaw) external {
        uint8 op = opRaw % 16;
        uint16 bps = uint16(uint256(bpsRaw) % 1024);
        _bindAaveEvalVector(op, 0x0f, bps);
        bool shouldAllow = (op == 9 || op == 10) && bps <= 100;
        if (shouldAllow) {
            aavePolicy.enforceAave(op, 0x0f, bps);
        } else {
            vm.expectRevert(NativeAavePolicy.AavePolicyDenied.selector);
            aavePolicy.enforceAave(op, 0x0f, bps);
        }
    }

    function test02_SameOperatorDualGrantNonInterferenceAndApprovalCleanup() external {
        uint64 exp = uint64(block.timestamp + 1 days);
        // Grant BOTH AAVE_SUPPLY (9, USDC) and AAVE_WITHDRAW (10, aToken) to the same operator
        account.setGrant(OPERATOR, address(aaveAdapter), 9, address(usdc), 1_500_000, 2_000_000, exp);
        account.setGrant(OPERATOR, address(aaveAdapter), 10, address(aToken), 1_000_000, 1_500_000, exp);
        require(account.operatorCount() == 1 && account.operatorAt(0) == OPERATOR);

        // Supply 1.50 USDC with observer verifying exact temporary approval -> 0
        usdc.configureObserver(address(account), address(mockPool), false, 0);
        vm.prank(OPERATOR);
        uint256 minted = account.supplyToAave(1_500_000, 1_500_000, exp);
        require(minted == 1_500_000);
        require(usdc.observedApproval() == 1_500_000, "exact temp approval");
        require(usdc.allowance(address(account), address(mockPool)) == 0, "residual approval");

        // Verify ONLY AAVE_SUPPLY remaining changed; AAVE_WITHDRAW untouched!
        (, uint256 remSupply,) = account.grants(OPERATOR, address(aaveAdapter), 9, address(usdc));
        (, uint256 remWithdraw,) = account.grants(OPERATOR, address(aaveAdapter), 10, address(aToken));
        require(remSupply == 500_000 && remWithdraw == 1_500_000);

        // Withdraw 1.00 USDC -> ONLY AAVE_WITHDRAW remaining changes; AAVE_SUPPLY untouched!
        vm.prank(OPERATOR);
        uint256 out = account.withdrawFromAave(1_000_000, 1_000_000, exp);
        require(out == 1_000_000);
        (, remSupply,) = account.grants(OPERATOR, address(aaveAdapter), 9, address(usdc));
        (, remWithdraw,) = account.grants(OPERATOR, address(aaveAdapter), 10, address(aToken));
        require(remSupply == 500_000 && remWithdraw == 500_000);

        // Revoking AAVE_SUPPLY leaves AAVE_WITHDRAW active
        account.revokeGrant(OPERATOR, address(aaveAdapter), 9, address(usdc));
        require(account.operatorCount() == 1);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetAaveAccount.OperatorNotAuthorized.selector);
        account.supplyToAave(100_000, 100_000, exp);

        vm.prank(OPERATOR);
        require(account.withdrawFromAave(500_000, 500_000, exp) == 500_000);

        // Revoking remaining grant removes operator from enumeration
        account.revokeGrant(OPERATOR, address(aaveAdapter), 10, address(aToken));
        require(account.operatorCount() == 0);
        require(usdc.balanceOf(OPERATOR) == 0 && aToken.balanceOf(OPERATOR) == 0);
    }

    function test03_PolicySlippageCapsAndReserveGuards() external {
        uint64 exp = uint64(block.timestamp + 1 days);
        account.setGrant(OPERATOR, address(aaveAdapter), 9, address(usdc), 6_000_000, 10_000_000, exp);
        account.setGrant(OPERATOR, address(aaveAdapter), 10, address(aToken), 2_000_000, 2_000_000, exp);

        // Exceeds maxSupplyAssets (5 USDC) -> SupplyLimitExceeded
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetAaveAccount.SupplyLimitExceeded.selector);
        account.supplyToAave(5_500_000, 5_500_000, exp);

        // 101 bps loss on supply -> NativeAavePolicy AavePolicyDenied
        vm.prank(OPERATOR);
        vm.expectRevert(NativeAavePolicy.AavePolicyDenied.selector);
        account.supplyToAave(1_000_000, 989_900, exp);

        // 100 bps boundary allowed
        vm.prank(OPERATOR);
        require(account.supplyToAave(1_000_000, 990_000, exp) == 1_000_000);

        // 101 bps loss on withdraw -> NativeAavePolicy AavePolicyDenied
        vm.prank(OPERATOR);
        vm.expectRevert(NativeAavePolicy.AavePolicyDenied.selector);
        account.withdrawFromAave(500_000, 494_950, exp);

        // Reserve frozen blocks supply, but still allows withdraw!
        dataProvider.setState(true, true, false, 25_000_000);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetAaveAccount.ReserveUnavailable.selector);
        account.supplyToAave(100_000, 100_000, exp);

        vm.prank(OPERATOR);
        require(account.withdrawFromAave(500_000, 500_000, exp) == 500_000);

        // Reserve paused blocks withdraw too
        dataProvider.setState(true, false, true, 25_000_000);
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetAaveAccount.ReserveUnavailable.selector);
        account.withdrawFromAave(100_000, 100_000, exp);
    }

    function test04_EmergencyRevokeOwnerOnlyWithdrawAndCpuOutageRecovery() external {
        uint64 exp = uint64(block.timestamp + 1 days);
        account.setGrant(OPERATOR, address(aaveAdapter), 9, address(usdc), 2_000_000, 2_000_000, exp);
        account.setGrant(OPERATOR, address(aaveAdapter), 10, address(aToken), 2_000_000, 2_000_000, exp);

        vm.prank(OPERATOR);
        account.supplyToAave(2_000_000, 2_000_000, exp);

        // Non-owner cannot withdraw or exitATokens
        vm.prank(OPERATOR);
        vm.expectRevert(MainnetAaveAccount.OwnerOnly.selector);
        account.withdraw(address(usdc), 1);

        vm.prank(ATTACKER);
        vm.expectRevert(MainnetAaveAccount.OwnerOnly.selector);
        account.exitATokens(1);

        // Emergency revokeAllOperators blocks both ops immediately
        account.revokeAllOperators();
        require(account.operatorEpoch() == 1 && account.operatorCount() == 0);

        vm.prank(OPERATOR);
        vm.expectRevert(MainnetAaveAccount.OperatorNotAuthorized.selector);
        account.withdrawFromAave(1_000_000, 1_000_000, exp);

        // Complete TapeOut CPU #410 outage + adapter tamper -> supply/withdraw fail closed,
        // while owner exitATokens() + withdraw() recover 100% of assets!
        vm.etch(CPU, hex"00");
        vm.expectRevert(NativeAavePolicy.IdentityMismatch.selector);
        account.supplyToAave(1_000_000, 1_000_000, exp);

        bytes memory origAdapter = address(aaveAdapter).code;
        vm.etch(address(aaveAdapter), hex"00");

        account.exitATokens(2_000_000);
        account.withdraw(address(usdc), 8_000_000);
        require(aToken.balanceOf(address(this)) == 2_000_000);
        require(usdc.balanceOf(address(this)) == 8_000_000);
        require(aToken.balanceOf(address(account)) == 0 && usdc.balanceOf(address(account)) == 0);

        vm.etch(address(aaveAdapter), origAdapter);
        vm.etch(CPU, TapeOutMainnetFixture.cpuCode());
    }

    function test05_ChainIdUnsupportedGrantsAndIdentityPins() external {
        // Testnet 1952 rejected
        vm.chainId(1952);
        vm.expectRevert(abi.encodeWithSelector(NativeAavePolicy.UnsupportedChain.selector, uint256(1952)));
        new NativeAavePolicy(AAVE_CIRCUIT_ID);

        vm.expectRevert(abi.encodeWithSelector(MainnetAaveV3Adapter.UnsupportedChain.selector, uint256(1952)));
        new MainnetAaveV3Adapter(
            IAavePoolAddressesProvider(address(provider)),
            IAaveProtocolDataProvider(address(dataProvider)),
            IERC20Metadata(address(usdc)),
            address(mockPoolImpl)
        );

        vm.expectRevert(abi.encodeWithSelector(MainnetAaveAccount.UnsupportedChain.selector, uint256(1952)));
        new MainnetAaveAccount(address(this), aaveAdapter, IMainnetAavePolicy(address(aavePolicy)));

        // Mainnet 196 accepted
        vm.chainId(196);
        NativeAavePolicy p196 = new NativeAavePolicy(AAVE_CIRCUIT_ID);
        MainnetAaveV3Adapter a196 = new MainnetAaveV3Adapter(
            IAavePoolAddressesProvider(address(provider)),
            IAaveProtocolDataProvider(address(dataProvider)),
            IERC20Metadata(address(usdc)),
            address(mockPoolImpl)
        );
        MainnetAaveAccount acc196 = new MainnetAaveAccount(address(this), a196, IMainnetAavePolicy(address(p196)));
        require(acc196.owner() == address(this));
        vm.chainId(31337);

        // Wrong op / wrong asset in setGrant rejected
        uint64 exp = uint64(block.timestamp + 1 days);
        vm.expectRevert(MainnetAaveAccount.InvalidGrant.selector);
        account.setGrant(OPERATOR, address(aaveAdapter), 11, address(usdc), 1, 1, exp); // borrow op rejected
        vm.expectRevert(MainnetAaveAccount.InvalidGrant.selector);
        account.setGrant(OPERATOR, address(aaveAdapter), 9, address(aToken), 1, 1, exp); // wrong asset for supply
        vm.expectRevert(MainnetAaveAccount.InvalidGrant.selector);
        account.setGrant(OPERATOR, address(aaveAdapter), 10, address(usdc), 1, 1, exp); // wrong asset for withdraw

        // No receive() / fallback()
        (bool ethOk,) = address(account).call{value: 1 wei}("");
        require(!ethOk, "ETH must revert");

        // Pool implementation codehash tamper triggers InvalidAaveIdentity
        vm.etch(address(mockPoolImpl), hex"00");
        vm.expectRevert(MainnetAaveV3Adapter.InvalidAaveIdentity.selector);
        account.aavePosition();
    }
}
