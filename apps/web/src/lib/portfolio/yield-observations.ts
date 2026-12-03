import { createPublicClient, getAddress, http, keccak256, parseAbi, type PublicClient } from "viem";
import packet from "../../../../../evidence/release-20261130/contracts/mainnet-aave-packet.json" with { type: "json" };
import recorded from "./aave-yield-observation.json" with { type: "json" };
import catalogue from "../../../../../packages/strategy-sdk/portfolio-capabilities.json" with { type: "json" };
import recordedSparkRaw from "./spark-yield-observation.json" with { type: "json" };
import { YieldIdentityError } from "./yield.ts";
import { matchesSpark, readSparkYieldAtHead, sparkForwardRates, type SparkYieldObservation } from "./spark-yield.ts";
export type { SparkYieldObservation } from "./spark-yield.ts";
import sparkManifest from "../../../../../packages/chain-config/expansion/deployments/mainnet-spark-vault-196.json" with { type: "json" };
import snapshot from "../../services/chain/market-observation.json" with { type: "json" };
import { formatAmount } from "../amount.ts";
import { parseMoney, type PortfolioDraft } from "./plan.ts";
import { estimateYield, RAY, type YieldCosts, type YieldRow } from "./yield.ts";

export type { YieldCosts, YieldRow } from "./yield.ts";
export const YIELD_MAX_AGE_MS = 15 * 60_000;
const pin = packet.aaveV3LiveInspection;
const spark = sparkManifest.pinnedDependencies.sparkVault;
const USDC = "xlayer-196:usdc";
const SPUSDC = "xlayer-196:spusdc";
const passiveAssets = new Map(catalogue.assets.filter(asset => ["crypto", "stablecoin", "fiat"].includes(asset.assetClass)).map(asset => [asset.id, asset]));
const RESERVE = "unallocated-reserve";
const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const officialRpc = ["https://rpc.xlayer.tech", "https://xlayerrpc.okx.com"] as const;
const historicalSource = "Recorded on both X Layer public RPCs";
const abi = parseAbi([
  "function getPool() view returns (address)", "function getPoolDataProvider() view returns (address)",
  "function getReserveTokensAddresses(address asset) view returns (address,address,address)",
  "function getReserveData(address asset) view returns (uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint40)",
]);
// EIP-1967 implementation slot of the pinned Aave pool proxy.
const implementationSlot = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";

export interface AaveYieldObservation {
  chainId: 196;
  assetAddress: string;
  venueAddress: string;
  aToken: string;
  variableDebtToken: string;
  supplyAprRay: bigint;
  borrowAprRay: bigint;
  blockNumber: string;
  blockHash: string;
  observedAt: string;
  reserveUpdatedAt: string;
  source: string;
}

export function yieldFreshness(observedAt: string, nowMs: number): YieldRow["freshness"] {
  const age = nowMs - Date.parse(observedAt);
  return !Number.isFinite(age) || age < 0 ? "unavailable" : age <= YIELD_MAX_AGE_MS ? "fresh" : "stale";
}

function matchesAave(value: AaveYieldObservation) {
  return value.chainId === 196 && sameAddress(value.assetAddress, pin.usdc) && sameAddress(value.venueAddress, pin.pool) &&
    sameAddress(value.aToken, pin.aToken) && sameAddress(value.variableDebtToken, pin.variableDebtToken) &&
    value.supplyAprRay >= 0n && value.borrowAprRay >= 0n && /^[1-9]\d*$/.test(value.blockNumber) && /^0x[0-9a-f]{64}$/i.test(value.blockHash) &&
    Date.parse(value.reserveUpdatedAt) > 0 && Date.parse(value.reserveUpdatedAt) <= Date.parse(value.observedAt);
}

/** Read the reserve from one provider at one block, checking code, proxy implementation and reserve bindings. */
export async function readAaveYieldAtHead(rpc: PublicClient, source: string): Promise<AaveYieldObservation> {
  const [chainId, head] = await Promise.all([rpc.getChainId(), rpc.getBlock({ blockTag: "latest" })]);
  if (chainId !== 196 || !head.hash || !head.number) throw new YieldIdentityError("Missing X Layer mainnet block.");
  const blockNumber = head.number;
  const provider = getAddress(pin.provider), pool = getAddress(pin.pool), dataProvider = getAddress(pin.dataProvider), usdc = getAddress(pin.usdc);
  const codes = [[provider, pin.providerCodeHash], [pool, pin.poolCodeHash], [dataProvider, pin.dataProviderCodeHash],
    [usdc, pin.usdcCodeHash], [getAddress(pin.poolImplementation), pin.poolImplCodeHash], [getAddress(pin.aToken), pin.aTokenCodeHash]] as const;
  const [hashes, impl, poolBinding, dataBinding, tokens, values] = await Promise.all([
    Promise.all(codes.map(async ([address, hash]) => {
      const code = await rpc.getCode({ address, blockNumber });
      return code && code !== "0x" && keccak256(code) === hash;
    })),
    rpc.getStorageAt({ address: pool, slot: implementationSlot, blockNumber }),
    rpc.readContract({ address: provider, abi, functionName: "getPool", blockNumber }),
    rpc.readContract({ address: provider, abi, functionName: "getPoolDataProvider", blockNumber }),
    rpc.readContract({ address: dataProvider, abi, functionName: "getReserveTokensAddresses", args: [usdc], blockNumber }),
    rpc.readContract({ address: dataProvider, abi, functionName: "getReserveData", args: [usdc], blockNumber }),
  ]);
  if (!hashes.every(Boolean) || !impl || !sameAddress("0x" + impl.slice(-40), pin.poolImplementation) ||
      !sameAddress(poolBinding, pool) || !sameAddress(dataBinding, dataProvider)) throw new YieldIdentityError("Aave reserve identity changed.");
  const verified = await rpc.getBlock({ blockNumber });
  if (verified.hash !== head.hash) throw new Error("Aave block changed during verification.");
  const result: AaveYieldObservation = {
    chainId: 196, assetAddress: usdc, venueAddress: pool, aToken: tokens[0], variableDebtToken: tokens[2],
    supplyAprRay: values[5], borrowAprRay: values[6], observedAt: new Date(Number(head.timestamp) * 1000).toISOString(),
    reserveUpdatedAt: new Date(Number(values[11]) * 1000).toISOString(), blockNumber: blockNumber.toString(), blockHash: head.hash, source,
  };
  if (!matchesAave(result)) throw new YieldIdentityError("Unverified Aave reserve observation.");
  return result;
}

async function readFreshYield<T extends { observedAt: string }>(read: (rpc: PublicClient, source: string) => Promise<T>, venue: string): Promise<T | null> {
  for (const url of officialRpc) {
    try {
      const rpc = createPublicClient({ cacheTime: 0, transport: http(url, { batch: { batchSize: 5 }, retryCount: 0, timeout: 4500 }) });
      const value = await read(rpc, url);
      if (yieldFreshness(value.observedAt, Date.now()) === "fresh") return value;
    } catch (error) {
      if (error instanceof YieldIdentityError) return null;
    }
  }
  throw new Error("A current verified " + venue + " rate is unavailable.");
}

export const readCurrentAaveYield = () => readFreshYield(readAaveYieldAtHead, "Aave");
export const readCurrentSparkYield = () => readFreshYield(readSparkYieldAtHead, "Spark");

const recordedSpark: SparkYieldObservation = { ...recordedSparkRaw, vsr: BigInt(recordedSparkRaw.vsr),
  minVsr: BigInt(recordedSparkRaw.minVsr), maxVsr: BigInt(recordedSparkRaw.maxVsr) };
const recordedAave: AaveYieldObservation = {
  ...recorded, chainId: recorded.chainId as 196, supplyAprRay: BigInt(recorded.supplyAprRay), borrowAprRay: BigInt(recorded.borrowAprRay),
};

export type YieldProvider = "aave" | "spark" | "hold" | "unknown";
export interface YieldAllocation { assetId: string; weightBps: number; provider?: YieldProvider }
export interface YieldPortfolio {
  environment: "mainnet" | "testnet";
  allocations: readonly YieldAllocation[];
  reserveBps?: number;
  principalCents?: bigint | null;
  costs?: Partial<YieldCosts>;
}

function resolveObservation(row: YieldAllocation, environment: YieldPortfolio["environment"], nowMs: number, aave: AaveYieldObservation | null, sparkQuote: SparkYieldObservation | null): YieldRow {
  const empty: YieldRow = {
    assetId: row.assetId, weightBps: row.weightBps, rateRay: null, rateType: "none", label: "No verified annual rate",
    freshness: "unavailable", observedAt: null, periodStart: null, blockNumber: null, source: "No applicable rate source",
    chainId: null, assetAddress: null, venueAddress: null, protocol: null,
  };
  if (environment !== "mainnet") return { ...empty, label: "Testnet · no real-money yield" };
  if (row.assetId === USDC && row.provider === "aave" && aave && matchesAave(aave) && yieldFreshness(aave.observedAt, nowMs) !== "unavailable") {
    return { ...empty, rateRay: aave.supplyAprRay, aprRay: aave.supplyAprRay, borrowAprRay: aave.borrowAprRay, rateType: "supply-apr", label: "Aave USDC supply reference",
      protocol: "Aave V3", chainId: 196, assetAddress: aave.assetAddress, venueAddress: aave.venueAddress,
      freshness: yieldFreshness(aave.observedAt, nowMs), observedAt: aave.observedAt, blockNumber: aave.blockNumber, source: aave.source };
  }
  const wantsSpark = (row.assetId === SPUSDC && (row.provider === undefined || row.provider === "hold" || row.provider === "spark")) ||
    (row.assetId === USDC && row.provider === "spark");
  if (wantsSpark) {
    const base: YieldRow = { ...empty, protocol: "Spark", chainId: 196, assetAddress: spark.asset, venueAddress: spark.address };
    const start = BigInt(snapshot.spark.fromAssetsRaw);
    const validHistory = snapshot.chainId === 196 && sameAddress(snapshot.spark.vault, spark.address) &&
      sameAddress(snapshot.spark.asset, spark.asset) && snapshot.to.number > snapshot.from.number &&
      Date.parse(snapshot.to.utc) > Date.parse(snapshot.from.utc) && Date.parse(snapshot.to.utc) <= nowMs && start > 0n;
    const trailingReturn = validHistory ? { rateRay: (BigInt(snapshot.spark.toAssetsRaw) - start) * RAY / start,
      periodStart: snapshot.from.utc, observedAt: snapshot.to.utc, blockNumber: String(snapshot.to.number) } : undefined;
    if (sparkQuote && matchesSpark(sparkQuote) && yieldFreshness(sparkQuote.observedAt, nowMs) !== "unavailable") {
      return { ...base, ...sparkForwardRates(sparkQuote.vsr), rateType: "vault-apy", label: "Spark vault savings rate",
        freshness: yieldFreshness(sparkQuote.observedAt, nowMs), observedAt: sparkQuote.observedAt, blockNumber: sparkQuote.blockNumber,
        source: sparkQuote.source, trailingReturn };
    }
    if (trailingReturn) return { ...base, ...trailingReturn, rateType: "trailing-return", label: "Spark USDC share return",
      freshness: yieldFreshness(trailingReturn.observedAt, nowMs), source: historicalSource };
    return base;
  }
  const passive = passiveAssets.get(row.assetId);
  if (row.provider === "hold" && (passive || row.assetId === RESERVE)) {
    return { ...empty, label: "Idle allocation · no protocol income", rateRay: 0n, freshness: "fresh", source: "Hold assumption", chainId: passive?.chainId ?? null, assetAddress: passive?.address ?? null };
  }
  return empty;
}

function selectObservation<T extends { observedAt: string; source: string }>(
  live: T | null | undefined, recorded: T, matches: (observation: T) => boolean, nowMs: number,
): T | null {
  if (live === undefined) return recorded;
  if (live === null || !officialRpc.some(url => url === live.source) || !matches(live) ||
      yieldFreshness(live.observedAt, nowMs) === "unavailable") return null;
  return Date.parse(live.observedAt) >= Date.parse(recorded.observedAt) ? live : recorded;
}

export function getPortfolioYieldEstimate(portfolio: YieldPortfolio, nowMs = Date.now(), liveAave?: AaveYieldObservation | null, liveSpark?: SparkYieldObservation | null) {
  const aave = selectObservation(liveAave, recordedAave, matchesAave, nowMs);
  const sparkQuote = selectObservation(liveSpark, recordedSpark, matchesSpark, nowMs);
  const allocations = [...portfolio.allocations];
  if (portfolio.reserveBps !== undefined && portfolio.reserveBps !== 0) allocations.push({ assetId: RESERVE, weightBps: portfolio.reserveBps, provider: "hold" });
  const rows = allocations.map(row => resolveObservation(row, portfolio.environment, nowMs, aave, sparkQuote));
  return estimateYield(rows, portfolio.principalCents, portfolio.costs);
}

export function draftYieldAllocations(draft: Pick<PortfolioDraft, "allocations">): YieldAllocation[] {
  return draft.allocations.map(({ assetId, weightBps, strategy }) => {
    let provider: YieldProvider = "unknown";
    if (strategy.choice === "hold") provider = "hold";
    if (strategy.choice === "planned" && strategy.category === "lending") provider = "aave";
    if (strategy.choice === "planned" && strategy.category === "vault-allocation") provider = "spark";
    return { assetId, weightBps, provider };
  });
}
export function getPortfolioYieldPreview(draft: PortfolioDraft, nowMs = Date.now(), liveAave?: AaveYieldObservation | null, liveSpark?: SparkYieldObservation | null) {
  return getPortfolioYieldEstimate({ environment: draft.environment, allocations: draftYieldAllocations(draft), reserveBps: draft.reserveBps,
    principalCents: parseMoney(draft.targetAmount) }, nowMs, liveAave, liveSpark);
}
export function formatYieldRate(ray: bigint | null) {
  if (ray === null) return "Unavailable";
  const quantum = 10n ** 21n; // Four decimal places of a percentage.
  const absolute = ray < 0n ? -ray : ray;
  if (absolute > 0n && absolute < quantum / 2n) return (ray < 0n ? "−" : "") + "<0.0001%";
  const rounded = (absolute + quantum / 2n) / quantum;
  return formatAmount(ray < 0n ? -rounded : rounded, 4) + "%";
}
