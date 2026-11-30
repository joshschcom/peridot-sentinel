// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

interface IMainnetSwapAdapter {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function maxAge() external view returns (uint256);
    function executionQuote(address tokenIn, uint256 amountIn)
        external
        view
        returns (uint256 expectedOut, uint256 floorOut, uint256 timestamp);
    function swapExactIn(address tokenIn, uint256 amountIn, uint256 minOut, uint64 deadline)
        external
        returns (uint256 amountOut);
}

interface IMainnetExecutionPolicy {
    function checkRuntime() external view;
    function enforceSwap(uint8 checks, uint16 slippageBps) external view;
}

/// @notice Standalone founder-owned mainnet Sentinel account for bounded Uniswap V3 swaps
/// gated by a hard-pinned TapeOut CPU #410 NativeExecutionPolicy. Zero lending dependencies.
contract MainnetSentinelAccount {
    uint8 public constant SWAP = 5;
    uint16 public constant HARD_MAX_SLIPPAGE_BPS = 500;

    address public immutable owner;
    IMainnetSwapAdapter public immutable swapAdapter;
    IMainnetExecutionPolicy public immutable executionPolicy;
    bytes32 public immutable swapAdapterHash;
    bytes32 public immutable executionPolicyHash;
    address public immutable token0;
    address public immutable token1;
    uint256 public immutable swapMaxAge;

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

    constructor(address owner_, IMainnetSwapAdapter swap_, IMainnetExecutionPolicy execution_) {
        if (block.chainid != 196 && block.chainid != 31337) {
            revert UnsupportedChain(block.chainid);
        }
        if (
            owner_ == address(0) || owner_ == address(this) || address(swap_).code.length == 0
                || address(execution_).code.length == 0
        ) {
            revert InvalidConfiguration();
        }
        execution_.checkRuntime();
        owner = owner_;
        swapAdapter = swap_;
        executionPolicy = execution_;
        swapAdapterHash = address(swap_).codehash;
        executionPolicyHash = address(execution_).codehash;
        token0 = swap_.token0();
        token1 = swap_.token1();
        swapMaxAge = swap_.maxAge();
        if (
            token0 == address(0) || token1 == address(0) || token0 == token1 || token0.code.length == 0
                || token1.code.length == 0 || swapMaxAge == 0 || swapMaxAge > 1 days
        ) {
            revert InvalidConfiguration();
        }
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

    /// @notice Constant-time emergency revocation. All prior operator grants are immediately invalidated.
    function revokeAllOperators() external onlyOwner locked {
        emit AllOperatorsRevoked(++operatorEpoch);
    }

    /// @notice Operators with at least one configured grant in the current epoch.
    function operatorCount() external view returns (uint256) {
        return operatorSets[operatorEpoch].operators.length;
    }

    /// @notice Enumeration order may change after a grant is revoked.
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
        // Precondition bits 0x0f: verified pair & pinned targets, authorized spend, fresh quote, available input.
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

    function _supportedGrant(address adapter, uint8 op, address asset) private view returns (bool) {
        return adapter == address(swapAdapter) && op == SWAP && (asset == token0 || asset == token1);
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
