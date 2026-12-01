import test from "node:test";
import assert from "node:assert/strict";
import { allocationAnalytics,walletSnapshot,type AllocationSnapshot } from "./analytics.ts";
import type { OkxPortfolioView } from "../okx-portfolio.ts";
const at = "2026-12-01T10:00:00.000Z";
const view: OkxPortfolioView = {credentials:"present",networks:[{chainIndex:"196",address:"0x"+"cd".repeat(20),status:"ok",reason:null,observedAt:at,walletUsd:"30",tokens:[{tokenAddress:"0x"+"ab".repeat(20),symbol:"USDC",balance:"30",priceUsd:"1",rawBalance:null,isNative:false}]}]};

test("actual capital comes only from a successfully priced X Layer observation",() => {
  const snapshot = walletSnapshot(view,Date.parse(at));
  assert.ok(snapshot);
  assert.equal(allocationAnalytics(snapshot,null).total,30n*10n**18n);
  assert.equal(snapshot.debtUsd,null);
  assert.equal(walletSnapshot({...view,networks:[{...view.networks[0]!,tokens:[{...view.networks[0]!.tokens[0]!,priceUsd:null}]}]},Date.parse(at)),null);
  assert.equal(walletSnapshot(view,Date.parse(at)-1),null);
  assert.equal(walletSnapshot(view,Date.parse(at)+301_000)?.stale,true);
});
test("drift compares complete, fresh same-scope targets, includes absent targets and keeps weights reconciled",() => {
  const snap: AllocationSnapshot = {chain:196,scope:"test",observedAt:at,stale:false,debtUsd:null,holdings:["a","b","c"].map(id=>({id,label:id,usd:1n}))};
  const targets = [{id:"a",label:"a",bps:7500},{id:"d",label:"d",bps:2500}];
  const result = allocationAnalytics(snap,targets);
  assert.equal(result.rows.reduce((sum,r)=>sum+r.weightBps,0),10000);
  assert.equal(result.rows.reduce((sum,r)=>sum+r.driftBps!,0),0);
  assert.equal(result.rows.find(row=>row.id==="d")?.driftBps,-2500);
  assert.equal(allocationAnalytics({...snap,stale:true},targets).comparable,false);
  assert.equal(allocationAnalytics({...snap,holdings:[]},targets).comparable,false);
  assert.equal(allocationAnalytics(snap,[targets[1]!]).comparable,false);
});
test("testnet accounting separates gross assets, outstanding debt, stale prices and missing feeds",async () => {
  const {accountSnapshot} = await import("./analytics.ts");
  const {ok,unavailable} = await import("../maybe.ts");
  const collateral = {symbol:"mCOL",decimals:6,address:ok("0x"+"ab".repeat(20)),name:"Collateral",mock:true};
  const debt = {...collateral,symbol:"mUSD",address:ok("0x"+"cd".repeat(20))};
  const price = (usdE18:bigint,fresh:boolean) => ok({usdE18,fresh,updatedAt:at,feed:"testnet oracle"});
  const market = {id:"m1",collateral:{token:collateral,price:price(2n*10n**18n,true)},debt:{token:debt,price:price(10n**18n,false)}};
  const account = {marketId:"m1",position:{collateralSupplied:75_000_000n,idleCollateral:25_000_000n,idleDebtAsset:8_000_000n,lent:2_000_000n,debt:30_000_000n}};
  type Market = Parameters<typeof accountSnapshot>[1][number];
  type Account = Parameters<typeof accountSnapshot>[0][number];
  const snapshot = accountSnapshot([account as Account],[market as Market]);
  assert.ok(snapshot);
  const metrics = allocationAnalytics(snapshot,null);
  assert.equal(metrics.total,210n*10n**18n);
  assert.equal(metrics.net,180n*10n**18n);
  assert.equal(snapshot.stale,true);
  assert.equal(accountSnapshot([account as Account],[]),null);
  assert.equal(accountSnapshot([account as Account],[{...market,debt:{...market.debt,price:unavailable("no oracle")}} as Market]),null);
});
