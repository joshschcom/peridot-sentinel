import { test } from "node:test";
import assert from "node:assert/strict";
import { QueryClient, QueryObserver, type QueryKey } from "@tanstack/react-query";
import { localAssistant, assistantPage } from "./assistant.ts";
import { readAssistantContext, type PageReads } from "./assistant-context.ts";
import { emptyDraft, serialiseDraft } from "../portfolio/plan.ts";

const address="0x1111111111111111111111111111111111111111";
function inputs(values: Partial<PageReads>={}): PageReads {
  return {page:"Portfolio",pathname:"/portfolio",template:null,step:null,network:"mainnet",wallet:{status:"disconnected"},
    draftText:null,cache:new QueryClient(),accountSource:"chain",marketSource:"chain",okxSource:"route",now:Date.parse("2026-12-01T14:00:00Z"),...values};
}
function observe<T>(cache:QueryClient,key:QueryKey,value:T) {
  cache.setQueryData(key,value);
  return new QueryObserver(cache,{queryKey:key,enabled:false}).subscribe(()=>{});
}
test("assistant exposes requested read pages and ignores unrelated routes",()=>{
  assert.equal(assistantPage("/portfolio/create",""),"Portfolio Builder");
  assert.equal(assistantPage("/markets/0x123","borrow"),"Borrow");
  assert.equal(assistantPage("/discover/debt-protection-v1",null),"Strategy");
  assert.equal(assistantPage("/docs",null),null);
});
test("local answers use saved weights and actual Builder URL step without inferring funded balances",async()=>{
  const draft=emptyDraft("testnet");draft.allocations=[{assetId:"xlayer-1952:mcol",weightBps:8500,strategy:{choice:"hold"}}];draft.reserveBps=1500;draft.targetAmount="200";
  const ctx=readAssistantContext(inputs({page:"Portfolio Builder",pathname:"/portfolio/create",step:"3",draftText:serialiseDraft(draft)}));
  const answer=await localAssistant.answer(ctx,"Review my allocations");
  assert.match(answer.lines.join(" "),/mCOL 85%.*15%/);assert.match(answer.lines.join(" "),/200/);
  assert.match((await localAssistant.answer(ctx,"overview")).title,/Step 3/);
  assert.doesNotMatch((await localAssistant.answer(ctx,"Buy crypto for me")).lines.join(" "),/mCOL 85%/);
});
test("the testnet and mainnet markets use independent sources; stale and absent quotes stay explicit",async()=>{
  const eth=readAssistantContext(inputs({page:"Borrow",pathname:"/markets"}));
  assert.match((await localAssistant.answer(eth,"markets")).lines.join(" "),/recorded X Layer block 77362141/i);
  const testnet=readAssistantContext(inputs({page:"Earn",pathname:"/markets",network:"testnet"}));
  assert.match((await localAssistant.answer(testnet,"markets")).lines.join(" "),/No current market read/);
  const input=inputs({page:"Trade",pathname:"/trade"});const key=["mainnet-rate","WOKB","1",null];
  input.cache.setQueryData(key,{status:"ok",observedAt:"2026-01-01T00:00:00Z",amountIn:"1 WOKB",amountOut:"7 USDC"});
  assert.match((await localAssistant.answer(readAssistantContext(input),"quote")).lines.join(" "),/no successful quote/i);
  const release=observe(input.cache,key,input.cache.getQueryData(key));
  assert.match((await localAssistant.answer(readAssistantContext(input),"quote")).lines.join(" "),/7 USDC.*stale/);
  release();input.cache.clear();
});
test("portfolio answers exclude other wallet observations and never claim an unavailable balance is zero",async()=>{
  const req=inputs({wallet:{status:"connected",address,chainId:196,connectorName:"test"},walletRead:{chainIndex:"196",address:"0x2222222222222222222222222222222222222222",status:"ok",tokens:[],walletUsd:"9999",observedAt:null,reason:null}});
  const read=async()=> (await localAssistant.answer(readAssistantContext(req),"overview")).lines.join(" ");
  assert.doesNotMatch(await read(),/9999/);assert.match(await read(),/request a current/);
  req.walletRead={...req.walletRead!,address,status:"unavailable"};
  assert.match(await read(),/lookup returned unavailable/);
});
test("strategy limits come from matching curated template; missing feeds, unknown questions and canceled requests fail closed",async()=>{
  const ctx=readAssistantContext(inputs({page:"Strategy",pathname:"/discover/debt-protection-v1"}));
  const result=await localAssistant.answer(ctx,"permissions");assert.match(result.lines.join(" "),/Cumulative allowance: 2 mUSD/);
  assert.doesNotMatch(result.lines.join(" "),/Per operation:/);
  const unknown=await localAssistant.answer(ctx,"weather tomorrow");assert.equal(unknown.title,"Ask about this page");
  await assert.rejects(localAssistant.answer(ctx,"permissions",AbortSignal.abort()));
  const feedContext=readAssistantContext(inputs({page:"Discover",pathname:"/discover/opportunities"}));
  assert.match((await localAssistant.answer(feedContext,"discovery")).lines.join(" "),/curated templates/);
});

test("product detail answers use its own risk, handoff and release status",async()=>{
  for (const [slug,expected,action] of [
    ["everyday-savings","Spark","/portfolio/create?step=2&product=everyday-savings"],
    ["alpha-hunter","market","/discover/opportunities"],
    ["monthly-investor","roadmap","/discover/monthly-investor"],
  ]) {
    const context=readAssistantContext(inputs({page:"Strategy",pathname:"/discover/"+slug}));
    const overview=await localAssistant.answer(context,"overview");
    assert.match(overview.lines.join(" "),new RegExp(expected!,"i"));
    assert.equal(overview.sources[0]?.href,action);
    const risk=await localAssistant.answer(context,"risk");
    assert.equal(risk.sources[0]?.href,"/discover/"+slug);
  }
});
