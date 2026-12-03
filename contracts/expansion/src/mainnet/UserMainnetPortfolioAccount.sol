// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IMainnetExecutionPolicy, IMainnetSwapAdapter} from "./MainnetSentinelAccount.sol";
import {IMainnetSparkVault, MainnetSparkVaultAdapter} from "./MainnetSparkVaultAdapter.sol";
import {IMainnetVaultPolicy} from "./MainnetVaultAccount.sol";
import {IAaveAToken, IAavePool, MainnetAaveV3Adapter} from "./MainnetAaveV3Adapter.sol";
import {IMainnetAavePolicy} from "./MainnetAaveAccount.sol";

/// @notice Per-user independently owned X Layer Mainnet (196) Sentinel portfolio account.
/// @dev Unifies bounded Uniswap V3 swaps (TapeOut #4), Spark ERC-4626 spUSDC deposits/redemptions
/// (TapeOut #5), and Aave V3 USDC supply/withdraw (TapeOut #6, zero borrowing) under ONE user-owned
/// isolated custody boundary.
/// - Owner-signed manual operations (`owner*`) require NO operator grant and STILL enforce native
///   TapeOut CPU #410 policies (#4, #5, #6), adapter codehash pins, and zero residual allowances.
/// - Delegated operator operations require independent per-operation grants (`setGrant`) with
///   per-call caps, cumulative budgets, expiry, `revokeGrant`, and `revokeAllOperators` epoch bumps.
/// - Owner recovery (`withdraw`, `exitSparkShares`, `exitAaveATokens`) is 100% independent of
///   TapeOut CPU, policy contracts, and adapters so users can ALWAYS exit during an outage.
contract UserMainnetPortfolioAccount {
    uint8 public constant SWAP = 5;
    uint8 public constant VAULT_DEPOSIT = 6;
    uint8 public constant VAULT_REDEEM = 7;
    uint8 public constant AAVE_SUPPLY = 9;
    uint8 public constant AAVE_WITHDRAW = 10;
    uint16 public constant HARD_MAX_SLIPPAGE_BPS = 500;

    struct Config {
        IMainnetSwapAdapter swapAdapter;
        IMainnetExecutionPolicy executionPolicy;
        MainnetSparkVaultAdapter sparkAdapter;
        IMainnetVaultPolicy sparkPolicy;
        MainnetAaveV3Adapter aaveAdapter;
        IMainnetAavePolicy aavePolicy;
    }

    address public owner;
    address public factory;

    IMainnetSwapAdapter public immutable swapAdapter;
    IMainnetExecutionPolicy public immutable executionPolicy;
    MainnetSparkVaultAdapter public immutable sparkAdapter;
    IMainnetVaultPolicy public immutable sparkPolicy;
    MainnetAaveV3Adapter public immutable aaveAdapter;
    IMainnetAavePolicy public immutable aavePolicy;

    bytes32 public immutable swapAdapterHash;
    bytes32 public immutable executionPolicyHash;
    bytes32 public immutable sparkAdapterHash;
    bytes32 public immutable sparkPolicyHash;
    bytes32 public immutable aaveAdapterHash;
    bytes32 public immutable aavePolicyHash;

    address public immutable token0;
    address public immutable token1;
    uint256 public immutable swapMaxAge;
    IMainnetSparkVault public immutable sparkVault;
    IERC20 public immutable usdc;
    IAavePool public immutable aavePool;
    IAaveAToken public immutable aaveAToken;

    uint256 public maxSparkPositionAssets;
    uint256 public maxAaveSupplyAssets;
    bool private executing;

    struct Grant {
        uint256 maxPerCall;
        uint256 remaining;
        uint64 expiry;
    }

    struct OperatorGrants {
        uint256 routeCount;
        uint256 index;
        mapping(address adapter => mapping(uint8 op => mapping(address inputAsset => Grant))) routes;
    }

    struct OperatorSet {
        address[] operators;
        mapping(address operator => OperatorGrants) byOperator;
    }

    uint256 public operatorEpoch;
    mapping(uint256 epoch => OperatorSet) private operatorSets;

    error UnsupportedChain(uint256 chainId);
    error InvalidConfiguration();
    error AlreadyInitialized();
    error OwnerOnly();
    error AdapterChanged();
    error InvalidAsset();
    error InvalidAmount();
    error InvalidGrant();
    error OperatorNotAuthorized();
    error OperatorExpired();
    error BudgetExceeded();
    error ReentrantOperation();
    error TokenOperationFailed();
    error DeadlineExpired();
    error PriceUnavailable();
    error SlippageExceeded();
    error InsufficientInput();
    error UnexpectedSettlement();
    error VaultDepositLimit();
    error VaultBounds();
    error ReserveUnavailable();
    error SupplyLimitExceeded();
    error AaveBounds();

    event PositionLimitsSet(uint256 maxSparkPositionAssets, uint256 maxAaveSupplyAssets);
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
        address indexed caller,
        address indexed tokenIn,
        address indexed tokenOut,
        uint256 amountIn,
        uint256 amountOut,
        uint16 slippageBps
    );
    event SparkSettled(
        address indexed caller, address indexed vault, uint8 indexed operation, uint256 assets, uint256 shares
    );
    event AaveSettled(
        address indexed caller, address indexed pool, uint8 indexed operation, uint256 assets, uint256 aTokenDelta
    );
    event SparkSharesExited(address indexed owner, uint256 shares);
    event AaveATokensExited(address indexed owner, uint256 amount);
    event Withdrawn(address indexed token, address indexed owner, uint256 amount);

    modifier onlyOwner() {
        if (msg.sender != owner) revert OwnerOnly();
        _;
    }

    modifier locked() {
        if (executing) revert ReentrantOperation();
        executing = true;
        _;
        executing = false;
    }

    constructor(Config memory cfg) {
        if (block.chainid != 196 && block.chainid != 31337) {
            revert UnsupportedChain(block.chainid);
        }
        if (
            address(cfg.swapAdapter).code.length == 0 || address(cfg.executionPolicy).code.length == 0
                || address(cfg.sparkAdapter).code.length == 0 || address(cfg.sparkPolicy).code.length == 0
                || address(cfg.aaveAdapter).code.length == 0 || address(cfg.aavePolicy).code.length == 0
        ) {
            revert InvalidConfiguration();
        }
        cfg.executionPolicy.checkRuntime();
        cfg.sparkPolicy.checkRuntime();
        cfg.aavePolicy.checkRuntime();
        cfg.sparkAdapter.checkIdentity();
        cfg.aaveAdapter.checkIdentity();

        address t0 = cfg.swapAdapter.token0();
        address t1 = cfg.swapAdapter.token1();
        uint256 age = cfg.swapAdapter.maxAge();
        address sparkAsset = address(cfg.sparkAdapter.asset());
        address aaveAsset = address(cfg.aaveAdapter.asset());
        if (
            t0 == address(0) || t1 == address(0) || t0 == t1 || age == 0 || sparkAsset != aaveAsset
                || (sparkAsset != t0 && sparkAsset != t1)
        ) {
            revert InvalidConfiguration();
        }

        // Lock implementation contract permanently so it can never be initialized or used directly.
        owner = address(0x000000000000000000000000000000000000dEaD);
        factory = msg.sender;
        swapAdapter = cfg.swapAdapter;
        executionPolicy = cfg.executionPolicy;
        sparkAdapter = cfg.sparkAdapter;
        sparkPolicy = cfg.sparkPolicy;
        aaveAdapter = cfg.aaveAdapter;
        aavePolicy = cfg.aavePolicy;

        swapAdapterHash = address(cfg.swapAdapter).codehash;
        executionPolicyHash = address(cfg.executionPolicy).codehash;
        sparkAdapterHash = address(cfg.sparkAdapter).codehash;
        sparkPolicyHash = address(cfg.sparkPolicy).codehash;
        aaveAdapterHash = address(cfg.aaveAdapter).codehash;
        aavePolicyHash = address(cfg.aavePolicy).codehash;

        token0 = t0;
        token1 = t1;
        swapMaxAge = age;
        sparkVault = cfg.sparkAdapter.vault();
        usdc = IERC20(sparkAsset);
        aavePool = cfg.aaveAdapter.pool();
        aaveAToken = cfg.aaveAdapter.aToken();
    }

    /// @notice One-time initializer called atomically by MainnetAccountFactory on each EIP-1167 clone.
    function initialize(address owner_) external {
        if (owner != address(0)) revert AlreadyInitialized();
        if (owner_ == address(0) || owner_ == address(this)) revert InvalidConfiguration();
        owner = owner_;
        factory = msg.sender;
    }

    // -------------------------------------------------------------------------
    // Owner Configuration & Delegated Grant Management (OFF by default)
    // -------------------------------------------------------------------------

    function setPositionLimits(uint256 maxSparkPositionAssets_, uint256 maxAaveSupplyAssets_)
        external
        onlyOwner
        locked
    {
        maxSparkPositionAssets = maxSparkPositionAssets_;
        maxAaveSupplyAssets = maxAaveSupplyAssets_;
        emit PositionLimitsSet(maxSparkPositionAssets_, maxAaveSupplyAssets_);
    }

    function setGrant(
        address operator,
        address adapter,
        uint8 op,
        address inputAsset,
        uint256 maxPerCall,
        uint256 cumulativeLimit,
        uint64 expiry
    ) external onlyOwner locked {
        if (
            operator == address(0) || operator == owner || operator == address(this)
                || !_supportedGrant(adapter, op, inputAsset) || maxPerCall == 0 || cumulativeLimit < maxPerCall
                || expiry <= block.timestamp
        ) {
            revert InvalidGrant();
        }
        OperatorSet storage set = operatorSets[operatorEpoch];
        OperatorGrants storage opGrants = set.byOperator[operator];
        Grant storage grant = opGrants.routes[adapter][op][inputAsset];
        if (grant.expiry == 0) {
            if (opGrants.routeCount == 0) {
                set.operators.push(operator);
                opGrants.index = set.operators.length;
            }
            opGrants.routeCount += 1;
        }
        grant.maxPerCall = maxPerCall;
        grant.remaining = cumulativeLimit;
        grant.expiry = expiry;
        emit GrantSet(operator, adapter, op, inputAsset, maxPerCall, cumulativeLimit, expiry);
    }

    function revokeGrant(address operator, address adapter, uint8 op, address inputAsset) external onlyOwner locked {
        OperatorSet storage set = operatorSets[operatorEpoch];
        OperatorGrants storage opGrants = set.byOperator[operator];
        Grant storage grant = opGrants.routes[adapter][op][inputAsset];
        if (grant.expiry != 0) {
            delete opGrants.routes[adapter][op][inputAsset];
            opGrants.routeCount -= 1;
            if (opGrants.routeCount == 0 && opGrants.index != 0) {
                uint256 pos = opGrants.index - 1;
                uint256 last = set.operators.length - 1;
                if (pos != last) {
                    address moved = set.operators[last];
                    set.operators[pos] = moved;
                    set.byOperator[moved].index = pos + 1;
                }
                set.operators.pop();
                opGrants.index = 0;
            }
        }
        emit GrantRevoked(operator, adapter, op, inputAsset);
    }

    function revokeAllOperators() external onlyOwner locked {
        emit AllOperatorsRevoked(++operatorEpoch);
    }

    function operatorCount() external view returns (uint256) {
        return operatorSets[operatorEpoch].operators.length;
    }

    function grants(address operator, address adapter, uint8 op, address inputAsset)
        external
        view
        returns (uint256 maxPerCall, uint256 remaining, uint64 expiry)
    {
        Grant storage grant = operatorSets[operatorEpoch].byOperator[operator].routes[adapter][op][inputAsset];
        return (grant.maxPerCall, grant.remaining, grant.expiry);
    }

    // -------------------------------------------------------------------------
    // Owner-Signed Manual Execution (Native TapeOut #4 / #5 / #6 Enforced)
    // -------------------------------------------------------------------------

    function ownerSwapExactIn(address tokenIn, uint256 amountIn, uint256 minOut, uint64 deadline)
        external
        onlyOwner
        locked
        returns (uint256 amountOut)
    {
        return _executeSwap(tokenIn, amountIn, minOut, deadline);
    }

    function ownerDepositToSpark(uint256 assets, uint256 minShares, uint64 deadline)
        external
        onlyOwner
        locked
        returns (uint256 shares)
    {
        return _executeSparkDeposit(assets, minShares, deadline, false);
    }

    function ownerRedeemFromSpark(uint256 shares, uint256 minAssets, uint64 deadline)
        external
        onlyOwner
        locked
        returns (uint256 assets)
    {
        return _executeSparkRedeem(shares, minAssets, deadline);
    }

    function ownerSupplyToAave(uint256 assets, uint256 minATokens, uint64 deadline)
        external
        onlyOwner
        locked
        returns (uint256 aTokensMinted)
    {
        return _executeAaveSupply(assets, minATokens, deadline, false);
    }

    function ownerWithdrawFromAave(uint256 assets, uint256 minAssetsOut, uint64 deadline)
        external
        onlyOwner
        locked
        returns (uint256 assetsOut)
    {
        return _executeAaveWithdraw(assets, minAssetsOut, deadline);
    }

    // -------------------------------------------------------------------------
    // Delegated Operator Execution (Independent Grants + Native TapeOut #4/#5/#6)
    // -------------------------------------------------------------------------

    function swapExactIn(address tokenIn, uint256 amountIn, uint256 minOut, uint64 deadline)
        external
        locked
        returns (uint256 amountOut)
    {
        _charge(address(swapAdapter), SWAP, tokenIn, amountIn);
        return _executeSwap(tokenIn, amountIn, minOut, deadline);
    }

    function depositToSpark(uint256 assets, uint256 minShares, uint64 deadline)
        external
        locked
        returns (uint256 shares)
    {
        _charge(address(sparkAdapter), VAULT_DEPOSIT, address(usdc), assets);
        return _executeSparkDeposit(assets, minShares, deadline, true);
    }

    function redeemFromSpark(uint256 shares, uint256 minAssets, uint64 deadline)
        external
        locked
        returns (uint256 assets)
    {
        _charge(address(sparkAdapter), VAULT_REDEEM, address(sparkVault), shares);
        return _executeSparkRedeem(shares, minAssets, deadline);
    }

    function supplyToAave(uint256 assets, uint256 minATokens, uint64 deadline)
        external
        locked
        returns (uint256 aTokensMinted)
    {
        _charge(address(aaveAdapter), AAVE_SUPPLY, address(usdc), assets);
        return _executeAaveSupply(assets, minATokens, deadline, true);
    }

    function withdrawFromAave(uint256 assets, uint256 minAssetsOut, uint64 deadline)
        external
        locked
        returns (uint256 assetsOut)
    {
        _charge(address(aaveAdapter), AAVE_WITHDRAW, address(aaveAToken), assets);
        return _executeAaveWithdraw(assets, minAssetsOut, deadline);
    }

    // -------------------------------------------------------------------------
    // Outage-Resilient Owner Recovery (ZERO TapeOut / Adapter Dependency)
    // -------------------------------------------------------------------------

    function exitSparkShares(uint256 shares) external onlyOwner locked {
        if (shares == 0) revert InvalidAmount();
        uint256 beforeBal = sparkVault.balanceOf(address(this));
        if (shares > beforeBal) revert InsufficientInput();
        uint256 recipientBefore = sparkVault.balanceOf(owner);
        _transfer(address(sparkVault), owner, shares);
        uint256 afterBal = sparkVault.balanceOf(address(this));
        uint256 recipientAfter = sparkVault.balanceOf(owner);
        if (
            afterBal > beforeBal || beforeBal - afterBal != shares || recipientAfter < recipientBefore
                || recipientAfter - recipientBefore != shares
        ) {
            revert UnexpectedSettlement();
        }
        emit SparkSharesExited(owner, shares);
    }

    function exitAaveATokens(uint256 amount) external onlyOwner locked {
        if (amount == 0) revert InvalidAmount();
        uint256 beforeBal = aaveAToken.balanceOf(address(this));
        if (amount > beforeBal) revert InsufficientInput();
        uint256 recipientBefore = aaveAToken.balanceOf(owner);
        _transfer(address(aaveAToken), owner, amount);
        uint256 afterBal = aaveAToken.balanceOf(address(this));
        uint256 recipientAfter = aaveAToken.balanceOf(owner);
        if (
            afterBal > beforeBal || afterBal > beforeBal - amount + 1 || recipientAfter < recipientBefore
                || recipientAfter < recipientBefore + amount - 1
        ) {
            revert UnexpectedSettlement();
        }
        emit AaveATokensExited(owner, amount);
    }

    function withdraw(address token, uint256 amount) external onlyOwner locked {
        if (token != token0 && token != token1 && token != address(sparkVault) && token != address(aaveAToken)) {
            revert InvalidAsset();
        }
        if (amount == 0) revert InvalidAmount();
        uint256 beforeBal = IERC20(token).balanceOf(address(this));
        if (amount > beforeBal) revert InsufficientInput();
        uint256 recipientBefore = IERC20(token).balanceOf(owner);
        _transfer(token, owner, amount);
        uint256 afterBal = IERC20(token).balanceOf(address(this));
        uint256 recipientAfter = IERC20(token).balanceOf(owner);
        if (token == address(aaveAToken)) {
            if (
                afterBal > beforeBal || afterBal > beforeBal - amount + 1 || recipientAfter < recipientBefore
                    || recipientAfter < recipientBefore + amount - 1
            ) {
                revert UnexpectedSettlement();
            }
        } else if (
            afterBal > beforeBal || beforeBal - afterBal != amount || recipientAfter < recipientBefore
                || recipientAfter - recipientBefore != amount
        ) {
            revert UnexpectedSettlement();
        }
        emit Withdrawn(token, owner, amount);
    }

    // -------------------------------------------------------------------------
    // Internal Policy-Enforced Execution Implementations
    // -------------------------------------------------------------------------

    function _executeSwap(address tokenIn, uint256 amountIn, uint256 minOut, uint64 deadline)
        private
        returns (uint256 amountOut)
    {
        _checkPin(address(swapAdapter), swapAdapterHash);
        _checkPin(address(executionPolicy), executionPolicyHash);
        if (tokenIn != token0 && tokenIn != token1) revert InvalidAsset();
        if (amountIn == 0) revert InvalidAmount();
        if (block.timestamp > deadline) revert DeadlineExpired();

        address tokenOut = tokenIn == token0 ? token1 : token0;
        uint256 beforeIn = IERC20(tokenIn).balanceOf(address(this));
        if (amountIn > beforeIn) revert InsufficientInput();

        (uint256 expected, uint256 floor, uint256 timestamp) = swapAdapter.executionQuote(tokenIn, amountIn);
        if (expected == 0 || timestamp == 0 || timestamp > block.timestamp || block.timestamp - timestamp > swapMaxAge) {
            revert PriceUnavailable();
        }
        uint256 loss = minOut < expected ? Math.mulDiv(expected - minOut, 10_000, expected, Math.Rounding.Ceil) : 0;
        if (minOut == 0 || minOut < floor || loss > HARD_MAX_SLIPPAGE_BPS) revert SlippageExceeded();

        // Native TapeOut CPU #410 Execution Policy V2 (circuit #4, <= 100 bps).
        executionPolicy.enforceSwap(0x0f, uint16(loss));

        uint256 beforeOut = IERC20(tokenOut).balanceOf(address(this));
        _approve(tokenIn, address(swapAdapter), amountIn);
        amountOut = swapAdapter.swapExactIn(tokenIn, amountIn, minOut, deadline);
        _approve(tokenIn, address(swapAdapter), 0);

        uint256 afterOut = IERC20(tokenOut).balanceOf(address(this));
        if (
            IERC20(tokenIn).balanceOf(address(this)) != beforeIn - amountIn || afterOut < beforeOut
                || afterOut - beforeOut != amountOut || amountOut < minOut
        ) {
            revert UnexpectedSettlement();
        }
        emit SwapSettled(msg.sender, tokenIn, tokenOut, amountIn, amountOut, uint16(loss));
    }

    function _executeSparkDeposit(uint256 assets, uint256 minShares, uint64 deadline, bool enforcePositionCap)
        private
        returns (uint256 shares)
    {
        if (block.timestamp > deadline) revert DeadlineExpired();
        if (assets == 0) revert InvalidAmount();
        _checkPin(address(sparkAdapter), sparkAdapterHash);
        _checkPin(address(sparkPolicy), sparkPolicyHash);

        uint256 expected = sparkAdapter.quoteDeposit(address(this), assets);
        uint256 beforeShares = sparkVault.balanceOf(address(this));
        uint256 beforeAssets = usdc.balanceOf(address(this));
        if (beforeAssets < assets) revert InsufficientInput();
        if (enforcePositionCap && sparkVault.convertToAssets(beforeShares) + assets > maxSparkPositionAssets) {
            revert VaultDepositLimit();
        }
        if (minShares == 0 || minShares > expected) revert VaultBounds();
        uint256 slip = minShares < expected ? Math.mulDiv(expected - minShares, 10_000, expected, Math.Rounding.Ceil) : 0;
        if (slip > HARD_MAX_SLIPPAGE_BPS) revert SlippageExceeded();

        // Native TapeOut CPU #410 VAULT_POLICY_V1 (circuit #5, op=6, <= 100 bps).
        sparkPolicy.enforceVault(VAULT_DEPOSIT, 0x0f, uint16(slip));

        _approve(address(usdc), address(sparkVault), assets);
        shares = sparkVault.deposit(assets, address(this));
        _approve(address(usdc), address(sparkVault), 0);

        if (
            shares < minShares || usdc.balanceOf(address(this)) != beforeAssets - assets
                || sparkVault.balanceOf(address(this)) != beforeShares + shares
        ) {
            revert UnexpectedSettlement();
        }
        emit SparkSettled(msg.sender, address(sparkVault), VAULT_DEPOSIT, assets, shares);
    }

    function _executeSparkRedeem(uint256 shares, uint256 minAssets, uint64 deadline)
        private
        returns (uint256 assets)
    {
        if (block.timestamp > deadline) revert DeadlineExpired();
        if (shares == 0) revert InvalidAmount();
        _checkPin(address(sparkAdapter), sparkAdapterHash);
        _checkPin(address(sparkPolicy), sparkPolicyHash);

        uint256 expected = sparkAdapter.quoteRedeem(address(this), shares);
        uint256 beforeShares = sparkVault.balanceOf(address(this));
        uint256 beforeAssets = usdc.balanceOf(address(this));
        if (beforeShares < shares) revert InsufficientInput();
        if (minAssets == 0 || minAssets > expected) revert VaultBounds();
        uint256 slip = minAssets < expected ? Math.mulDiv(expected - minAssets, 10_000, expected, Math.Rounding.Ceil) : 0;
        if (slip > HARD_MAX_SLIPPAGE_BPS) revert SlippageExceeded();

        // Native TapeOut CPU #410 VAULT_POLICY_V1 (circuit #5, op=7, <= 100 bps).
        sparkPolicy.enforceVault(VAULT_REDEEM, 0x0f, uint16(slip));

        assets = sparkVault.redeem(shares, address(this), address(this));
        if (
            assets < minAssets || sparkVault.balanceOf(address(this)) != beforeShares - shares
                || usdc.balanceOf(address(this)) != beforeAssets + assets
        ) {
            revert UnexpectedSettlement();
        }
        emit SparkSettled(msg.sender, address(sparkVault), VAULT_REDEEM, assets, shares);
    }

    function _executeAaveSupply(uint256 assets, uint256 minATokens, uint64 deadline, bool enforcePositionCap)
        private
        returns (uint256 aTokensMinted)
    {
        if (block.timestamp > deadline) revert DeadlineExpired();
        if (assets == 0) revert InvalidAmount();
        _checkPin(address(aaveAdapter), aaveAdapterHash);
        _checkPin(address(aavePolicy), aavePolicyHash);

        (bool active, bool frozen, bool paused, uint256 supplyCap,,,) = aaveAdapter.reserveStatus();
        if (!active || frozen || paused) revert ReserveUnavailable();
        if (supplyCap != type(uint256).max && aaveAToken.totalSupply() + assets > supplyCap) {
            revert SupplyLimitExceeded();
        }

        uint256 beforeAsset = usdc.balanceOf(address(this));
        uint256 beforeAToken = aaveAToken.balanceOf(address(this));
        if (beforeAsset < assets) revert InsufficientInput();
        if (enforcePositionCap && beforeAToken + assets > maxAaveSupplyAssets) revert SupplyLimitExceeded();
        if (minATokens == 0 || minATokens > assets) revert AaveBounds();

        uint256 lossBps =
            minATokens < assets ? Math.mulDiv(assets - minATokens, 10_000, assets, Math.Rounding.Ceil) : 0;
        if (lossBps > HARD_MAX_SLIPPAGE_BPS) revert SlippageExceeded();

        // Native TapeOut CPU #410 AAVE_LENDING_POLICY_V1 (circuit #6, op=9, <= 100 bps).
        aavePolicy.enforceAave(AAVE_SUPPLY, 0x0f, uint16(lossBps));

        _approve(address(usdc), address(aavePool), assets);
        aavePool.supply(address(usdc), assets, address(this), 0);
        _approve(address(usdc), address(aavePool), 0);

        uint256 afterAsset = usdc.balanceOf(address(this));
        uint256 afterAToken = aaveAToken.balanceOf(address(this));
        if (afterAsset != beforeAsset - assets || afterAToken < beforeAToken) revert UnexpectedSettlement();
        aTokensMinted = afterAToken - beforeAToken;
        if (aTokensMinted < minATokens) revert UnexpectedSettlement();
        if (enforcePositionCap && afterAToken > maxAaveSupplyAssets) revert SupplyLimitExceeded();
        emit AaveSettled(msg.sender, address(aavePool), AAVE_SUPPLY, assets, aTokensMinted);
    }

    function _executeAaveWithdraw(uint256 assets, uint256 minAssetsOut, uint64 deadline)
        private
        returns (uint256 assetsOut)
    {
        if (block.timestamp > deadline) revert DeadlineExpired();
        if (assets == 0) revert InvalidAmount();
        _checkPin(address(aaveAdapter), aaveAdapterHash);
        _checkPin(address(aavePolicy), aavePolicyHash);

        (bool active,, bool paused,,,, uint256 availableLiquidity) = aaveAdapter.reserveStatus();
        if (!active || paused || availableLiquidity < assets) revert ReserveUnavailable();

        uint256 beforeAsset = usdc.balanceOf(address(this));
        uint256 beforeAToken = aaveAToken.balanceOf(address(this));
        if (beforeAToken < assets) revert InsufficientInput();
        if (minAssetsOut == 0 || minAssetsOut > assets) revert AaveBounds();

        uint256 lossBps =
            minAssetsOut < assets ? Math.mulDiv(assets - minAssetsOut, 10_000, assets, Math.Rounding.Ceil) : 0;
        if (lossBps > HARD_MAX_SLIPPAGE_BPS) revert SlippageExceeded();

        // Native TapeOut CPU #410 AAVE_LENDING_POLICY_V1 (circuit #6, op=10, <= 100 bps).
        aavePolicy.enforceAave(AAVE_WITHDRAW, 0x0f, uint16(lossBps));

        assetsOut = aavePool.withdraw(address(usdc), assets, address(this));
        uint256 afterAsset = usdc.balanceOf(address(this));
        uint256 afterAToken = aaveAToken.balanceOf(address(this));
        if (
            assetsOut < minAssetsOut || afterAsset != beforeAsset + assetsOut || afterAToken > beforeAToken
                || beforeAToken - afterAToken > assets + 1
        ) {
            revert UnexpectedSettlement();
        }
        emit AaveSettled(msg.sender, address(aavePool), AAVE_WITHDRAW, assetsOut, beforeAToken - afterAToken);
    }

    function _supportedGrant(address adapter, uint8 op, address inputAsset) private view returns (bool) {
        if (adapter == address(swapAdapter) && op == SWAP) {
            return inputAsset == token0 || inputAsset == token1;
        }
        if (adapter == address(sparkAdapter) && op == VAULT_DEPOSIT) return inputAsset == address(usdc);
        if (adapter == address(sparkAdapter) && op == VAULT_REDEEM) return inputAsset == address(sparkVault);
        if (adapter == address(aaveAdapter) && op == AAVE_SUPPLY) return inputAsset == address(usdc);
        if (adapter == address(aaveAdapter) && op == AAVE_WITHDRAW) return inputAsset == address(aaveAToken);
        return false;
    }

    function _charge(address adapter, uint8 op, address inputAsset, uint256 amount) private {
        if (amount == 0) revert InvalidAmount();
        Grant storage grant = operatorSets[operatorEpoch].byOperator[msg.sender].routes[adapter][op][inputAsset];
        if (grant.expiry == 0) revert OperatorNotAuthorized();
        if (block.timestamp >= grant.expiry) revert OperatorExpired();
        if (amount > grant.maxPerCall || amount > grant.remaining) revert BudgetExceeded();
        grant.remaining -= amount;
    }

    function _checkPin(address target, bytes32 expected) private view {
        if (target.codehash != expected) revert AdapterChanged();
    }

    function _approve(address token, address spender, uint256 amount) private {
        if (amount != 0 && IERC20(token).allowance(address(this), spender) != 0) {
            (bool resetOk, bytes memory resetRet) = token.call(abi.encodeCall(IERC20.approve, (spender, 0)));
            if (!resetOk || (resetRet.length != 0 && !abi.decode(resetRet, (bool)))) revert TokenOperationFailed();
            if (IERC20(token).allowance(address(this), spender) != 0) revert TokenOperationFailed();
        }
        (bool ok, bytes memory ret) = token.call(abi.encodeCall(IERC20.approve, (spender, amount)));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
        if (IERC20(token).allowance(address(this), spender) != amount) revert TokenOperationFailed();
    }

    function _transfer(address token, address to, uint256 amount) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeCall(IERC20.transfer, (to, amount)));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TokenOperationFailed();
    }
}
