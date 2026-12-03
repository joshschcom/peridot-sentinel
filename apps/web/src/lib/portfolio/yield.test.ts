import test from "node:test";
import assert from "node:assert/strict";
import { borrowingCostRate, estimateYield, modeledAnnualRate, RAY, type YieldRow } from "./yield.ts";

const supply: YieldRow = { assetId: "supply", weightBps: 10_000, label: "Supply", rateRay: 12n * RAY / 100n,
  rateType: "supply-apr", freshness: "fresh", observedAt: null, periodStart: null, blockNumber: null,
  source: "Fixture", assetAddress: null, venueAddress: null, chainId: 196, protocol: "Aave V3" };
const zeroCosts = { protocolFeesRay: 0n, managementFeesRay: 0n, gasRay: 0n, borrowingRay: 0n };

test("12% simple APR gives a 1% monthly estimate and exact twelve-period APY", () => {
  const x = estimateYield([supply], 100_000n, zeroCosts);
  assert.equal(x.weightedGrossAprRay, 12n * RAY / 100n);
  assert.equal(x.grossApyRay, 126825030131969720661201000n);
  assert.equal(x.grossApyRay, modeledAnnualRate(supply.rateRay!));
  assert.equal(x.monthlyGrossRateRay, RAY / 100n);
  assert.equal(x.grossMonthlyCents, 1000n);
  assert.equal(x.netAnnualCents, 12682n);
  assert.equal(x.grossAnnualCents, 12682n);
});

test("capital and weighted rates retain sub-ray precision through final monetary rounding", () => {
  const x = estimateYield([{...supply, rateRay:1n, weightBps:5000}, {...supply,assetId:"idle",rateRay:0n,weightBps:5000}], 24n * RAY, zeroCosts);
  assert.equal(x.weightedGrossAprRay, 0n);
  assert.equal(x.grossMonthlyCents, 1n);
  assert.equal(x.grossAnnualCents, 12n);
});

test("partial return is a contribution to total capital, never renormalized into a portfolio APY", () => {
  const x = estimateYield([{ ...supply, weightBps:4000 }, { ...supply, assetId:"vault", weightBps:6000, rateType:"trailing-return" }], 100_00n, zeroCosts);
  assert.equal(x.coveredWeightBps, 4000);
  assert.equal(x.coveredContributionAprRay, 48n * RAY / 1000n);
  for (const result of [x.weightedGrossAprRay, x.grossApyRay, x.grossMonthlyCents, x.netAnnualRateRay]) assert.equal(result, null);
  assert.equal(estimateYield([{ ...supply, freshness:"stale" }]).coveredWeightBps, 0);
});

test("weights must be whole, nonnegative, within 100%, and refer to distinct asset identities", () => {
  for (const weightBps of [-1, 10000.5, 10001, NaN]) assert.equal(estimateYield([{...supply, weightBps}]).coveredWeightBps,0);
  const duplicate = estimateYield([{...supply, weightBps:4000}, {...supply, weightBps:6000}]);
  assert.equal(duplicate.coveredWeightBps,0);
  assert.equal(duplicate.grossApyRay,null);
  assert.match(duplicate.issues[0]!, /duplicate/);
});

test("each missing or invalid cost independently precludes net results, known costs can exceed yield", () => {
  for (const key of Object.keys(zeroCosts)) {
    const partial = estimateYield([supply], 100_00n, {...zeroCosts, [key]: null});
    assert.notEqual(partial.grossAnnualCents, null);
    assert.equal(partial.netAnnualCents,null);
    assert.equal(partial.netAprRay,null);
  }
  assert.equal(estimateYield([supply], 1000n, {...zeroCosts, gasRay:-1n}).netAnnualRateRay, null);
  const cost = estimateYield([supply],100_000n,{...zeroCosts,gasRay:RAY/100n, borrowingRay:15n*RAY/100n});
  assert.equal(cost.netAprRay,-4n*RAY/100n);
  assert.equal(cost.netMonthlyCents,-333n);
  assert.equal(cost.netAnnualCents,-3317n);
  assert.equal(estimateYield([supply], null, zeroCosts).grossAnnualCents,null);
});

test("borrowing expense depends on proven debt exposure and equity, not the size of the supply allocation", () => {
  assert.equal(borrowingCostRate(RAY/20n, 30n, 100n), 15n*RAY/1000n);
  assert.equal(borrowingCostRate(RAY/20n, 0n, 100n), 0n);
  assert.equal(borrowingCostRate(null, 0n, 100n), 0n);
  assert.equal(borrowingCostRate(null, 10n, 100n), null);
  assert.equal(borrowingCostRate(RAY/20n, null, 100n), null);
  assert.equal(borrowingCostRate(RAY/20n, 10n, 0n), null);
});
