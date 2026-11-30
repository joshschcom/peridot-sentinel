// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IMainnetSwapAdapter, IMainnetExecutionPolicy} from "./MainnetSentinelAccount.sol";
import {IMainnetSparkVault, MainnetSparkVaultAdapter} from "./MainnetSparkVaultAdapter.sol";

interface IMainnetVaultPolicy {
    function checkRuntime() external view;
    function enforceVault(uint8 op, uint8 checks, uint16 slippageBps) external view;
}

/// @notice Additive mainnet founder-owned Sentinel account combining bounded Uniswap V3 swaps
/// (gated by NativeExecutionPolicy / circuit #4) with independently-granted Spark ERC-4626 spUSDC
/// vault operations (gated by dedicated NativeVaultPolicy / VAULT_POLICY_V1 circuit #5).
/// @dev Leaves MainnetSentinelAccount untouched for the live standalone swap pilot.
/// Swap grants (op=5) NEVER authorize vault operations (ops=6,7,8), and vice versa.
/// Owner exitVaultShares() and withdraw() remain 100% independent of TapeOut CPU so owner
/// recovery succeeds even during a CPU, policy, or adapter outage.
contract MainnetVaultAccount {
    uint8 public constant SWAP = 5;
    uint8 public constant VAULT_DEPOSIT = 6;
    uint8 public constant VAULT_REDEEM = 7;
    uint8 public constant VAULT_WITHDRAW = 8;
    uint16 public constant HARD_MAX_SLIPPAGE_BPS = 500;

    address public immutable owner;
    IMainnetSwapAdapter public immutable swapAdapter;
    IMainnetExecutionPolicy public immutable executionPolicy;
    IMainnetVaultPolicy public immutable vaultPolicy;
    MainnetSparkVaultAdapter public immutable vaultAdapter;
    bytes32 public immutable swapAdapterHash;
    bytes32 public immutable executionPolicyHash;
    bytes32 public immutable vaultPolicyHash;
    bytes32 public immutable vaultAdapterHash;
    address public immutable token0;
    address public immutable token1;
    uint256 public immutable swapMaxAge;
    IMainnetSparkVault public immutable vault;
    IERC20 public immutable vaultAsset;

    uint256 public maxVaultPositionAssets;
    uint256 public minVaultSharesPerAssetWad;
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
    event VaultLimitsSet(uint256 maxPositionAssets, uint256 minSharesPerAssetWad);
    event VaultSettled(
        address indexed operator, address indexed vault, uint8 indexed operation, uint256 assets, uint256 shares
    );
    event VaultSharesExited(address indexed owner, uint256 shares);
    event Withdrawn(address indexed asset, address indexed owner, uint256 amount);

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

    constructor(
        address owner_,
        IMainnetSwapAdapter swap_,
        IMainnetExecutionPolicy execution_,
        IMainnetVaultPolicy vaultPolicy_,
        MainnetSparkVaultAdapter vaultAdapter_
    ) {
        if (block.chainid != 196 && block.chainid != 31337) {
            revert UnsupportedChain(block.chainid);
        }
        if (
            owner_ == address(0) || owner_ == address(this) || address(swap_).code.length == 0
                || address(execution_).code.length == 0 || address(vaultPolicy_).code.length == 0
                || address(vaultAdapter_).code.length == 0 || address(vaultPolicy_) == address(execution_)
        ) {
            revert InvalidConfiguration();
        }
        execution_.checkRuntime();
        vaultPolicy_.checkRuntime();
        vaultAdapter_.checkIdentity();

        owner = owner_;
        swapAdapter = swap_;
        executionPolicy = execution_;
        vaultPolicy = vaultPolicy_;
        vaultAdapter = vaultAdapter_;
        swapAdapterHash = address(swap_).codehash;
        executionPolicyHash = address(execution_).codehash;
        vaultPolicyHash = address(vaultPolicy_).codehash;
        vaultAdapterHash = address(vaultAdapter_).codehash;

        token0 = swap_.token0();
        token1 = swap_.token1();
        swapMaxAge = swap_.maxAge();
        vault = vaultAdapter_.vault();
        vaultAsset = vaultAdapter_.asset();

        if (
            token0 == address(0) || token1 == address(0) || token0 == token1 || token0.code.length == 0
                || token1.code.length == 0 || swapMaxAge == 0 || swapMaxAge > 1 days
        ) {
            revert InvalidConfiguration();
        }
        address underlying = address(vaultAsset);
        if (underlying != token0 && underlying != token1) revert InvalidAsset();
        if (address(vault) == token0 || address(vault) == token1) revert InvalidAsset();
    }

    /// @notice Zero cap disables vault deposits. Both USDC and spUSDC use six decimals.
    function setVaultDepositLimits(uint256 maxPositionAssets, uint256 minSharesPerAssetWad)
        external
        onlyOwner
        locked
    {
        if (maxPositionAssets != 0 && minSharesPerAssetWad == 0) revert VaultBounds();
        maxVaultPositionAssets = maxPositionAssets;
        minVaultSharesPerAssetWad = minSharesPerAssetWad;
        emit VaultLimitsSet(maxPositionAssets, minSharesPerAssetWad);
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
            operator == address(0) || operator == owner || operator == address(this) || maxPerCall == 0
                || maxPerCall > cumulativeLimit || expiry <= block.timestamp
                || !_supportedGrant(adapter, op, inputAsset)
        ) {
            revert InvalidGrant();
        }
        OperatorSet storage set = operatorSets[operatorEpoch];
        OperatorGrants storage permissions = set.byOperator[operator];
        if (permissions.routes[adapter][op][inputAsset].expiry == 0) {
            if (permissions.routeCount == 0) {
                permissions.index = set.operators.length;
                set.operators.push(operator);
            }
            ++permissions.routeCount;
        }
        permissions.routes[adapter][op][inputAsset] = Grant(maxPerCall, cumulativeLimit, expiry);
        emit GrantSet(operator, adapter, op, inputAsset, maxPerCall, cumulativeLimit, expiry);
    }

    function revokeGrant(address operator, address adapter, uint8 op, address inputAsset) external onlyOwner locked {
        OperatorSet storage set = operatorSets[operatorEpoch];
        OperatorGrants storage permissions = set.byOperator[operator];
        if (permissions.routes[adapter][op][inputAsset].expiry != 0) {
            delete permissions.routes[adapter][op][inputAsset];
            if (--permissions.routeCount == 0) {
                address last = set.operators[set.operators.length - 1];
                set.operators[permissions.index] = last;
                set.byOperator[last].index = permissions.index;
                set.operators.pop();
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

    function operatorAt(uint256 index) external view returns (address) {
        return operatorSets[operatorEpoch].operators[index];
    }

    function grants(address operator, address adapter, uint8 op, address inputAsset)
        external
        view
        returns (uint256 maxPerCall, uint256 remaining, uint64 expiry)
    {
        Grant storage grant = operatorSets[operatorEpoch].byOperator[operator].routes[adapter][op][inputAsset];
        return (grant.maxPerCall, grant.remaining, grant.expiry);
    }

    function vaultPosition()
        external
        view
        returns (uint256 shares, uint256 claimAssets, uint256 liquidShares, uint256 liquidAssets)
    {
        _checkPin(address(vaultAdapter), vaultAdapterHash);
        return vaultAdapter.position(address(this));
    }

    function swapExactIn(address tokenIn, uint256 amountIn, uint256 minOut, uint64 deadline)
        external
        locked
        returns (uint256 amountOut)
    {
        _checkPin(address(swapAdapter), swapAdapterHash);
        _checkPin(address(executionPolicy), executionPolicyHash);
        if (tokenIn != token0 && tokenIn != token1) revert InvalidAsset();
        if (block.timestamp > deadline) revert DeadlineExpired();
        _charge(address(swapAdapter), SWAP, tokenIn, amountIn);
        address tokenOut = tokenIn == token0 ? token1 : token0;
        uint256 beforeIn = IERC20(tokenIn).balanceOf(address(this));
        if (amountIn > beforeIn) revert InsufficientInput();
        (uint256 expected, uint256 floor, uint256 timestamp) = swapAdapter.executionQuote(tokenIn, amountIn);
        if (expected == 0 || timestamp == 0 || timestamp > block.timestamp || block.timestamp - timestamp > swapMaxAge) {
            revert PriceUnavailable();
        }
        uint256 loss = minOut < expected ? Math.mulDiv(expected - minOut, 10_000, expected, Math.Rounding.Ceil) : 0;
        if (minOut == 0 || minOut < floor || loss > HARD_MAX_SLIPPAGE_BPS) revert SlippageExceeded();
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

    function depositToVault(uint256 assets, uint256 minShares, uint64 deadline)
        external
        locked
        returns (uint256 shares)
    {
        _beforeVault(deadline);
        _checkPin(address(vaultPolicy), vaultPolicyHash);
        _charge(address(vaultAdapter), VAULT_DEPOSIT, address(vaultAsset), assets);
        uint256 expected = vaultAdapter.quoteDeposit(address(this), assets);
        uint256 beforeShares = vault.balanceOf(address(this));
        uint256 beforeAssets = vaultAsset.balanceOf(address(this));
        if (beforeAssets < assets) revert InsufficientInput();
        if (vault.convertToAssets(beforeShares) + assets > maxVaultPositionAssets) revert VaultDepositLimit();
        uint256 floor = Math.mulDiv(assets, minVaultSharesPerAssetWad, 1e18, Math.Rounding.Ceil);
        if (minShares == 0 || minShares > expected || expected < floor) revert VaultBounds();
        uint256 slip = minShares < expected ? Math.mulDiv(expected - minShares, 10_000, expected, Math.Rounding.Ceil) : 0;
        if (slip > HARD_MAX_SLIPPAGE_BPS) revert SlippageExceeded();
        // Enforce dedicated TapeOut CPU #410 VAULT_POLICY_V1 (op=6, checks=0x0f, slippage <= 100 bps).
        vaultPolicy.enforceVault(VAULT_DEPOSIT, 0x0f, uint16(slip));
        _approve(address(vaultAsset), address(vault), assets);
        shares = vault.deposit(assets, address(this));
        _approve(address(vaultAsset), address(vault), 0);
        uint256 afterShares = vault.balanceOf(address(this));
        if (
            shares < minShares || shares < expected || afterShares != beforeShares + shares
                || vaultAsset.balanceOf(address(this)) != beforeAssets - assets
        ) {
            revert UnexpectedSettlement();
        }
        if (vault.convertToAssets(afterShares) > maxVaultPositionAssets) revert VaultDepositLimit();
        emit VaultSettled(msg.sender, address(vault), VAULT_DEPOSIT, assets, shares);
    }

    function redeemFromVault(uint256 shares, uint256 minAssets, uint64 deadline)
        external
        locked
        returns (uint256 assets)
    {
        _beforeVault(deadline);
        _checkPin(address(vaultPolicy), vaultPolicyHash);
        _charge(address(vaultAdapter), VAULT_REDEEM, address(vault), shares);
        uint256 expected = vaultAdapter.quoteRedeem(address(this), shares);
        if (minAssets == 0 || minAssets > expected) revert VaultBounds();
        uint256 slip = minAssets < expected ? Math.mulDiv(expected - minAssets, 10_000, expected, Math.Rounding.Ceil) : 0;
        if (slip > HARD_MAX_SLIPPAGE_BPS) revert SlippageExceeded();
        // Enforce dedicated TapeOut CPU #410 VAULT_POLICY_V1 (op=7, checks=0x0f, slippage <= 100 bps).
        vaultPolicy.enforceVault(VAULT_REDEEM, 0x0f, uint16(slip));
        (uint256 beforeAssets, uint256 beforeShares) =
            (vaultAsset.balanceOf(address(this)), vault.balanceOf(address(this)));
        assets = vault.redeem(shares, address(this), address(this));
        if (assets < expected || assets < minAssets) revert UnexpectedSettlement();
        _checkExit(beforeAssets, beforeShares, assets, shares, VAULT_REDEEM);
    }

    function withdrawFromVault(uint256 assets, uint256 maxShares, uint64 deadline)
        external
        locked
        returns (uint256 shares)
    {
        _beforeVault(deadline);
        _checkPin(address(vaultPolicy), vaultPolicyHash);
        uint256 expected = vaultAdapter.quoteWithdraw(address(this), assets);
        if (expected > maxShares) revert VaultBounds();
        uint256 slip;
        if (maxShares > expected) {
            uint256 excess = maxShares - expected;
            if (excess > expected) revert SlippageExceeded();
            slip = Math.mulDiv(excess, 10_000, expected, Math.Rounding.Ceil);
        }
        if (slip > HARD_MAX_SLIPPAGE_BPS) revert SlippageExceeded();
        _charge(address(vaultAdapter), VAULT_WITHDRAW, address(vault), expected);
        // Enforce dedicated TapeOut CPU #410 VAULT_POLICY_V1 (op=8, checks=0x0f, slippage <= 100 bps).
        vaultPolicy.enforceVault(VAULT_WITHDRAW, 0x0f, uint16(slip));
        (uint256 beforeAssets, uint256 beforeShares) =
            (vaultAsset.balanceOf(address(this)), vault.balanceOf(address(this)));
        shares = vault.withdraw(assets, address(this), address(this));
        if (shares != expected) revert UnexpectedSettlement();
        _checkExit(beforeAssets, beforeShares, assets, shares, VAULT_WITHDRAW);
    }

    /// @notice Owner can take vault shares in kind even during a TapeOut CPU outage, liquidity cap, or vault upgrade.
    function exitVaultShares(uint256 shares) external onlyOwner locked {
        if (shares == 0) revert InvalidAmount();
        uint256 beforeAccount = vault.balanceOf(address(this));
        if (shares > beforeAccount) revert InsufficientInput();
        uint256 beforeOwner = vault.balanceOf(owner);
        if (
            !vault.transfer(owner, shares) || vault.balanceOf(address(this)) != beforeAccount - shares
                || vault.balanceOf(owner) != beforeOwner + shares
        ) {
            revert UnexpectedSettlement();
        }
        emit VaultSharesExited(owner, shares);
    }

    /// @notice Owner can recover idle token0 or token1 even during any CPU, policy, adapter, or vault outage.
    function withdraw(address asset, uint256 amount) external onlyOwner locked {
        if (asset != token0 && asset != token1) revert InvalidAsset();
        if (amount == 0) revert InvalidAmount();
        uint256 beforeBal = IERC20(asset).balanceOf(address(this));
        if (amount > beforeBal) revert InsufficientInput();
        if (!IERC20(asset).transfer(owner, amount) || IERC20(asset).balanceOf(address(this)) != beforeBal - amount) {
            revert TokenOperationFailed();
        }
        emit Withdrawn(asset, owner, amount);
    }

    function _beforeVault(uint64 deadline) private view {
        if (block.timestamp > deadline) revert DeadlineExpired();
        _checkPin(address(vaultAdapter), vaultAdapterHash);
    }

    function _checkExit(uint256 beforeAssets, uint256 beforeShares, uint256 assets, uint256 shares, uint8 operation)
        private
    {
        if (
            vault.balanceOf(address(this)) != beforeShares - shares
                || vaultAsset.balanceOf(address(this)) != beforeAssets + assets
        ) {
            revert UnexpectedSettlement();
        }
        emit VaultSettled(msg.sender, address(vault), operation, assets, shares);
    }

    function _supportedGrant(address adapter, uint8 op, address asset) private view returns (bool) {
        if (adapter == address(swapAdapter)) {
            return op == SWAP && (asset == token0 || asset == token1);
        }
        if (adapter == address(vaultAdapter)) {
            if (op == VAULT_DEPOSIT) return asset == address(vaultAsset);
            return (op == VAULT_REDEEM || op == VAULT_WITHDRAW) && asset == address(vault);
        }
        return false;
    }

    function _charge(address adapter, uint8 op, address asset, uint256 amount) private {
        if (amount == 0) revert InvalidAmount();
        if (msg.sender == owner) return;
        Grant storage grant = operatorSets[operatorEpoch].byOperator[msg.sender].routes[adapter][op][asset];
        if (grant.expiry == 0) revert OperatorNotAuthorized();
        if (block.timestamp >= grant.expiry) revert OperatorExpired();
        if (amount > grant.maxPerCall || amount > grant.remaining) revert BudgetExceeded();
        grant.remaining -= amount;
    }

    function _checkPin(address target, bytes32 expected) private view {
        if (target.codehash != expected) revert AdapterChanged();
    }

    function _approve(address asset, address spender, uint256 amount) private {
        if (!IERC20(asset).approve(spender, amount) || IERC20(asset).allowance(address(this), spender) != amount) {
            revert TokenOperationFailed();
        }
    }
}
