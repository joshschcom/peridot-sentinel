import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRunner } from './runner.mjs';
import { demoScope } from './chain.mjs';
import { recordedDemo } from './recorded.mjs';

// Synthetic eligible response. The separate public observation test uses actual ABI return bytes.
const START = Date.UTC(2026,11,1);
const SCOPE = {...demoScope, intervalMinutes:5};
const eligible = async () => ({state:'proposal',reason:'Successful simulated test repayment',blockNumber:'123',
  blockHash:'0x'+'1'.repeat(64), asset:'0x'+'1'.repeat(40),controller:'0x'+'2'.repeat(40),
  accountPolicy:'0x'+'3'.repeat(64),marketPolicy:'0x'+'4'.repeat(64),triggerBps:4500,
  expiresAtSeconds:String(START/1000+86400),opMask:8,remainingRaw:'2000000',amountRaw:'1500000'});
function setup(t, path=':memory:') {
  let now=START;
  const store=openRunner(path,()=>now);
  t.after(()=>store.close());
  return {store,advance:ms=>{now+=ms;}};
}

test('recorded testnet: factory round trip, depleted grant cannot produce a proposal',async t=>{
  const {observation} = await recordedDemo();
  assert.equal(observation.state,'no-action');
  assert.equal(observation.remainingRaw,'0');
  assert.equal(observation.blockNumber,'47671558');
  const {store}=setup(t);
  await store.enroll(SCOPE,async()=>observation);
  await store.tick(async()=>observation);
  assert.equal(store.health().pendingProposals,0);
  assert.equal(store.snapshot(SCOPE.account).decisions[0].reason,'Repayment grant has no remaining budget');
});

test('restart and two concurrent workers retain a single proposal; human review revalidates without signing',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'sentinel-runner-')), file=join(dir,'runner.sqlite');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let now=START;
  const first=openRunner(file,()=>now);
  await first.enroll(SCOPE,eligible);
  await first.tick(eligible);
  const id=first.snapshot(SCOPE.account).decisions[0].proposalId;
  assert.ok(id);
  first.close();
  const a=openRunner(file,()=>now), b=openRunner(file,()=>now);
  try {
    assert.equal(a.health().pendingProposals,1);
    assert.equal(a.proposal(id).observation.amountRaw,'1500000');
    now+=300_000;
    await Promise.all([a.tick(eligible),b.tick(eligible)]);
    const snapshot=a.snapshot(SCOPE.account);
    assert.equal(snapshot.decisions.length,2);
    assert.equal(snapshot.decisions[0].state,'no-action');
    assert.equal(snapshot.decisions[0].proposalId,id);
    assert.equal((await a.review(id,eligible)).state,'reviewed');
    await assert.rejects(b.review(id,eligible));
    now+=300_000; await a.tick(eligible);
    assert.equal(a.snapshot(SCOPE.account).decisions[0].reason,'Unchanged opportunity already reviewed');
    assert.equal(a.health().pendingProposals,0);
  } finally { a.close(); b.close(); }
});

test('pause during an in-flight read prevents it recording a proposal; resume verifies owner',async t=>{
  const {store}=setup(t);
  await store.enroll(SCOPE,eligible);
  let deliver;
  const tick=store.tick(()=>new Promise(resolve=>{deliver=resolve;}));
  await store.setStatus(SCOPE.account,'paused',eligible);
  deliver(await eligible()); await tick;
  assert.deepEqual(store.snapshot(SCOPE.account).decisions,[]);
  await assert.rejects(store.setStatus(SCOPE.account,'monitoring',async()=>{throw Error('Owner mismatch');}));
  assert.equal(store.snapshot(SCOPE.account).status,'paused');
  await store.setStatus(SCOPE.account,'monitoring',eligible);
  await store.tick(eligible);
  const { proposalId }=store.snapshot(SCOPE.account).decisions[0];
  await store.setStatus(SCOPE.account,'stopped',eligible);
  assert.equal(store.proposal(proposalId).state,'withdrawn');
  await assert.rejects(store.setStatus(SCOPE.account,'monitoring',eligible));
});

test('expired, revoked, changed policy and RPC failures prevent stale reviews',async t=>{
  const {store,advance}=setup(t);
  await store.enroll(SCOPE,eligible);
  await store.tick(eligible);
  let id=store.snapshot(SCOPE.account).decisions[0].proposalId;
  await assert.rejects(store.review(id,async()=>({...await eligible(),marketPolicy:'new policy'})));
  assert.equal(store.proposal(id).state,'withdrawn');
  for(const state of ['revoked','expired']) {
    advance(300_000);await store.tick(eligible);
    id=store.snapshot(SCOPE.account).decisions[0].proposalId;
    advance(300_000);await store.tick(async()=>({state,reason:state,blockNumber:'124'}));
    assert.equal(store.proposal(id).state,'withdrawn');
    assert.equal(store.snapshot(SCOPE.account).decisions[0].state,state);
  }
  advance(300_000);await store.tick(async()=>{throw Error('RPC failure');});
  assert.equal(store.snapshot(SCOPE.account).decisions[0].state,'unavailable');
  assert.equal(store.health().pendingProposals,0);
});

test('advisory never creates proposals; enrollment requires an observable valid owner and testnet-only settings',async t=>{
  const {store}=setup(t);
  await assert.rejects(store.enroll(SCOPE,async()=>{throw Error('Unregistered owner');}));
  assert.equal(store.health().enrolled,0);
  await assert.rejects(store.enroll({...SCOPE,mode:'bounded-independent'},eligible));
  await assert.rejects(store.enroll({...SCOPE,operator:SCOPE.owner},eligible));
  await store.enroll({...SCOPE,mode:'advisory'},eligible);
  await store.tick(eligible);
  assert.equal(store.health().pendingProposals,0);
  assert.equal(store.snapshot(SCOPE.account).decisions[0].state,'no-action');
  assert.ok(!JSON.stringify(store.health()).includes(SCOPE.owner.toLowerCase()));
});

test('historical testnet block: actual 50.01% LTV triggers a two-unit mock debt repayment proposal',async()=>{
  const {observation,historicalProposal} = await recordedDemo(true);
  assert.equal(observation.blockNumber,'47246635');
  assert.equal(observation.ltvBps,'5001');
  assert.equal(observation.triggerBps,4500);
  assert.equal(observation.amountRaw,'2000000');
  assert.equal(historicalProposal.state,'pending');
});

test('abandoned lease recovers after timeout, late worker cannot append a duplicate',async t=>{
  const {store,advance}=setup(t);
  await store.enroll(SCOPE,eligible);
  let deliver;
  const late=store.tick(()=>new Promise(resolve=>{deliver=resolve;}));
  advance(120_001);
  await store.tick(eligible);
  deliver(await eligible()); await late;
  const decisions=store.snapshot(SCOPE.account).decisions;
  assert.equal(decisions.length,1);
  assert.equal(store.health().pendingProposals,1);
});

test('public HTTP handler exposes only aggregate state and rejects remote enrollment by default',async t=>{
  const {store}=setup(t);
  const {createConfiguredRunnerServer}=await import('./server.mjs');
  const server=await createConfiguredRunnerServer(store,{});
  const run = async (method,url,app=server) => {
    const response={status:200,setHeader(){},writeHead(s){this.status=s;},end(text){this.payload=JSON.parse(text);}};
    await app.listeners('request')[0]({method,url},response);
    return response;
  };
  assert.deepEqual((await run('GET','/v1/status')).payload,store.health());
  assert.equal((await run('POST','/v1/control')).status,404);
  assert.equal((await run('GET','/v1/decisions')).status,404);
  assert.equal((await run('POST','/v1/status')).status,404);
  const enabled=await createConfiguredRunnerServer(store,{SENTINEL_RUNNER_WEB_CONTROL:'1'});
  assert.equal((await run('GET','/v1/control',enabled)).status,405);
  assert.equal((await run('GET','/v1/control/other',enabled)).status,404);
});
