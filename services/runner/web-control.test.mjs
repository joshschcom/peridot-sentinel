import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { openRunner } from './runner.mjs';
import { control } from './web-control.mjs';

function fixture(path = ':memory:') {
  const owner = privateKeyToAccount(generatePrivateKey());
  const other = privateKeyToAccount(generatePrivateKey());
  const account = '0x' + '1'.repeat(40);
  const scope = { owner: owner.address, account };
  const enrollment = { ...scope, operation: 'enroll', operator: other.address, intervalMinutes: 5, mode:'approval-required', portfolioHash: '0x' + '2'.repeat(64) };
  let clock = Date.UTC(2026, 11, 1);
  const observe = async input => {
    if (input.owner !== owner.address.toLowerCase() || input.account !== account) throw Error('Factory ownership mismatch');
    return {state:'no-action',reason:'Budget exhausted',blockNumber:'123'};
  };
  const ctx = { store:openRunner(path,()=>clock), observe, origin:'https://sentinel.example', now:()=>clock };
  const challenge = request => control({ action:'challenge', ...request },ctx);
  const sign = async (challenge, signer=owner) => ({action:'confirm',challengeId:challenge.challengeId,signature:await signer.signMessage({message:challenge.message})});
  const run = async request => control(await sign(await challenge(request)),ctx);
  return {ctx,scope,owner,other,enrollment,challenge,sign,run,advance:ms=>{clock+=ms;}};
}

test('wallet-signed enrollment, monitor scope, private history and pause/resume survive restart', async t=>{
  const dir=mkdtempSync(join(tmpdir(),'sentinel-owner-controls-'));
  const path=join(dir,'runner.sqlite');
  const f=fixture(path);
  t.after(()=>{f.ctx.store.close();rmSync(dir,{recursive:true,force:true});});
  const ch=await f.challenge(f.enrollment);
  assert.ok(ch.message.includes(f.enrollment.portfolioHash));
  const confirm=await f.sign(ch);
  assert.equal((await control(confirm,f.ctx)).snapshot.managementMode,'approval-required');
  f.ctx.store.close();
  f.ctx.store=openRunner(path,f.ctx.now);
  await assert.rejects(control(confirm,f.ctx),/already used/);
  await f.ctx.store.tick(f.ctx.observe);
  assert.equal((await f.run({...f.scope,operation:'status'})).snapshot.decisions[0].reason,'Budget exhausted');
  assert.equal((await f.run({...f.scope,operation:'pause'})).snapshot.status,'paused');
  assert.equal((await f.run({...f.scope,operation:'resume'})).snapshot.status,'monitoring');
  const intruder={...f.scope,owner:f.other.address,operation:'status'};
  await assert.rejects(control(await f.sign(await f.challenge(intruder),f.other),f.ctx),/No matching owner/);
  await assert.rejects(f.run({...f.enrollment,account:'0x'+'3'.repeat(40)}),/ownership mismatch/);
});

test('tampering, a wrong wallet, origin changes and expired challenges fail closed',async t=>{
  const f=fixture();
  t.after(()=>f.ctx.store.close());
  const ch=await f.challenge(f.enrollment);
  const good=await f.sign(ch);
  await assert.rejects(control(await f.sign(ch,f.other),f.ctx),/signature did not match/);
  await assert.rejects(control({...good,challengeId:'X'+ch.challengeId.slice(1)},f.ctx),/Invalid challenge/);
  await assert.rejects(control(good,{...f.ctx,origin:'https://different.example'}),/another application/);
  f.advance(300000);
  await assert.rejects(control(good,f.ctx),/expired/);
  assert.equal(f.ctx.store.health().enrolled,0);
  await assert.rejects(f.challenge({...f.enrollment,mode:'bounded-independent'}),/Invalid schedule/);
  await assert.rejects(f.challenge({...f.enrollment,calldata:'0x'}),/Invalid monitoring request/);
  await assert.rejects(f.challenge({...f.scope,operation:'revoke'}),/Unknown monitoring operation/);
});
