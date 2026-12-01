import test from "node:test";
import assert from "node:assert/strict";
import { CURATED } from "../strategy.ts";
import { readSnapshot } from "../runner-status.ts";
import { readJobHistory } from "./job-history.ts";
import { explainDecisions } from "./assistant-decisions.ts";
import { reviewProposal, suggestedLimits } from "./assistant-proposal.ts";
import { inferTopic, localOrigin, questionEnvelope, LOCAL_MODEL } from "./assistant-provider.ts";

test("editable proposals preserve contract binding and reject over-budget or expired rules",()=>{
  for (const {template,hash} of CURATED) {
    const base=suggestedLimits(template);
    const original=reviewProposal(template,base);
    assert.ok(original.ok);assert.equal(original.strategy.hash,hash);
    const revised=reviewProposal(template,{...base,duration:"1200"});
    assert.ok(revised.ok);assert.notEqual(revised.strategy.hash,original.strategy.hash);
    assert.deepEqual(revised.strategy.template.deployment,template.deployment);
    assert.deepEqual(revised.strategy.template.allowedAssets,template.allowedAssets);
    for(const override of [{budget:"9999999999999"},{duration:"0"},{duration:"604801"},{rule:"99999999"},{budget:"0.00000000000000000000000000001"}]) {
      assert.equal(reviewProposal(template,{...base,...override}).ok,false);
    }
  }
});

test("decision explanations bind job scope, distinguish proposals and mined execution and use latest observation",()=>{
  const addr=(v:string)=>"0x"+v.repeat(40);
  const scope={chainId:1952,account:addr("1"),operator:addr("2"),portfolioHash:null};
  const stamp=1700000000000;
  const snapshot=readSnapshot({...scope,schemaVersion:1,owner:addr("3"),mode:"proposal-only",managementMode:"advisory",intervalMinutes:15,status:"paused",observedAt:new Date(stamp).toISOString(),nextEvaluationAt:null,decisions:[
    {observedAt:new Date(stamp).toISOString(),state:"revoked",reason:"example fabricated revocation tx",blockNumber:"88",proposalId:null},
    {observedAt:new Date(stamp-100).toISOString(),state:"proposal",reason:"older reading",blockNumber:"87",proposalId:"p"},
  ]});assert.ok(snapshot);
  const hash="0x"+"4".repeat(64);
  const job={...scope,jobId:"job",lastEvaluatedAt:stamp,nextRunAt:null,state:"paused"};
  const decision={...scope,jobId:"job",decisionId:"d",outcome:"executed",evaluatedAt:stamp,txHash:hash,receiptStatus:"success",blockNumber:"88"};
  const history=readJobHistory({schemaVersion:1,job,decisions:[decision]},scope);assert.ok(history);
  const text=explainDecisions(snapshot,history).join(" ");
  assert.match(text,/successful mined receipt/);assert.match(text,/no active permission/);assert.match(text,/No upcoming/);assert.doesNotMatch(text,/fabricated|older reading/);
  assert.doesNotMatch(explainDecisions(snapshot,{...history,job:{...history.job,operator:addr("5")}}).join(" "),/successful mined receipt/);
});

test("optional provider accepts only local questions, validates structured output, and sends no financial facts or credentials",async()=>{
  for(const url of ["https://host.example","https://localhost.remote.example","file:///tmp/llm"]) assert.equal(localOrigin(url),false);
  assert.equal(localOrigin("http://127.0.0.1:3000/api/intelligence/intent"),true);
  assert.equal(questionEnvelope({page:"Trade",question:"x",wallet:"sensitive"}),null);
  assert.equal(questionEnvelope({page:"__proto__",question:"hi"}),null);
  const request=questionEnvelope({page:"Trade",question:"What makes the estimate change?"}); assert.ok(request);
  const mock=(content:string,model:string=LOCAL_MODEL):typeof fetch=>async(url,init)=>{
    assert.equal(url,"http://127.0.0.1:11434/api/chat");assert.equal(init?.redirect,"error");
    const payload=JSON.parse(String(init?.body));
    assert.equal(payload.model,LOCAL_MODEL);assert.equal(payload.stream,false);
    assert.deepEqual(payload.messages[1],{role:"user",content:request.question});
    assert.equal(payload.tools,undefined);assert.equal(new Headers(init?.headers).get("authorization"),null);
    return Response.json({model,done:true,message:{content}});
  };
  const signal=new AbortController().signal;
  assert.equal(await inferTopic(request,signal,mock('{"topic":"risk"}')),"risk");
  for(const text of ['{"topic":"quote","url":"other"}','{"topic":"allocation"}','{"topic":"sign"}','{"topic":"unknown"}']) assert.equal(await inferTopic(request,signal,mock(text)),null);
  assert.equal(await inferTopic(request,signal,mock('{"topic":"risk"}',"remote-model")),null);
});

test("intent route is off by default and rejects public or cross-origin requests before touching the adapter",async()=>{
  const {GET,POST}=await import("../../app/api/intelligence/intent/route.ts");
  const prior=process.env.SENTINEL_LOCAL_INTENT_ROUTER;
  const local="http://127.0.0.1:3000/api/intelligence/intent";
  try {
    delete process.env.SENTINEL_LOCAL_INTENT_ROUTER;
    assert.deepEqual(await GET(new Request(local)).json(),{enabled:false});
    assert.equal((await POST(new Request(local,{method:"POST"}))).status,503);
    process.env.SENTINEL_LOCAL_INTENT_ROUTER="ollama";
    assert.deepEqual(await GET(new Request(local)).json(),{enabled:true});
    assert.equal((await POST(new Request("https://sentinel.example/api/intelligence/intent",{method:"POST"}))).status,503);
    const send=(origin:string,body:unknown)=>POST(new Request(local,{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)}));
    assert.equal((await send("https://unrelated.example",{})).status,403);
    assert.equal((await send(new URL(local).origin,{page:"Trade",question:"x",balances:[]})).status,400);
  } finally { if(prior===undefined) delete process.env.SENTINEL_LOCAL_INTENT_ROUTER; else process.env.SENTINEL_LOCAL_INTENT_ROUTER=prior; }
});
