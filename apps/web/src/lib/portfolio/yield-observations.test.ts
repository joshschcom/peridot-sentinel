import assert from "node:assert/strict";
import test from "node:test";
import type { PublicClient } from "viem";
import recorded from "./aave-yield-observation.json" with { type: "json" };
import sparkRecorded from "./spark-yield-observation.json" with { type: "json" };
import { matchesSpark, readSparkYieldAtHead, sparkForwardRates } from "./spark-yield.ts";
import { RAY } from "./yield.ts";
import { emptyDraft } from "./plan.ts";
import { formatYieldRate, getPortfolioYieldEstimate, getPortfolioYieldPreview, readAaveYieldAtHead, yieldFreshness, YIELD_MAX_AGE_MS, type AaveYieldObservation, type YieldProvider } from "./yield-observations.ts";

const time = Date.parse(recorded.observedAt);
const USDC = "xlayer-196:usdc";
const one = (assetId: string, provider?: YieldProvider) => ({environment:"mainnet" as const, allocations:[{assetId, weightBps:10_000, provider}]});
const recordedQuote: AaveYieldObservation = {...recorded, chainId:196, supplyAprRay:BigInt(recorded.supplyAprRay), borrowAprRay:BigInt(recorded.borrowAprRay)};

test("real two-RPC Aave USDC supply quote is annual simple ray APR and expires at the block clock", () => {
  const x = getPortfolioYieldEstimate(one(USDC,"aave"),time + YIELD_MAX_AGE_MS);
  assert.equal(x.weightedGrossAprRay,25147789367244468275955329n);
  assert.equal(x.rows[0]?.protocol,"Aave V3");
  assert.equal(x.rows[0]?.venueAddress,recorded.venueAddress);
  assert.equal(x.rows[0]?.blockNumber,recorded.blockNumber);
  assert.equal(formatYieldRate(x.weightedGrossAprRay),"2.5148%");
  const stale = getPortfolioYieldEstimate(one(USDC,"aave"), time+YIELD_MAX_AGE_MS+1);
  assert.equal(stale.rows[0]?.freshness,"stale");
  assert.equal(stale.coveredWeightBps,0);
  assert.equal(stale.weightedGrossAprRay,null);
  assert.equal(yieldFreshness(recorded.observedAt,time-1),"unavailable");
});

test("recorded Spark share growth is a dated historical return, including when its endpoints were just observed", () => {
  const start = BigInt("1006546901573"), end = BigInt("1007060049837");
  for (const [assetId, provider] of [[USDC,"spark"],["xlayer-196:spusdc","hold"],["xlayer-196:spusdc",undefined]] as const) {
    const x = getPortfolioYieldEstimate(one(assetId,provider),Date.parse("2026-12-01T13:19:38Z"));
    assert.equal(x.rows[0]?.rateType,"trailing-return");
    assert.equal(x.rows[0]?.rateRay,(end-start)*10n**27n/start);
    assert.equal(x.rows[0]?.periodStart,"2026-11-26T13:36:49.000Z");
    assert.equal(x.rows[0]?.freshness,"fresh");
    assert.equal(x.grossApyRay,null);
    assert.equal(x.coveredWeightBps,0);
  }
});

test("foreign chain, unselected, mock and mismatched product identities do not gain venue APR", () => {
  for (const [assetId,provider] of [["xlayer-1952:musdc","aave"],["ethereum-1:eth","aave"],["xlayer-196:spusdc","aave"],[USDC,undefined],["rwa:tokenized-tbill","hold"],["unknown","hold"]] as const)
    assert.equal(getPortfolioYieldEstimate(one(assetId,provider),time).coveredWeightBps,0);
  for (const assetId of [USDC,"xlayer-1952:musdc","xlayer-196:spusdc"])
    assert.equal(getPortfolioYieldEstimate({...one(assetId,"aave"),environment:"testnet"},time).rows[0]?.rateRay,null);
  for (const assetId of [USDC,"xlayer-196:wokb","bitcoin:btc","ethereum-1:eth","solana:sol","fiat:eur"])
    assert.equal(getPortfolioYieldEstimate(one(assetId,"hold"),time).weightedGrossAprRay,0n);
});

test("new quotes must preserve all fixed bindings and their own block time", () => {
  const good = {...recordedQuote,source:"https://rpc.xlayer.tech",supplyAprRay:1n,observedAt:new Date(time+1000).toISOString()};
  assert.equal(getPortfolioYieldEstimate(one(USDC,"aave"),time+1000,good).weightedGrossAprRay,1n);
  for (const overrides of [{source:"https://example.invalid"}, {aToken:recorded.assetAddress},{assetAddress:recorded.variableDebtToken},{venueAddress:recorded.aToken},
    {variableDebtToken:recorded.venueAddress},{supplyAprRay:-1n},{blockHash:"broken"},{reserveUpdatedAt:"invalid"},
    {observedAt:new Date(time+3000).toISOString()}])
    assert.equal(getPortfolioYieldEstimate(one(USDC,"aave"),time+1000,{...good,...overrides}).weightedGrossAprRay,null);
});

test("draft resolves only configured mainnet lending/vault references and includes its priced reserve", () => {
  const draft = emptyDraft("mainnet");
  draft.allocations = [{assetId:USDC,weightBps:7500,strategy:{choice:"planned",category:"lending"}}];
  draft.reserveBps = 2500; draft.targetAmount = "1000";
  const x = getPortfolioYieldPreview(draft,time);
  assert.equal(x.coveredWeightBps,10_000);
  assert.equal(x.weightedGrossAprRay,recordedQuote.supplyAprRay*3n/4n);
  assert.ok(x.grossAnnualCents! > 0n);
  assert.equal(x.netAnnualCents,null);
  assert.equal(getPortfolioYieldPreview({...draft,environment:"testnet"},time).grossAnnualCents,null);
  const collision = getPortfolioYieldEstimate({environment:"mainnet",allocations:[{assetId:"unallocated-reserve",weightBps:5000,provider:"hold"}],reserveBps:5000},time);
  assert.equal(collision.coveredWeightBps,0);
});

test("live reader on a foreign chain refuses to inspect contracts", async () => {
  const fake = { getChainId:async()=>1952,getBlock:async()=>({hash:recorded.blockHash,number:1n}) } as unknown as PublicClient;
  await assert.rejects(readAaveYieldAtHead(fake,"fixture"),/mainnet/);
});

test("verified Spark VSR yields a forward APY with its observed history kept separate", () => {
  const quote = {...sparkRecorded, vsr: BigInt(sparkRecorded.vsr), minVsr: BigInt(sparkRecorded.minVsr), maxVsr: BigInt(sparkRecorded.maxVsr)};
  const now = Date.parse(quote.observedAt);
  const x = getPortfolioYieldEstimate(one("xlayer-196:spusdc","hold"),now);
  const row = x.rows[0]!;
  assert.equal(row.rateType,"vault-apy");
  assert.equal(row.rateRay,37999999999999999978462800n);
  assert.equal(row.aprRay,37295784765750668510160000n);
  assert.equal(row.monthlyEquivalentRay,3112816845733042197330582n);
  assert.equal(row.trailingReturn?.periodStart,"2026-11-26T13:36:49.000Z");
  assert.equal(row.trailingReturn?.observedAt,"2026-12-01T13:19:37.000Z");
  assert.equal(formatYieldRate(x.grossApyRay),"3.8%");
  assert.equal(x.grossApyRay,row.rateRay);
  assert.equal(x.monthlyGrossRateRay,row.monthlyEquivalentRay);
  assert.equal(x.weightedGrossAprRay,row.aprRay);
  assert.equal(x.coveredWeightBps,10_000);
  assert.deepEqual(sparkForwardRates(RAY),{aprRay:0n,rateRay:0n,monthlyEquivalentRay:0n});
  assert.equal(getPortfolioYieldEstimate(one(USDC,"spark"),now+YIELD_MAX_AGE_MS+1).grossApyRay,null);
  assert.equal(getPortfolioYieldEstimate(one(USDC,"spark"),now,undefined,null).rows[0]?.rateType,"trailing-return");
  assert.equal(getPortfolioYieldEstimate(one(USDC,"spark"),now,undefined,null).grossApyRay,null);
  for (const change of [{vsr:RAY-1n},{vsr:quote.maxVsr+1n},{maxVsr:2n*RAY},{chainId:1952},{venueAddress:quote.assetAddress},{implementation:quote.assetAddress},{assetAddress:quote.venueAddress}]) {
    assert.equal(matchesSpark({...quote,...change}),false);
    assert.equal(getPortfolioYieldEstimate(one(USDC,"spark"),now,undefined,{...quote,source:"https://rpc.xlayer.tech",...change}).weightedGrossAprRay,null);
  }
  assert.throws(()=>sparkForwardRates(2n*RAY));
});
test("Aave and Spark maintain their native compounding assumptions in a mixed portfolio", () => {
  const now = Date.parse(sparkRecorded.observedAt);
  const mixed = getPortfolioYieldEstimate({environment:"mainnet", allocations:[{assetId:USDC,weightBps:6000,provider:"aave"},
    {assetId:"xlayer-196:spusdc",weightBps:4000,provider:"hold"}]},now);
  const a = getPortfolioYieldEstimate(one(USDC,"aave"),now), s = getPortfolioYieldEstimate(one(USDC,"spark"),now);
  assert.equal(mixed.coveredWeightBps,10_000);
  assert.equal(mixed.rows[0]?.borrowAprRay,BigInt(recorded.borrowAprRay));
  assert.equal(mixed.costs.borrowingRay,null);
  assert.equal(mixed.netAnnualRateRay,null);
  assert.ok(mixed.grossApyRay! >= (6n*a.grossApyRay!+4n*s.grossApyRay!)/10n);
  assert.ok(mixed.grossApyRay! <= (6n*a.grossApyRay!+4n*s.grossApyRay!)/10n+1n);
  assert.equal(getPortfolioYieldEstimate(one(USDC,"aave"),now,null).weightedGrossAprRay,null);
});
test("Spark refuses the wrong chain before reading a vault", async () => {
  const fake={getChainId:async()=>1952,getBlock:async()=>({hash:sparkRecorded.blockHash,number:1n})} as unknown as PublicClient;
  await assert.rejects(readSparkYieldAtHead(fake,"fixture"),/mainnet/);
});
