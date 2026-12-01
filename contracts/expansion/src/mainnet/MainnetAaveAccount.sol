// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IAaveAToken, IAavePool, MainnetAaveV3Adapter} from "./MainnetAaveV3Adapter.sol";

interface IMainnetAavePolicy {
    function checkRuntime() external view;
    function enforceAave(uint8 op, uint8 checks, uint16 lossBps) external view;
}

/// @notice Additive mainnet founder-owned Sentinel account for bounded Aave V3 USDC supply & withdraw
/// gated by a dedicated TapeOut CPU #410 NativeAavePolicy (AAVE_LENDING_POLICY_V1).
/// @dev Strictly supply/withdraw only (zero borrowing). Independent grants for AAVE_SUPPLY (9, USDC)
/// and AAVE_WITHDRAW (10, aToken). Owner exitATokens() and withdraw() remain 100% independent of
/// TapeOut CPU #410, NativeAavePolicy, and MainnetAaveV3Adapter.
contract MainnetAaveAccount {
    uint8 public constant AAVE_SUPPLY = 9;
    uint8 public constant AAVE_WITHDRAW = 10;
    uint16 public constant HARD_MAX_LOSS_BPS = 500;

    address public immutable owner;
    MainnetAaveV3Adapter public immutable aaveAdapter;
    IMainnetAavePolicy public immutable aavePolicy;
    bytes32 public immutable aaveAdapterHash;
    bytes32 public immutable aavePolicyHash;
    IAavePool public immutable pool;
    IERC20 public immutable asset;
    IAaveAToken public immutable aToken;

    uint256 public maxSupplyAssets;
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
    error ReserveUnavailable();
    error SupplyLimitExceeded();
    error AaveBounds();
    error SlippageExceeded();
    error InsufficientInput();
    error UnexpectedSettlement();

    event SupplyLimitSet(uint256 maxSupplyAssets);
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
    event AaveSettled(
        address indexed operator, address indexed pool, uint8 indexed operation, uint256 assets, uint256 aTokenDelta
    );
    event ATokensExited(address indexed owner, uint256 amount);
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

    constructor(address owner_, MainnetAaveV3Adapter adapter_, IMainnetAavePolicy policy_) {
        if (block.chainid != 196 && block.chainid != 31337) {
            revert UnsupportedChain(block.chainid);
        }
        if (
            owner_ == address(0) || owner_ == address(this) || address(adapter_).code.length == 0
                || address(policy_).code.length == 0
        ) {
            revert InvalidConfiguration();
        }
        policy_.checkRuntime();
        adapter_.checkIdentity();

        owner = owner_;
        aaveAdapter = adapter_;
        aavePolicy = policy_;
        aaveAdapterHash = address(adapter_).codehash;
        aavePolicyHash = address(policy_).codehash;
        pool = adapter_.pool();
        asset = adapter_.asset();
        aToken = adapter_.aToken();
    }

    /// @notice Zero cap disables Aave supplies.
    function setSupplyLimit(uint256 maxSupplyAssets_) external onlyOwner locked {
        maxSupplyAssets = maxSupplyAssets_;
        emit SupplyLimitSet(maxSupplyAssets_);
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

    function aavePosition() external view returns (uint256 aTokenBalance, uint256 underlyingAvailable) {
        _checkPin(address(aaveAdapter), aaveAdapterHash);
        return aaveAdapter.position(address(this));
    }

    function supplyToAave(uint256 assets, uint256 minATokens, uint64 deadline)
        external
        locked
        returns (uint256 aTokensMinted)
    {
        if (block.timestamp > deadline) revert DeadlineExpired();
        _checkPin(address(aaveAdapter), aaveAdapterHash);
        _checkPin(address(aavePolicy), aavePolicyHash);
        _charge(address(aaveAdapter), AAVE_SUPPLY, address(asset), assets);

        (bool active, bool frozen, bool paused, uint256 supplyCap,,,) = aaveAdapter.reserveStatus();
        if (!active || frozen || paused) revert ReserveUnavailable();
        if (supplyCap != type(uint256).max && aToken.totalSupply() + assets > supplyCap) revert SupplyLimitExceeded();

        uint256 beforeAsset = asset.balanceOf(address(this));
        uint256 beforeAToken = aToken.balanceOf(address(this));
        if (beforeAsset < assets) revert InsufficientInput();
        if (beforeAToken + assets > maxSupplyAssets) revert SupplyLimitExceeded();
        if (minATokens == 0 || minATokens > assets) revert AaveBounds();

        uint256 lossBps = minATokens < assets ? Math.mulDiv(assets - minATokens, 10_000, assets, Math.Rounding.Ceil) : 0;
        if (lossBps > HARD_MAX_LOSS_BPS) revert SlippageExceeded();

        // Enforce dedicated TapeOut CPU #410 AAVE_LENDING_POLICY_V1 (op=9, checks=0x0f, lossBps <= 100).
        aavePolicy.enforceAave(AAVE_SUPPLY, 0x0f, uint16(lossBps));

        _approve(address(asset), address(pool), assets);
        pool.supply(address(asset), assets, address(this), 0);
        _approve(address(asset), address(pool), 0);

        uint256 afterAsset = asset.balanceOf(address(this));
        uint256 afterAToken = aToken.balanceOf(address(this));
        if (afterAsset != beforeAsset - assets || afterAToken < beforeAToken) revert UnexpectedSettlement();
        aTokensMinted = afterAToken - beforeAToken;
        if (aTokensMinted < minATokens) revert UnexpectedSettlement();
        if (afterAToken > maxSupplyAssets) revert SupplyLimitExceeded();

        emit AaveSettled(msg.sender, address(pool), AAVE_SUPPLY, assets, aTokensMinted);
    }

    function withdrawFromAave(uint256 assets, uint256 minAssetsOut, uint64 deadline)
        external
        locked
        returns (uint256 assetsOut)
    {
        if (block.timestamp > deadline) revert DeadlineExpired();
        _checkPin(address(aaveAdapter), aaveAdapterHash);
        _checkPin(address(aavePolicy), aavePolicyHash);
        _charge(address(aaveAdapter), AAVE_WITHDRAW, address(aToken), assets);

        (bool active,, bool paused,,,, uint256 availableLiquidity) = aaveAdapter.reserveStatus();
        if (!active || paused || availableLiquidity < assets) revert ReserveUnavailable();

        uint256 beforeAsset = asset.balanceOf(address(this));
        uint256 beforeAToken = aToken.balanceOf(address(this));
        if (beforeAToken < assets) revert InsufficientInput();
        if (minAssetsOut == 0 || minAssetsOut > assets) revert AaveBounds();

        uint256 lossBps =
            minAssetsOut < assets ? Math.mulDiv(assets - minAssetsOut, 10_000, assets, Math.Rounding.Ceil) : 0;
        if (lossBps > HARD_MAX_LOSS_BPS) revert SlippageExceeded();

        // Enforce dedicated TapeOut CPU #410 AAVE_LENDING_POLICY_V1 (op=10, checks=0x0f, lossBps <= 100).
        aavePolicy.enforceAave(AAVE_WITHDRAW, 0x0f, uint16(lossBps));

        assetsOut = pool.withdraw(address(asset), assets, address(this));

        uint256 afterAsset = asset.balanceOf(address(this));
        uint256 afterAToken = aToken.balanceOf(address(this));
        if (
            assetsOut < minAssetsOut || afterAsset != beforeAsset + assetsOut || afterAToken > beforeAToken
                || beforeAToken - afterAToken > assets + 1
        ) {
            revert UnexpectedSettlement();
        }
        emit AaveSettled(msg.sender, address(pool), AAVE_WITHDRAW, assetsOut, beforeAToken - afterAToken);
    }

    /// @notice Outage-resilient owner recovery: transfer aTokens in kind even during a TapeOut CPU or adapter outage.
    function exitATokens(uint256 amount) external onlyOwner locked {
        if (amount == 0) revert InvalidAmount();
        uint256 beforeAccount = aToken.balanceOf(address(this));
        if (amount > beforeAccount) revert InsufficientInput();
        uint256 beforeOwner = aToken.balanceOf(owner);
        if (!aToken.transfer(owner, amount) || aToken.balanceOf(address(this)) > beforeAccount) {
            revert UnexpectedSettlement();
        }
        // Account for 1-wei ray rounding on aToken transfer
        if (aToken.balanceOf(owner) < beforeOwner + amount - 1) revert UnexpectedSettlement();
        emit ATokensExited(owner, amount);
    }

    /// @notice Outage-resilient owner recovery: withdraw idle USDC even during a TapeOut CPU or adapter outage.
    function withdraw(address token, uint256 amount) external onlyOwner locked {
        if (token != address(asset)) revert InvalidAsset();
        if (amount == 0) revert InvalidAmount();
        uint256 beforeBal = IERC20(token).balanceOf(address(this));
        if (amount > beforeBal) revert InsufficientInput();
        if (!IERC20(token).transfer(owner, amount) || IERC20(token).balanceOf(address(this)) != beforeBal - amount) {
            revert TokenOperationFailed();
        }
        emit Withdrawn(token, owner, amount);
    }

    function _supportedGrant(address adapter, uint8 op, address inputAsset) private view returns (bool) {
        if (adapter != address(aaveAdapter)) return false;
        if (op == AAVE_SUPPLY) return inputAsset == address(asset);
        if (op == AAVE_WITHDRAW) return inputAsset == address(aToken);
        return false;
    }

    function _charge(address adapter, uint8 op, address inputAsset, uint256 amount) private {
        if (amount == 0) revert InvalidAmount();
        if (msg.sender == owner) return;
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
        if (!IERC20(token).approve(spender, amount) || IERC20(token).allowance(address(this), spender) != amount) {
            revert TokenOperationFailed();
        }
    }
}
