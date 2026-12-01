// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

interface IAavePoolAddressesProvider {
    function getPool() external view returns (address);
    function getPoolDataProvider() external view returns (address);
}

interface IAaveProtocolDataProvider {
    function getReserveTokensAddresses(address asset)
        external
        view
        returns (address aTokenAddress, address stableDebtTokenAddress, address variableDebtTokenAddress);
    function getReserveConfigurationData(address asset)
        external
        view
        returns (
            uint256 decimals,
            uint256 ltv,
            uint256 liquidationThreshold,
            uint256 liquidationBonus,
            uint256 reserveFactor,
            bool usageAsCollateralEnabled,
            bool borrowingEnabled,
            bool stableBorrowRateEnabled,
            bool isActive,
            bool isFrozen
        );
    function getReserveCaps(address asset) external view returns (uint256 borrowCap, uint256 supplyCap);
    function getPaused(address asset) external view returns (bool isPaused);
    function getReserveData(address asset)
        external
        view
        returns (
            uint256 unbacked,
            uint256 accruedToTreasuryScaled,
            uint256 totalAToken,
            uint256 totalStableDebt,
            uint256 totalVariableDebt,
            uint256 liquidityRate,
            uint256 variableBorrowRate,
            uint256 stableBorrowRate,
            uint256 averageStableBorrowRate,
            uint256 liquidityIndex,
            uint256 variableBorrowIndex,
            uint40 lastUpdateTimestamp
        );
}

interface IAavePool {
    function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode) external;
    function withdraw(address asset, uint256 amount, address to) external returns (uint256);
    function getVirtualUnderlyingBalance(address asset) external view returns (uint128);
}

interface IAaveAToken is IERC20Metadata {
    function UNDERLYING_ASSET_ADDRESS() external view returns (address);
    function POOL() external view returns (address);
}

/// @notice Mainnet-only immutable read-only adapter pinned to Aave V3 USDC reserve on X Layer (196).
/// @dev Pins PoolAddressesProvider, Pool proxy + EIP-1967 implementation codehash, ProtocolDataProvider,
/// Circle USDC, and aXlrUSDC aToken codehashes.
contract MainnetAaveV3Adapter {
    IAavePoolAddressesProvider public immutable provider;
    IAaveProtocolDataProvider public immutable dataProvider;
    IAavePool public immutable pool;
    address public immutable poolImplementation;
    IERC20Metadata public immutable asset;
    IAaveAToken public immutable aToken;

    bytes32 public immutable providerCodeHash;
    bytes32 public immutable dataProviderCodeHash;
    bytes32 public immutable poolCodeHash;
    bytes32 public immutable poolImplCodeHash;
    bytes32 public immutable assetCodeHash;
    bytes32 public immutable aTokenCodeHash;

    error UnsupportedChain(uint256 chainId);
    error InvalidAaveIdentity();

    constructor(
        IAavePoolAddressesProvider provider_,
        IAaveProtocolDataProvider dataProvider_,
        IERC20Metadata asset_,
        address poolImpl_
    ) {
        if (block.chainid != 196 && block.chainid != 31337) {
            revert UnsupportedChain(block.chainid);
        }
        if (
            address(provider_).code.length == 0 || address(dataProvider_).code.length == 0
                || address(asset_).code.length == 0 || poolImpl_ == address(0) || poolImpl_.code.length == 0
        ) {
            revert InvalidAaveIdentity();
        }
        address livePool = provider_.getPool();
        address liveDataProv = provider_.getPoolDataProvider();
        if (livePool == address(0) || livePool.code.length == 0 || liveDataProv != address(dataProvider_)) {
            revert InvalidAaveIdentity();
        }
        (address aTokenAddr,,) = dataProvider_.getReserveTokensAddresses(address(asset_));
        if (
            aTokenAddr == address(0) || aTokenAddr == address(asset_) || aTokenAddr.code.length == 0
                || asset_.decimals() != 6 || IAaveAToken(aTokenAddr).decimals() != 6
                || IAaveAToken(aTokenAddr).UNDERLYING_ASSET_ADDRESS() != address(asset_)
                || IAaveAToken(aTokenAddr).POOL() != livePool
        ) {
            revert InvalidAaveIdentity();
        }

        provider = provider_;
        dataProvider = dataProvider_;
        pool = IAavePool(livePool);
        poolImplementation = poolImpl_;
        asset = asset_;
        aToken = IAaveAToken(aTokenAddr);

        providerCodeHash = address(provider_).codehash;
        dataProviderCodeHash = address(dataProvider_).codehash;
        poolCodeHash = livePool.codehash;
        poolImplCodeHash = poolImpl_.codehash;
        assetCodeHash = address(asset_).codehash;
        aTokenCodeHash = aTokenAddr.codehash;
    }

    function checkIdentity() public view {
        if (
            address(provider).codehash != providerCodeHash || address(dataProvider).codehash != dataProviderCodeHash
                || address(pool).codehash != poolCodeHash || poolImplementation.codehash != poolImplCodeHash
                || address(asset).codehash != assetCodeHash || address(aToken).codehash != aTokenCodeHash
                || provider.getPool() != address(pool) || provider.getPoolDataProvider() != address(dataProvider)
                || aToken.UNDERLYING_ASSET_ADDRESS() != address(asset) || aToken.POOL() != address(pool)
        ) {
            revert InvalidAaveIdentity();
        }
    }

    function reserveStatus()
        public
        view
        returns (
            bool active,
            bool frozen,
            bool paused,
            uint256 supplyCap,
            uint256 liquidityRateRay,
            uint256 variableBorrowRateRay,
            uint256 availableLiquidity
        )
    {
        checkIdentity();
        (,,,,,,,, active, frozen) = dataProvider.getReserveConfigurationData(address(asset));
        paused = dataProvider.getPaused(address(asset));
        (, uint256 supplyCapWhole) = dataProvider.getReserveCaps(address(asset));
        supplyCap = supplyCapWhole == 0 ? type(uint256).max : supplyCapWhole * 1e6;
        (,,,,, liquidityRateRay, variableBorrowRateRay,,,,,) = dataProvider.getReserveData(address(asset));
        uint256 balAtAToken = asset.balanceOf(address(aToken));
        uint256 virtualBal = uint256(pool.getVirtualUnderlyingBalance(address(asset)));
        availableLiquidity = Math.min(balAtAToken, virtualBal);
    }

    function position(address account)
        external
        view
        returns (uint256 aTokenBalance, uint256 underlyingAvailable)
    {
        checkIdentity();
        aTokenBalance = aToken.balanceOf(account);
        uint256 avail =
            Math.min(asset.balanceOf(address(aToken)), uint256(pool.getVirtualUnderlyingBalance(address(asset))));
        underlyingAvailable = Math.min(aTokenBalance, avail);
    }
}
