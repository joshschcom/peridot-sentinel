import test from "node:test";
import assert from "node:assert/strict";
import { ALL_CONSUMER_STRATEGIES, CONSUMER_STRATEGIES, UPCOMING_STRATEGIES, catalogueGroups, consumerStrategy, productAction, productStatus } from "./consumer-strategies.ts";
import { CURATED, parseStrategy } from "./strategy.ts";
import { PORTFOLIO_CAPABILITIES } from "../../../../packages/strategy-sdk/portfolio.ts";

test("each of the eight products and six roadmap entries has a unique detail URL and an explicit review",()=>{
  assert.equal(CONSUMER_STRATEGIES.length,8);
  assert.equal(UPCOMING_STRATEGIES.length,6);
  assert.equal(new Set(ALL_CONSUMER_STRATEGIES.map(row=>row.slug)).size,14);
  for(const product of ALL_CONSUMER_STRATEGIES) {
    assert.match(product.slug,/^[a-z]+(?:-[a-z]+)*$/);
    assert.equal(consumerStrategy(product.slug),product);
    for(const text of [product.mechanics,product.risk,product.fees]) assert.ok(text.length>20);
  }
  for(const val of [null,"__proto__","not-a-product","debt-protection-v1"]) assert.equal(consumerStrategy(val),undefined);
});
test("Builder adoption, data reads and local editing lead only to the appropriate reviewed surface",()=>{
  const planSlugs=["everyday-savings","passive-income","balanced-portfolio","stay-balanced","debt-protection"];
  for(const slug of planSlugs) assert.deepEqual(productAction(consumerStrategy(slug)!),{href:`/portfolio/create?step=2&product=${slug}`,label:"Use in my plan"});
  assert.equal(productAction(consumerStrategy("alpha-hunter")!)?.href,"/discover/opportunities");
  assert.equal(productAction(consumerStrategy("smart-yield")!)?.href,"/markets?env=mainnet");
  assert.equal(productAction(consumerStrategy("custom-strategy")!)?.href,"/studio/strategies");
  for(const upcoming of UPCOMING_STRATEGIES) {assert.equal(productAction(upcoming),null);assert.equal(productStatus(upcoming),"Coming soon");}
});
test("product planning metadata uses SDK assets and categories and leaves both pinned testnet profiles intact",()=>{
  const assets=new Set(PORTFOLIO_CAPABILITIES.assets.map(row=>row.id));
  const categories=new Set(PORTFOLIO_CAPABILITIES.strategyCategories.map(row=>row.id));
  for(const product of ALL_CONSUMER_STRATEGIES) {
    for(const id of product.assetIds ?? []) assert.ok(assets.has(id));
    if(product.categoryId) assert.ok(categories.has(product.categoryId));
  }
  assert.equal(consumerStrategy("debt-protection")?.profile,"debt-protection-v1");
  assert.deepEqual(CURATED.map(row=>row.template.profile).sort(),["debt-protection-v1","restricted-swap-v2"]);
  for(const entry of CURATED) {
    const parsed=parseStrategy(entry.canonical);
    assert.ok(parsed.ok); assert.equal(parsed.strategy.hash,entry.hash);
  }
});

test("the selected network determines the primary venue list and other-network previews",()=>{
  for (const network of ["mainnet","testnet"] as const) {
    const groups=catalogueGroups(network);
    const all=Object.values(groups).flat();
    assert.equal(new Set(all.map(p=>p.slug)).size,CONSUMER_STRATEGIES.length);
    assert.ok(groups.otherNetwork.every(p=>p.network!=="both" && p.network!==network));
    assert.deepEqual(groups.research.map(p=>p.slug),["alpha-hunter"]);
    assert.ok(groups.plans.every(p=>["workshop","builder"].includes(p.destination)));
    assert.deepEqual(groups.venues.map(p=>p.slug),network==="mainnet"?["everyday-savings","passive-income","smart-yield"]:[]);
  }
});
