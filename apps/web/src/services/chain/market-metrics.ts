import { formatAmount } from "../../lib/amount.ts";
import observation from "./market-observation.json" with { type: "json" };

export { observation };
export const ratePercent = (ray: string) => formatAmount(BigInt(ray), 25, { maxFractionDigits: 2 });
export const maxLtv = (configuration: string) => BigInt(configuration) & 65_535n;
export const liquidationThreshold = (configuration: string) => (BigInt(configuration) >> 16n) & 65_535n;

/** Actual change over the two observations, in percent. No annualisation. */
export function trailingShareChange(fromRaw: string, toRaw: string) {
  const prior = BigInt(fromRaw);
  if (prior <= 0n) return null;
  const change = (BigInt(toRaw) - prior) * 1_000_000n / prior;
  return (change > 0n ? "+" : "") + formatAmount(change, 4, { maxFractionDigits: 4 });
}

type Collateral = typeof observation.aave.collaterals[number];

export function projectedLtv(debtRaw: bigint, collateralRaw: bigint, asset: Collateral) {
  const debtPrice = BigInt(observation.aave.assetPrice);
  const collateralPrice = BigInt(asset.price);
  if (collateralRaw <= 0n || debtRaw < 0n || debtPrice <= 0n || collateralPrice <= 0n) return null;
  const numerator = debtRaw * debtPrice * 10n ** BigInt(asset.decimals) * 10_000n;
  const denominator = collateralRaw * collateralPrice * 1_000_000n;
  return (numerator + denominator - 1n) / denominator;
}

/** Prices use the same Aave oracle base. Round supported debt down in raw USDC units. */
export function collateralLimit(collateralRaw: bigint, asset: Collateral) {
  const debtPrice = BigInt(observation.aave.assetPrice);
  const collateralPrice = BigInt(asset.price);
  if (collateralRaw < 0n || collateralPrice <= 0n || debtPrice <= 0n) return null;
  return collateralRaw * collateralPrice * maxLtv(asset.configuration) * 1_000_000n / (10n ** BigInt(asset.decimals) * debtPrice * 10_000n);
}
