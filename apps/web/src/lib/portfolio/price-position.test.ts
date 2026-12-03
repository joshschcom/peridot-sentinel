import assert from "node:assert/strict";
import test from "node:test";
import { plannedRuleReservations, positionAmounts, type PricePositionObservation } from "./price-position.ts";
import type { PriceRule } from "../../../../../packages/strategy-sdk/price-rules.ts";
const scope = { owner: "0x0000000000000000000000000000000000000001", account: "0x0000000000000000000000000000000000000002", asset:"0x0000000000000000000000000000000000000003", chainId: 196 } as const;
const observation: PricePositionObservation = {...scope, coverage:"complete", totalUnits:"300000000000000000001", reservedLiquidUnits:"75000000000000000000", investedUnits:"200000000000000000000", blockHash:"0x"+"1".repeat(64), blockNumber:"123", observedAt:"2026-12-03T12:00:00Z", source:"test fixture"};
const now = Date.parse(observation.observedAt);
test("availability uses disjoint commitments, exact base units and complete current owner/account scope",()=>{
  assert.equal(positionAmounts(scope,observation,now)?.available,25000000000000000001n);
  for(const partial of [{coverage:"partial"},{account:scope.owner},{owner:scope.asset},{chainId:1952},{asset:scope.account},{reservedLiquidUnits:observation.totalUnits},{investedUnits:"-1"},{totalUnits:"0x1"}]) {
    assert.equal(positionAmounts(scope,{...observation,...partial} as PricePositionObservation,now),null);
  }
  assert.equal(positionAmounts(scope,observation,now+300001),null);
  assert.equal(positionAmounts(scope,observation,now-1),null);
  assert.equal(positionAmounts(scope,null,now),null);
});
test("linked triggers count a single reservation and position percentages stay separate from token quantities",()=>{
  const sizes:PriceRule["size"][]=[{unit:"percent",value:"12.35"},{unit:"quantity",value:"0.000000000000000001",plannedPositionUnits:"1"},{unit:"percent",value:"0.15"}];
  const rules=sizes.map((size,i)=>({id:String(i),kind:"oco",assetId:"asset",size}) as PriceRule);
  assert.deepEqual(plannedRuleReservations(rules),[{assetId:"asset",percent:"12.5",quantity:"0.000000000000000001"}]);
});
