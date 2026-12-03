import { getAddress, keccak256, parseAbi, type PublicClient } from "viem";
import aaveEvidence from "../../../../../evidence/release-20261130/contracts/mainnet-aave-packet.json" with { type: "json" };
import manifest from "../../../../../packages/chain-config/expansion/deployments/mainnet-spark-vault-196.json" with { type: "json" };
import { RAY, YieldIdentityError } from "./yield.ts";

const pins = manifest.pinnedDependencies;
const vault = pins.sparkVault;
const abi = parseAbi(["function asset() view returns (address)", "function getImplementation() view returns (address)",
  "function vsr() view returns (uint256)", "function minVsr() view returns (uint256)", "function maxVsr() view returns (uint256)"]);
const YEAR_SECONDS = 31_536_000;
const MAX_VSR = 1000000021979553151239153027n; // SparkVault v1.0.1 MAX_VSR
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export interface SparkYieldObservation {
  chainId: number;
  venueAddress: string;
  implementation: string;
  assetAddress: string;
  vsr: bigint;
  minVsr: bigint;
  maxVsr: bigint;
  blockNumber: string;
  blockHash: string;
  observedAt: string;
  source: string;
}

export function matchesSpark(quote: SparkYieldObservation) {
  return quote.chainId === 196 && same(quote.venueAddress, vault.address) && same(quote.assetAddress, vault.asset) &&
    same(quote.implementation, vault.implementation) && quote.minVsr >= RAY && quote.minVsr <= quote.vsr &&
    quote.vsr <= quote.maxVsr && quote.maxVsr <= MAX_VSR && Date.parse(quote.observedAt) > 0 &&
    /^[1-9]\d*$/.test(quote.blockNumber) && /^0x[0-9a-f]{64}$/i.test(quote.blockHash);
}

/** Match the pinned implementation's _rpow half-up multiplication, in the same order. */
function compoundSeconds(multiplier: bigint, seconds: number) {
  const multiply = (left: bigint, right: bigint) => (left * right + RAY / 2n) / RAY;
  let product = RAY;
  let square = multiplier;
  for (let n = seconds; n > 0; n = Math.floor(n / 2)) {
    if (n % 2 === 1) product = multiply(product, square);
    square = multiply(square, square);
  }
  return product - RAY;
}
export function sparkForwardRates(multiplier: bigint) {
  if (multiplier < RAY || multiplier > MAX_VSR) throw new RangeError("Invalid Spark savings multiplier.");
  return { aprRay: (multiplier - RAY) * BigInt(YEAR_SECONDS), rateRay: compoundSeconds(multiplier, YEAR_SECONDS),
    monthlyEquivalentRay: compoundSeconds(multiplier, YEAR_SECONDS / 12) };
}

export async function readSparkYieldAtHead(rpc: PublicClient, source: string): Promise<SparkYieldObservation> {
  const [chainId, head] = await Promise.all([rpc.getChainId(), rpc.getBlock({blockTag:"latest"})]);
  if (chainId !== 196 || !head.hash || !head.number) throw new YieldIdentityError("Missing X Layer mainnet block.");
  const blockNumber = head.number, address = getAddress(vault.address);
  const contracts = [[address,vault.vaultCodeHash], [getAddress(vault.implementation),vault.implementationCodeHash],
    [getAddress(vault.asset),aaveEvidence.aaveV3LiveInspection.usdcCodeHash]] as const;
  const [hashes, asset, implementation, vsr, minVsr, maxVsr] = await Promise.all([
    Promise.all(contracts.map(async ([address,hash]) => {
      const code = await rpc.getCode({address, blockNumber});
      return code && code !== "0x" && keccak256(code) === hash;
    })),
    rpc.readContract({address,abi,functionName:"asset",blockNumber}),
    rpc.readContract({address,abi,functionName:"getImplementation",blockNumber}),
    rpc.readContract({address,abi,functionName:"vsr",blockNumber}),
    rpc.readContract({address,abi,functionName:"minVsr",blockNumber}),
    rpc.readContract({address,abi,functionName:"maxVsr",blockNumber}),
  ]);
  const result = { chainId, assetAddress:asset, venueAddress:address, implementation, vsr, minVsr, maxVsr,
    blockNumber:blockNumber.toString(), blockHash:head.hash, observedAt:new Date(Number(head.timestamp)*1000).toISOString(), source };
  if (!hashes.every(Boolean) || !matchesSpark(result)) throw new YieldIdentityError("Spark vault identity or savings rate changed unexpectedly.");
  if ((await rpc.getBlock({blockNumber})).hash !== head.hash) throw new Error("Spark block changed during verification.");
  return result;
}
