import assert from "node:assert/strict";
import test from "node:test";
import { collateralLimit, liquidationThreshold, maxLtv, observation, projectedLtv, ratePercent, trailingShareChange } from "./market-metrics.ts";

test("the observed vault change and Aave's ray-denominated annual rates are distinct measures", () => {
  const { spark, aave, from, to } = observation;
  assert.ok(Date.parse(to.utc) > Date.parse(from.utc));
  assert.equal(trailingShareChange(spark.fromAssetsRaw, spark.toAssetsRaw), "+0.0509");
  assert.equal(trailingShareChange("2", "1"), "-50");
  assert.equal(trailingShareChange("0", "1"), null);
  assert.equal(ratePercent(aave.liquidityRateRay), "2.74");
  assert.equal(ratePercent(aave.variableBorrowRateRay), "3.9");
});

test("capacity uses the chosen collateral's decimals, pinned price and base LTV and rounds down", () => {
  const [eth, btc] = observation.aave.collaterals;
  assert.ok(eth && btc);
  assert.equal(maxLtv(eth.configuration), 7000n);
  assert.equal(liquidationThreshold(eth.configuration), 7500n);
  assert.equal(collateralLimit(10n ** 18n, eth), 1_198_213_740n);
  assert.equal(collateralLimit(10n ** 8n, btc), 42_852_474_471n);
  assert.equal(collateralLimit(1n, eth), 0n);
  assert.equal(projectedLtv(1_198_213_740n, 10n ** 18n, eth), 7_000n);
  assert.equal(projectedLtv(1_198_213_741n, 10n ** 18n, eth), 7_001n);
  assert.equal(projectedLtv(10n, 0n, eth), null);
  assert.equal(collateralLimit(-1n, eth), null);
  assert.equal(collateralLimit(1n, { ...btc, price: "0" }), null);
});
