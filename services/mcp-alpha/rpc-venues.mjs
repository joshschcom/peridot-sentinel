// Live read-only X Layer 196 venue readers for Aave V3 USDC and Spark spUSDC.
// Strictly READ-ONLY: uses createPublicClient ONLY (zero wallet/account/signing imports).
import { readFileSync } from 'node:fs'
import { createPublicClient, formatUnits, getAddress, http, keccak256, parseAbi } from 'viem'

export const DEFAULT_MAINNET_RPC = 'https://rpc.xlayer.tech'

const SPARK_MANIFEST_URL = new URL('../../packages/chain-config/expansion/deployments/mainnet-spark-vault-196.json', import.meta.url)
const AAVE_MANIFEST_URL = new URL('../../packages/chain-config/expansion/deployments/mainnet-aave-196.json', import.meta.url)
const AAVE_PACKET_URL = new URL('../../evidence/release-20261130/contracts/mainnet-aave-packet.json', import.meta.url)

const readJson = (url) => JSON.parse(readFileSync(url, 'utf8'))

export function loadPinnedVenues() {
  const sparkManifest = readJson(SPARK_MANIFEST_URL)
  const aaveManifest = readJson(AAVE_MANIFEST_URL)
  const aavePacket = readJson(AAVE_PACKET_URL)
  const aLive = aavePacket.aaveV3LiveInspection
  const sDeps = sparkManifest.pinnedDependencies.sparkVault

  return Object.freeze({
    usdc: Object.freeze({
      address: getAddress(aLive.usdc),
      codeHash: aLive.usdcCodeHash.toLowerCase(),
      symbol: 'USDC',
      decimals: 6,
    }),
    aaveV3: Object.freeze({
      provider: getAddress(aLive.provider),
      providerCodeHash: aLive.providerCodeHash.toLowerCase(),
      dataProvider: getAddress(aLive.dataProvider),
      dataProviderCodeHash: aLive.dataProviderCodeHash.toLowerCase(),
      pool: getAddress(aLive.pool),
      poolCodeHash: aLive.poolCodeHash.toLowerCase(),
      poolImplementation: getAddress(aLive.poolImplementation),
      poolImplCodeHash: aLive.poolImplCodeHash.toLowerCase(),
      aToken: getAddress(aLive.aToken),
      aTokenCodeHash: aLive.aTokenCodeHash.toLowerCase(),
      aTokenSymbol: aLive.aTokenSymbol || 'aXlrUSDC',
      variableDebtToken: getAddress(aLive.variableDebtToken),
      manifestStatus: aaveManifest.status,
      accountAddress: aaveManifest.contracts?.MainnetAaveAccount ?? aaveManifest.predictedContracts?.MainnetAaveAccount,
      accountDeployed: Boolean(aaveManifest.status === 'deployed' && aaveManifest.contracts?.MainnetAaveAccount),
      circuitId: aaveManifest.pinnedDependencies?.tapeout?.aaveCircuitId ?? '6 (anticipated)',
    }),
    spark: Object.freeze({
      vault: getAddress(sDeps.address),
      vaultCodeHash: sDeps.vaultCodeHash.toLowerCase(),
      implementation: getAddress(sDeps.implementation),
      implementationCodeHash: sDeps.implementationCodeHash.toLowerCase(),
      symbol: sDeps.symbol || 'spUSDC',
      name: sDeps.name || 'Spark Savings USDC',
      decimals: 6,
      manifestStatus: sparkManifest.status,
      accountAddress: sparkManifest.contracts?.MainnetVaultAccount ?? sparkManifest.predictedContracts?.MainnetVaultAccount,
      accountDeployed: Boolean(sparkManifest.status === 'deployed' && sparkManifest.contracts?.MainnetVaultAccount),
      circuitId: sparkManifest.pinnedDependencies?.tapeout?.vaultCircuitId ?? '5',
    }),
    okbUsdReference: Number(aavePacket.provenance?.okbUsdReference ?? 87.58),
  })
}

export const venueAbi = Object.freeze({
  ERC20: parseAbi([
    'function balanceOf(address owner) view returns (uint256)',
    'function totalSupply() view returns (uint256)',
    'function decimals() view returns (uint8)',
    'function symbol() view returns (string)',
  ]),
  AaveProvider: parseAbi([
    'function getPool() view returns (address)',
    'function getPoolDataProvider() view returns (address)',
  ]),
  AaveDataProvider: parseAbi([
    'function getReserveTokensAddresses(address asset) view returns (address aTokenAddress, address stableDebtTokenAddress, address variableDebtTokenAddress)',
    'function getReserveConfigurationData(address asset) view returns (uint256 decimals, uint256 ltv, uint256 liquidationThreshold, uint256 liquidationBonus, uint256 reserveFactor, bool usageAsCollateralEnabled, bool borrowingEnabled, bool stableBorrowRateEnabled, bool isActive, bool isFrozen)',
    'function getReserveCaps(address asset) view returns (uint256 borrowCap, uint256 supplyCap)',
    'function getPaused(address asset) view returns (bool isPaused)',
    'function getReserveData(address asset) view returns (uint256 unbacked, uint256 accruedToTreasuryScaled, uint256 totalAToken, uint256 totalStableDebt, uint256 totalVariableDebt, uint256 liquidityRate, uint256 variableBorrowRate, uint256 stableBorrowRate, uint256 averageStableBorrowRate, uint256 liquidityIndex, uint256 variableBorrowIndex, uint40 lastUpdateTimestamp)',
  ]),
  AavePool: parseAbi([
    'function getVirtualUnderlyingBalance(address asset) view returns (uint128)',
  ]),
  SparkVault: parseAbi([
    'function name() view returns (string)',
    'function symbol() view returns (string)',
    'function decimals() view returns (uint8)',
    'function asset() view returns (address)',
    'function getImplementation() view returns (address)',
    'function totalAssets() view returns (uint256)',
    'function totalSupply() view returns (uint256)',
    'function maxDeposit(address receiver) view returns (uint256)',
    'function maxRedeem(address owner) view returns (uint256)',
    'function convertToAssets(uint256 shares) view returns (uint256)',
  ]),
})

export function createReadOnlyClient(rpcUrl = DEFAULT_MAINNET_RPC) {
  return createPublicClient({
    transport: http(rpcUrl, { retryCount: 2, timeout: 25_000 }),
    cacheTime: 0,
  })
}

const SECONDS_PER_YEAR = 365 * 24 * 60 * 60
const APY_BASIS = 'Modeled from the quoted APR, with a constant rate and per-second compounding for 365 days.'

export function rayToApyPct(ray) {
  const annualRate = Number(formatUnits(BigInt(ray), 27))
  const compoundedPercent = 100 * Math.expm1(SECONDS_PER_YEAR * Math.log1p(annualRate / SECONDS_PER_YEAR))
  return Number.isFinite(compoundedPercent) ? Number(compoundedPercent.toFixed(4)) : null
}

async function verifyCodeHash(client, address, expectedHash, blockNumber) {
  const code = await client.getCode({ address, blockNumber })
  if (!code || code === '0x') return { ok: false, actualHash: null }
  const actualHash = keccak256(code).toLowerCase()
  return { ok: actualHash === expectedHash.toLowerCase(), actualHash }
}

export async function readLiveAaveV3Usdc(client, venues = loadPinnedVenues()) {
  const chainId = await client.getChainId()
  if (chainId !== 196) {
    return { ok: false, reason: `WRONG_CHAIN: Expected X Layer 196, got ${chainId}` }
  }
  const block = await client.getBlock({ blockTag: 'latest' })
  const bn = block.number
  const a = venues.aaveV3
  const usdc = venues.usdc.address

  const read = (address, abi, functionName, args = []) =>
    client.readContract({ address, abi, functionName, args, blockNumber: bn })

  const [
    provCode,
    dataProvCode,
    poolCode,
    poolImplCode,
    usdcCode,
    aTokenCode,
    livePool,
    liveDataProv,
    rTokens,
    rConfig,
    rPaused,
    rCaps,
    rData,
    balAtAToken,
    virtualBal,
  ] = await Promise.all([
    verifyCodeHash(client, a.provider, a.providerCodeHash, bn),
    verifyCodeHash(client, a.dataProvider, a.dataProviderCodeHash, bn),
    verifyCodeHash(client, a.pool, a.poolCodeHash, bn),
    verifyCodeHash(client, a.poolImplementation, a.poolImplCodeHash, bn),
    verifyCodeHash(client, usdc, venues.usdc.codeHash, bn),
    verifyCodeHash(client, a.aToken, a.aTokenCodeHash, bn),
    read(a.provider, venueAbi.AaveProvider, 'getPool'),
    read(a.provider, venueAbi.AaveProvider, 'getPoolDataProvider'),
    read(a.dataProvider, venueAbi.AaveDataProvider, 'getReserveTokensAddresses', [usdc]),
    read(a.dataProvider, venueAbi.AaveDataProvider, 'getReserveConfigurationData', [usdc]),
    read(a.dataProvider, venueAbi.AaveDataProvider, 'getPaused', [usdc]),
    read(a.dataProvider, venueAbi.AaveDataProvider, 'getReserveCaps', [usdc]),
    read(a.dataProvider, venueAbi.AaveDataProvider, 'getReserveData', [usdc]),
    read(usdc, venueAbi.ERC20, 'balanceOf', [a.aToken]),
    read(a.pool, venueAbi.AavePool, 'getVirtualUnderlyingBalance', [usdc]),
  ])

  const identityChecks = {
    providerCodeHash: provCode.ok,
    dataProviderCodeHash: dataProvCode.ok,
    poolCodeHash: poolCode.ok,
    poolImplCodeHash: poolImplCode.ok,
    usdcCodeHash: usdcCode.ok,
    aTokenCodeHash: aTokenCode.ok,
    providerPoolBinding: getAddress(livePool) === a.pool,
    providerDataProviderBinding: getAddress(liveDataProv) === a.dataProvider,
    aTokenBinding: getAddress(rTokens[0]) === a.aToken,
  }
  const allVerified = Object.values(identityChecks).every(Boolean)
  if (!allVerified) {
    return {
      ok: false,
      reason: `AAVE_IDENTITY_VERIFICATION_FAILED: One or more pinned X Layer 196 Aave V3 codehashes or bindings mismatched (${JSON.stringify(identityChecks)})`,
      blockNumber: bn.toString(),
      identityChecks,
    }
  }

  const totalAToken = BigInt(rData[2])
  const totalVariableDebt = BigInt(rData[4])
  const liquidityRateRay = BigInt(rData[5])
  const variableBorrowRateRay = BigInt(rData[6])
  const availableLiquidity = BigInt(balAtAToken) < BigInt(virtualBal) ? BigInt(balAtAToken) : BigInt(virtualBal)
  const borrowCapWhole = BigInt(rCaps[0])
  const supplyCapWhole = BigInt(rCaps[1])
  const supplyCapRaw = supplyCapWhole === 0n ? null : supplyCapWhole * 1_000_000n
  const supplyHeadroomRaw = supplyCapRaw !== null && supplyCapRaw > totalAToken ? supplyCapRaw - totalAToken : 0n
  const utilizationPct = totalAToken > 0n ? Number((totalVariableDebt * 10_000n) / totalAToken) / 100 : 0

  return {
    ok: true,
    blockNumber: bn.toString(),
    blockHash: block.hash,
    baseFeePerGasWei: (block.baseFeePerGas ?? 20_000_000n).toString(),
    venue: 'aave-v3-xlayer-usdc',
    protocol: 'Aave V3',
    asset: { address: usdc, symbol: 'USDC', decimals: 6 },
    receiptToken: { address: a.aToken, symbol: a.aTokenSymbol, decimals: 6 },
    contracts: {
      provider: a.provider,
      dataProvider: a.dataProvider,
      pool: a.pool,
      poolImplementation: a.poolImplementation,
      aToken: a.aToken,
      variableDebtToken: getAddress(rTokens[2]),
    },
    codehashesVerified: true,
    identityChecks,
    reserveStatus: {
      isActive: Boolean(rConfig[8]),
      isFrozen: Boolean(rConfig[9]),
      isPaused: Boolean(rPaused),
      borrowingEnabledOnReserve: Boolean(rConfig[6]),
      borrowingEnabledOnSentinelAccount: false,
      ltvBps: Number(rConfig[1]),
      liquidationThresholdBps: Number(rConfig[2]),
      reserveFactorBps: Number(rConfig[4]),
    },
    metrics: {
      supplyAprPct: formatUnits(liquidityRateRay, 25),
      borrowAprPct: formatUnits(variableBorrowRateRay, 25),
      apyBasis: APY_BASIS,
      supplyApyPct: rayToApyPct(liquidityRateRay),
      borrowApyPct: rayToApyPct(variableBorrowRateRay),
      liquidityRateRay: liquidityRateRay.toString(),
      variableBorrowRateRay: variableBorrowRateRay.toString(),
      utilizationPct,
      totalSuppliedUsdc: formatUnits(totalAToken, 6),
      totalVariableDebtUsdc: formatUnits(totalVariableDebt, 6),
      availableLiquidityRaw: availableLiquidity.toString(),
      availableLiquidityUsdc: formatUnits(availableLiquidity, 6),
      supplyCapUsdc: supplyCapWhole === 0n ? 'unlimited' : supplyCapWhole.toString(),
      borrowCapUsdc: borrowCapWhole === 0n ? 'unlimited' : borrowCapWhole.toString(),
      supplyCapHeadroomUsdc: supplyCapRaw === null ? 'unlimited' : formatUnits(supplyHeadroomRaw, 6),
    },
    sentinelIntegration: {
      accountContract: 'MainnetAaveAccount',
      accountAddress: a.accountAddress,
      manifestStatus: a.manifestStatus,
      deployed: a.accountDeployed,
      tapeoutCircuitId: a.circuitId,
      allowedOperations: ['AAVE_SUPPLY (op=9)', 'AAVE_WITHDRAW (op=10)'],
    },
  }
}

export async function readLiveSparkSpUsdc(client, venues = loadPinnedVenues()) {
  const chainId = await client.getChainId()
  if (chainId !== 196) {
    return { ok: false, reason: `WRONG_CHAIN: Expected X Layer 196, got ${chainId}` }
  }
  const block = await client.getBlock({ blockTag: 'latest' })
  const bn = block.number
  const s = venues.spark
  const usdc = venues.usdc.address

  const read = (address, abi, functionName, args = []) =>
    client.readContract({ address, abi, functionName, args, blockNumber: bn })

  const [
    vaultCode,
    implCode,
    usdcCode,
    liveAsset,
    liveImpl,
    totalAssets,
    totalSupply,
    rate1e6,
    rate1e12,
    maxDeposit,
    immediateCash,
  ] = await Promise.all([
    verifyCodeHash(client, s.vault, s.vaultCodeHash, bn),
    verifyCodeHash(client, s.implementation, s.implementationCodeHash, bn),
    verifyCodeHash(client, usdc, venues.usdc.codeHash, bn),
    read(s.vault, venueAbi.SparkVault, 'asset'),
    read(s.vault, venueAbi.SparkVault, 'getImplementation'),
    read(s.vault, venueAbi.SparkVault, 'totalAssets'),
    read(s.vault, venueAbi.SparkVault, 'totalSupply'),
    read(s.vault, venueAbi.SparkVault, 'convertToAssets', [1_000_000n]),
    read(s.vault, venueAbi.SparkVault, 'convertToAssets', [1_000_000_000_000n]),
    read(s.vault, venueAbi.SparkVault, 'maxDeposit', [s.accountAddress]),
    read(usdc, venueAbi.ERC20, 'balanceOf', [s.vault]),
  ])

  const identityChecks = {
    vaultCodeHash: vaultCode.ok,
    uupsImplementationCodeHash: implCode.ok,
    usdcCodeHash: usdcCode.ok,
    assetBinding: getAddress(liveAsset) === usdc,
    uupsImplementationBinding: getAddress(liveImpl) === s.implementation,
  }
  const allVerified = Object.values(identityChecks).every(Boolean)
  if (!allVerified) {
    return {
      ok: false,
      reason: `SPARK_IDENTITY_VERIFICATION_FAILED: One or more pinned X Layer 196 Spark spUSDC codehashes or bindings mismatched (${JSON.stringify(identityChecks)})`,
      blockNumber: bn.toString(),
      identityChecks,
    }
  }

  const maxUint256 = (1n << 256n) - 1n
  const exchangeRate = Number(rate1e12) / 1e12

  return {
    ok: true,
    blockNumber: bn.toString(),
    blockHash: block.hash,
    baseFeePerGasWei: (block.baseFeePerGas ?? 20_000_000n).toString(),
    venue: 'spark-erc4626-xlayer-spusdc',
    protocol: 'Spark Savings (ERC-4626)',
    asset: { address: usdc, symbol: 'USDC', decimals: 6 },
    receiptToken: { address: s.vault, symbol: s.symbol, decimals: 6 },
    contracts: {
      vault: s.vault,
      uupsImplementation: s.implementation,
    },
    codehashesVerified: true,
    identityChecks,
    metrics: {
      exchangeRateUsdcPerSpUsdc: exchangeRate.toFixed(6),
      convertToAssets1e6Raw: rate1e6.toString(),
      totalAssetsRaw: totalAssets.toString(),
      totalAssetsUsdc: formatUnits(totalAssets, 6),
      totalSupplyRaw: totalSupply.toString(),
      immediateCashRaw: immediateCash.toString(),
      immediateCashUsdc: formatUnits(immediateCash, 6),
      maxDepositRaw: maxDeposit.toString(),
      maxDepositUsdc: maxDeposit === maxUint256 ? 'unlimited' : formatUnits(maxDeposit, 6),
      observedApyPct: null,
      apyNote: 'ERC-4626 exchange-rate vault; instantaneous APY is NOT fabricated from a single-block snapshot (verify accrued yield via convertToAssets over time).',
    },
    sentinelIntegration: {
      accountContract: 'MainnetVaultAccount',
      accountAddress: s.accountAddress,
      manifestStatus: s.manifestStatus,
      deployed: s.accountDeployed,
      tapeoutCircuitId: s.circuitId,
      allowedOperations: ['VAULT_DEPOSIT (op=6)', 'VAULT_REDEEM (op=7)', 'VAULT_WITHDRAW (op=8)'],
    },
  }
}

export function buildPortfolioComparison({ aave, spark, capitalUsdc = 100, okbUsdReference = 87.58 }) {
  const baseFeeWei = BigInt(aave.baseFeePerGasWei ?? spark.baseFeePerGasWei ?? '20000000')
  const aaveRoundTripGas = 453_651n + 417_945n // measured X Layer 196 fork supply + withdraw
  const sparkRoundTripGas = 380_000n + 370_000n // measured X Layer 196 mainnet deposit + redeem

  const gasCostUsd = (gas) => (Number(gas * baseFeeWei) / 1e18) * okbUsdReference
  const aaveRoundTripUsd = gasCostUsd(aaveRoundTripGas)
  const sparkRoundTripUsd = gasCostUsd(sparkRoundTripGas)

  const annualSimpleIncomeUsdc = capitalUsdc * Number(aave.metrics.supplyAprPct) / 100
  const aaveBreakEvenDays = annualSimpleIncomeUsdc > 0 ? (aaveRoundTripUsd / annualSimpleIncomeUsdc) * 365 : null

  return {
    advisoryOnly: true,
    capitalEvaluatedUsdc: capitalUsdc,
    liveBaseFeePerGasWei: baseFeeWei.toString(),
    okbUsdReference,
    venues: {
      aaveV3Usdc: {
        supplyAprPct: aave.metrics.supplyAprPct,
        borrowAprPct: aave.metrics.borrowAprPct,
        apyBasis: APY_BASIS,
        supplyApyPct: aave.metrics.supplyApyPct,
        borrowApyPct: aave.metrics.borrowApyPct,
        utilizationPct: aave.metrics.utilizationPct,
        availableLiquidityUsdc: aave.metrics.availableLiquidityUsdc,
        supplyCapHeadroomUsdc: aave.metrics.supplyCapHeadroomUsdc,
        estimatedRoundTripGas: aaveRoundTripGas.toString(),
        estimatedRoundTripGasUsd: Number(aaveRoundTripUsd.toFixed(6)),
        breakEvenBasis: 'Simple interest at the quoted supply APR, constant principal and rate, 1 USDC = 1 USD, and estimated round-trip gas costs.',
        estimatedBreakEvenDaysAtCapital: aaveBreakEvenDays !== null ? Number(aaveBreakEvenDays.toFixed(2)) : null,
        deployed: aave.sentinelIntegration.deployed,
        manifestStatus: aave.sentinelIntegration.manifestStatus,
      },
      sparkSpUsdc: {
        exchangeRateUsdcPerSpUsdc: spark.metrics.exchangeRateUsdcPerSpUsdc,
        observedApyPct: spark.metrics.observedApyPct,
        apyNote: spark.metrics.apyNote,
        totalAssetsUsdc: spark.metrics.totalAssetsUsdc,
        immediateCashUsdc: spark.metrics.immediateCashUsdc,
        maxDepositUsdc: spark.metrics.maxDepositUsdc,
        estimatedRoundTripGas: sparkRoundTripGas.toString(),
        estimatedRoundTripGasUsd: Number(sparkRoundTripUsd.toFixed(6)),
        deployed: spark.sentinelIntegration.deployed,
        manifestStatus: spark.sentinelIntegration.manifestStatus,
      },
    },
    accountIsolationNotice: {
      sparkAccount: spark.sentinelIntegration.accountAddress,
      sparkAccountContract: 'MainnetVaultAccount',
      sparkTapeoutCircuitId: spark.sentinelIntegration.tapeoutCircuitId,
      aaveAccount: aave.sentinelIntegration.accountAddress,
      aaveAccountContract: 'MainnetAaveAccount',
      aaveTapeoutCircuitId: aave.sentinelIntegration.tapeoutCircuitId,
      silentInterAccountTransfersAllowed: false,
      reallocationRequirement:
        'MainnetVaultAccount (Spark spUSDC, circuit #5) and MainnetAaveAccount (Aave V3 USDC, circuit #6) are strictly independent founder-owned Sentinel accounts. No restricted operator or MCP server can silently transfer capital between them; explicit owner withdrawal and funding is required.',
    },
  }
}
