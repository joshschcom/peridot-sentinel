import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { openRunner } from './runner.mjs';
import { control } from './web-control.mjs';
import { fetchOwnerJobHistory } from './job-history-bridge.mjs';
import { readJobHistory } from '../../apps/web/src/lib/intelligence/job-history.ts';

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

test('owner-scoped jobHistory bridge attaches verified execution history and prevents cross-user disclosure', async t => {
  const f = fixture();
  t.after(() => f.ctx.store.close());
  const txHash = '0x' + 'a'.repeat(64);
  const foreignAccount = '0x' + '9'.repeat(40);
  const now = 1796309249647;

  const mockFetch = async (url) => {
    if (url === 'http://127.0.0.1:8788/v1/jobs') {
      return new Response(JSON.stringify({
        schemaVersion: 1,
        chainId: 1952,
        jobs: [
          {
            jobId: 'foreign-job',
            chainId: 1952,
            account: foreignAccount,
            operator: f.other.address,
            portfolioHash: f.enrollment.portfolioHash,
            state: 'active',
            lastEvaluatedAt: now,
            nextRunAt: now + 5000,
            updatedAt: now + 1000,
          },
          {
            jobId: 'owner-job-01',
            chainId: 1952,
            account: f.scope.account,
            operator: f.other.address,
            portfolioHash: f.enrollment.portfolioHash,
            state: 'active',
            lastEvaluatedAt: now,
            nextRunAt: now + 5000,
            updatedAt: now,
          },
        ],
      }), { status: 200 });
    }
    if (url === 'http://127.0.0.1:8788/v1/decisions?jobId=owner-job-01&limit=20') {
      return new Response(JSON.stringify({
        schemaVersion: 1,
        chainId: 1952,
        jobId: 'owner-job-01',
        items: [
          {
            decisionId: '0x' + 'b'.repeat(64),
            jobId: 'owner-job-01',
            chainId: 1952,
            account: f.scope.account,
            operator: f.other.address,
            evaluatedAt: now,
            blockNumber: '47850406',
            outcome: 'executed',
            txHash,
            receiptStatus: 'success',
          },
          {
            decisionId: '0x' + 'c'.repeat(64),
            jobId: 'owner-job-01',
            chainId: 1952,
            account: foreignAccount, // must be filtered out
            operator: f.other.address,
            evaluatedAt: now - 5000,
            blockNumber: '47850400',
            outcome: 'no-op',
            txHash: null,
            receiptStatus: null,
          },
        ],
      }), { status: 200 });
    }
    return new Response('Not found', { status: 404 });
  };

  f.ctx.fetchJobHistory = (snapshot) => fetchOwnerJobHistory(snapshot, {
    baseUrl: 'http://127.0.0.1:8788',
    fetchImpl: mockFetch,
  });

  const enrolled = await f.run(f.enrollment);
  assert.ok(enrolled.jobHistory, 'expected owner-scoped jobHistory to be attached');
  const validated = readJobHistory(enrolled.jobHistory, enrolled.snapshot);
  assert.ok(validated, 'jobHistory must satisfy frontend readJobHistory validator');
  assert.equal(validated.job.jobId, 'owner-job-01');
  assert.equal(validated.decisions.length, 1);
  assert.equal(validated.decisions[0].txHash, txHash);

  // Non-loopback upstream URL must fail closed without calling fetch.
  const blocked = await fetchOwnerJobHistory(enrolled.snapshot, {
    baseUrl: 'https://evil.example',
    fetchImpl: async () => { throw new Error('must not fetch non-loopback'); },
  });
  assert.equal(blocked, undefined);

  // Mismatched portfolioHash must fail closed (no cross-plan leakage).
  const wrongPlan = await fetchOwnerJobHistory({ ...enrolled.snapshot, portfolioHash: '0x' + 'f'.repeat(64) }, {
    baseUrl: 'http://127.0.0.1:8788',
    fetchImpl: mockFetch,
  });
  assert.equal(wrongPlan, undefined);
});
