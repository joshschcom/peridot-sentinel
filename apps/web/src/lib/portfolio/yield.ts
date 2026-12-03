/** All rates are dimensionless integers scaled by 10^27. Money uses the caller's display-currency cents. */
export const RAY = 10n ** 27n;
const BPS = 10_000n;
const MONTHS = 12n;
const MONTHLY_SCALE = MONTHS * RAY;
const ANNUAL_DENOMINATOR = MONTHLY_SCALE ** MONTHS;

export class YieldIdentityError extends Error {}

export interface YieldCosts {
  /** Annual costs as fractions of initial portfolio equity. The protocol charge here is incremental to the quoted supplier rate. */
  protocolFeesRay: bigint | null;
  managementFeesRay: bigint | null;
  gasRay: bigint | null;
  borrowingRay: bigint | null;
}
export interface YieldRow {
  assetId: string;
  weightBps: number;
  label: string;
  rateRay: bigint | null;
  rateType: "supply-apr" | "vault-apy" | "trailing-return" | "none";
  aprRay?: bigint | null;
  borrowAprRay?: bigint | null;
  monthlyEquivalentRay?: bigint | null;
  trailingReturn?: { rateRay: bigint; periodStart: string; observedAt: string; blockNumber: string };
  freshness: "fresh" | "stale" | "unavailable";
  observedAt: string | null;
  periodStart: string | null;
  blockNumber: string | null;
  source: string;
  assetAddress: string | null;
  venueAddress: string | null;
  chainId: number | null;
  protocol: "Aave V3" | "Spark" | null;
}

/** Fixed APR for twelve equal periods. Division occurs once, after exact integer exponentiation. */
function annualGrowthNumerator(aprRay: bigint): bigint {
  if (aprRay < 0n) throw new RangeError("Supply APR must be nonnegative.");
  return (MONTHLY_SCALE + aprRay) ** MONTHS - ANNUAL_DENOMINATOR;
}
export function modeledAnnualRate(aprRay: bigint) {
  return RAY * annualGrowthNumerator(aprRay) / ANNUAL_DENOMINATOR;
}

/** Annual interest expense per unit of equity. Debt and equity must use the same pricing unit. */
export function borrowingCostRate(borrowAprRay: bigint | null, debt: bigint | null, equity: bigint | null) {
  if (debt === null || debt < 0n || equity === null || equity <= 0n) return null;
  if (debt === 0n) return 0n;
  return borrowAprRay === null || borrowAprRay < 0n ? null : borrowAprRay * debt / equity;
}

export const YIELD_ASSUMPTION = "Aave supply APR stays constant and compounds monthly. Spark’s per-second savings multiplier stays constant for a 365-day year. The monthly estimate uses one twelfth of a year. Asset prices stay flat. Annual costs use starting portfolio value and accrue evenly across 12 months. A historical vault return is shown only for its observed period.";

export function estimateYield(rows: readonly YieldRow[], principalCents: bigint | null = null, inputs: Partial<YieldCosts> = {}) {
  const cleanCost = (value: bigint | null | undefined) => typeof value === "bigint" && value >= 0n ? value : null;
  const costs: YieldCosts = {
    protocolFeesRay: cleanCost(inputs.protocolFeesRay), managementFeesRay: cleanCost(inputs.managementFeesRay),
    gasRay: cleanCost(inputs.gasRay), borrowingRay: cleanCost(inputs.borrowingRay),
  };
  const totalWeightBps = rows.reduce((sum, row) => sum + row.weightBps, 0);
  const distinctAssets = new Set(rows.map(row => row.assetId)).size === rows.length;
  const validWeights = distinctAssets && rows.every(row => Number.isInteger(row.weightBps) && row.weightBps >= 0 && row.weightBps <= 10_000)
    && totalWeightBps <= 10_000;
  const covered = validWeights ? rows.filter(row => row.freshness === "fresh" && row.rateRay !== null &&
    ((row.rateType === "supply-apr" && row.rateRay >= 0n) ||
     (row.rateType === "vault-apy" && row.rateRay >= 0n && typeof row.aprRay === "bigint" && row.aprRay >= 0n &&
       typeof row.monthlyEquivalentRay === "bigint" && row.monthlyEquivalentRay >= 0n) ||
     (row.rateType === "none" && row.rateRay === 0n))) : [];
  const coveredWeightBps = covered.reduce((sum, row) => sum + row.weightBps, 0);
  const weighted = (transform: (row: YieldRow) => bigint) => covered.reduce((sum, row) => sum + BigInt(row.weightBps) * transform(row), 0n);
  const weightedAprNumerator = weighted(row => row.rateType === "vault-apy" ? row.aprRay! : row.rateRay!);
  const coveredContributionAprRay = coveredWeightBps > 0 ? weightedAprNumerator / BPS : null;
  const complete = coveredWeightBps === 10_000;
  const weightedGrossAprRay = complete ? coveredContributionAprRay : null;
  // ANNUAL_DENOMINATOR is divisible by RAY. Both models retain their native precision to the final display unit.
  const annualNumerator = weighted(row => row.rateType === "vault-apy"
    ? row.rateRay! * (ANNUAL_DENOMINATOR / RAY) : annualGrowthNumerator(row.rateRay!));
  const annualDenominator = BPS * ANNUAL_DENOMINATOR;
  const grossApyRay = complete ? annualNumerator * RAY / annualDenominator : null;
  const monthlyNumerator = weighted(row => row.rateType === "vault-apy" ? row.monthlyEquivalentRay! * MONTHS : row.rateRay!);
  const monthlyGrossRateRay = complete ? monthlyNumerator / (BPS * MONTHS) : null;
  const knownCosts = Object.values(costs).filter((value): value is bigint => typeof value === "bigint");
  const annualCosts = knownCosts.length === Object.keys(costs).length ? knownCosts.reduce((a,b) => a + b, 0n) : null;
  const netAprRay = complete && annualCosts !== null ? (weightedAprNumerator - BPS * annualCosts) / BPS : null;
  const annualNetNumerator = complete && annualCosts !== null ? annualNumerator * RAY - annualCosts * annualDenominator : null;
  const netAnnualRateRay = annualNetNumerator === null ? null : annualNetNumerator / annualDenominator;
  const monthlyNetNumerator = annualCosts === null ? null : monthlyNumerator - BPS * annualCosts;
  const monthlyNetRateRay = complete && monthlyNetNumerator !== null ? monthlyNetNumerator / (BPS * MONTHS) : null;
  const earnings = (numerator: bigint | null, denominator: bigint) =>
    !complete || principalCents === null || principalCents <= 0n || numerator === null ? null : principalCents * numerator / denominator;
  const issues: string[] = [];
  if (!distinctAssets) issues.push("Portfolio contains duplicate asset identities.");
  else if (!validWeights) issues.push("Portfolio weights are invalid.");
  else if (!complete) issues.push("Some portfolio weight has no current annual rate.");
  if (annualCosts === null) issues.push("Annual cost coverage is incomplete.");
  return {
    rows, totalWeightBps, coveredWeightBps, coveredContributionAprRay, weightedGrossAprRay, grossApyRay, monthlyGrossRateRay,
    netAprRay, netAnnualRateRay, monthlyNetRateRay, costs, issues, assumption: YIELD_ASSUMPTION,
    grossAnnualCents: earnings(annualNumerator, annualDenominator), grossMonthlyCents: earnings(monthlyNumerator, BPS * MONTHS * RAY),
    netAnnualCents: earnings(annualNetNumerator, annualDenominator * RAY), netMonthlyCents: earnings(monthlyNetNumerator, BPS * MONTHS * RAY),
  };
}
