import assert from 'node:assert/strict'
import test from 'node:test'
import {analyzeAllocationDrift} from './allocation.mjs'
import {handle} from './research-server.mjs'

const now = Date.UTC(2026,11,1)
const a={chain:'196',address:'0x'+'ab'.repeat(20)}, b={chain:'1',address:a.address}, c={chain:'196',address:'0x'+'ef'.repeat(20)}
const input={source:'manual',observedAt:new Date(now).toISOString(),thresholdBps:500,
  targets:[{...a,targetBps:6000},{...b,targetBps:4000}],holdings:[{...a,valueUsd:'69.999999999999999999'},{...b,valueUsd:'20'},{...c,valueUsd:'10.000000000000000001'}]}

test('drift compares exact cross-chain scoped USD holdings including untargeted positions',async()=>{
  const {structuredContent:{result}} = await handle('analyze_allocation_drift',input,{now:()=>now,fetch:()=>assert.fail('offline calculation')})
  assert.equal(result.source,'caller-supplied');assert.equal(result.sourceType,'manual');assert.equal(result.status,'ok')
  assert.deepEqual(result.items.map(x=>[x.targetBps,x.actualBps,x.driftBps]),[[6000,7000,1000],[0,1000,1000],[4000,2000,-2000]])
  assert.ok(result.items.every(x=>x.outsideThreshold))
})

test('largest remainder displays exactly 10000 bps while threshold comparison uses original precision',()=>{
  const equal={...input,targets:[{...a,targetBps:3334},{...b,targetBps:3333},{...c,targetBps:3333}],holdings:[a,b,c].map(x=>({...x,valueUsd:'1'})),thresholdBps:1}
  const result=analyzeAllocationDrift(equal,now)
  assert.equal(result.items.reduce((sum,x)=>sum+x.actualBps,0),10000)
  assert.ok(result.items.every(x=>!x.outsideThreshold))
  assert.deepEqual(result,analyzeAllocationDrift({...equal,holdings:equal.holdings.toReversed()},now))
})

test('stale, zero and missing targets produce no opportunity calculation',()=>{
  for (const [result,reason] of [
    [analyzeAllocationDrift(input,now+300001),'holdings-observation-expired'],
    [analyzeAllocationDrift({...input,holdings:[{...a,valueUsd:'0'}]},now),'target-holding-missing'],
    [analyzeAllocationDrift({...input,holdings:[a,b].map(x=>({...x,valueUsd:'0'}))},now),'zero-total-value'],
  ]) {assert.deepEqual(result.items,[]);assert.equal(result.reason,reason)}
})

test('rejects duplicate identities, invalid targets, timestamps, extra fields and imprecise valuations',()=>{
  for(const candidate of [
    {...input,holdings:[input.holdings[0],input.holdings[0]]},
    {...input,targets:[{...a,targetBps:9999}]},
    {...input,observedAt:'2026-02-31T12:00:00Z'},
    {...input,observedAt:new Date(now+1).toISOString()},
    {...input,holdings:[{...a,valueUsd:2}]},{...input,holdings:[{...a,valueUsd:'-1'}]},
    {...input,holdings:[{...a,valueUsd:'1e2'}]}, {...input,trade:true},
  ]) assert.throws(()=>analyzeAllocationDrift(candidate,now))
})
