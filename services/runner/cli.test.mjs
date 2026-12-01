import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./cli.mjs',import.meta.url));
const execute = promisify(execFile);

test('CLI starts the independent scheduler, persists heartbeat and reads it after shutdown',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'sentinel-runner-cli-'));
  const env={...process.env,SENTINEL_RUNNER_DB:join(dir,'runner.sqlite')};
  const command=async (...args)=>JSON.parse((await execute(process.execPath,[cli,...args],{env})).stdout);
  const initial=await command('status');
  assert.equal(initial.heartbeatAt,null);
  const child=spawn(process.execPath,[cli,'watch'],{env,stdio:'ignore'});
  const ended=once(child,'exit');
  t.after(async()=>{
    if(child.exitCode===null && child.signalCode===null){child.kill('SIGTERM');await ended;}
    await rm(dir,{recursive:true,force:true});
  });
  let active;
  for(let i=0;i<60;i++){
    active=await command('status');
    if(active.heartbeatAt)break;
    await sleep(50);
  }
  assert.ok(active.heartbeatAt);
  child.kill('SIGTERM');
  assert.deepEqual(await ended,[0,null]);
  assert.deepEqual(await command('status'),active);
});
