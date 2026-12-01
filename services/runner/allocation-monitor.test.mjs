import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openAllocationMonitor} from './allocation-monitor.mjs'

test('allocation schedule survives restart, scopes snapshots and commits one decision per due interval',t=>{
  const dir=mkdtempSync(join(tmpdir(),'peridot-allocation-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const db=join(dir,'a.sqlite'),file=join(dir,'snapshot.json')
  let now=Date.UTC(2026,11,1),store=openAllocationMonitor(db,()=>now)
  const a={chain:'196',address:'0x'+'ab'.repeat(20)}, b={chain:'196',address:'0x'+'cd'.repeat(20)}
  const config={thresholdBps:500,targets:[{...a,targetBps:5000},{...b,targetBps:5000}]}
  store.register('scope',config,file,1)
  assert.equal(store.tick().checked,1)
  assert.equal(store.status('scope').history[0].reason,'holdings-file-missing')
  assert.equal(store.tick().checked,0)
  store.close();store=openAllocationMonitor(db,()=>now)
  try {
    const base={schema:'peridot.holdings-snapshot/v1',portfolio:'scope',coverage:'complete',source:'manual',observedAt:new Date(now).toISOString(),
      holdings:[{...a,valueUsd:'75'},{...b,valueUsd:'25'}]}
    function check(data,state,reason){now+=60000;writeFileSync(file,JSON.stringify(data));store.tick()
      const decision=store.status('scope').history[0];assert.equal(decision.state,state);assert.equal(decision.reason,reason);return decision}
    check({...base,portfolio:'other'},'unavailable','snapshot-scope-mismatch')
    check({...base,coverage:'partial'},'unavailable','holdings-incomplete')
    const drift=check(base,'observed-drift','allocation-threshold-reached')
    assert.equal(drift.observation.source,'caller-supplied')
    assert.equal(drift.observation.items[0].driftBps,2500)
    check({...base,holdings:[{...a,valueUsd:'1'},{...b,valueUsd:'1'}]},'no-action','within-target-tolerance')
    now+=300000;check(base,'stale','holdings-observation-expired')
    store.setStatus('scope','paused');now+=60000;assert.equal(store.tick().checked,0)
    store.setStatus('scope','scheduled');assert.equal(store.tick().checked,1)
    store.setStatus('scope','stopped');assert.throws(()=>store.setStatus('scope','scheduled'))
    assert.throws(()=>store.register('invalid',{...config,targets:[config.targets[0]]},file,1))
  } finally {store.close()}
})
