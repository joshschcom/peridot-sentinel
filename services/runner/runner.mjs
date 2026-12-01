import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const INTERVAL_SECONDS = 15;
const LEASE_MS = 120_000;
const REVIEW_MS = 5 * 60_000;
const iso = value => value == null ? null : new Date(value).toISOString();
const address = value => {
  if (typeof value !== 'string' || !/^0x[0-9a-f]{40}$/i.test(value) || /^0x0{40}$/i.test(value)) throw Error('Expected an EVM address');
  return value.toLowerCase();
};
function normalize(input) {
  const account = address(input.account), owner = address(input.owner), operator = address(input.operator);
  const intervalMinutes = input.intervalMinutes ?? 15;
  if (operator === owner || !Number.isInteger(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 1440)
    throw Error('Expected a separate operator and interval of 5–1440 minutes');
  const mode = input.mode ?? 'approval-required', portfolioHash = input.portfolioHash ?? null;
  if (!['advisory','approval-required'].includes(mode) ||
      (portfolioHash !== null && !/^0x[\da-f]{64}$/i.test(portfolioHash))) throw Error('Invalid monitoring preferences');
  return { account, owner, operator, intervalMinutes, mode, portfolioHash };
}
function fingerprint(obs) {
  // A new block alone does not create another proposal for the same opportunity.
  return createHash('sha256').update(JSON.stringify([obs.asset, obs.controller, obs.triggerBps, obs.opMask,
    obs.remainingRaw, obs.expiresAtSeconds, obs.accountPolicy, obs.marketPolicy, obs.amountRaw])).digest('hex');
}
export function openRunner(path, clock = Date.now) {
  if (path !== ':memory:') mkdirSync(dirname(path), {recursive:true, mode:0o700});
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS monitors(account TEXT PRIMARY KEY, owner TEXT NOT NULL, operator TEXT NOT NULL,
      intervalMinutes INTEGER NOT NULL, mode TEXT NOT NULL, portfolioHash TEXT, status TEXT NOT NULL,
      nextAt INTEGER, observedAt INTEGER, lastBlock TEXT, lease TEXT, leaseUntil INTEGER, revision INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS proposals(id TEXT PRIMARY KEY, account TEXT NOT NULL, fingerprint TEXT NOT NULL,
      state TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, observation TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS one_pending_proposal ON proposals(account) WHERE state='pending';
    CREATE TABLE IF NOT EXISTS decisions(id INTEGER PRIMARY KEY, account TEXT NOT NULL, observedAt INTEGER NOT NULL,
      state TEXT NOT NULL, reason TEXT NOT NULL, blockNumber TEXT, proposalId TEXT);
    CREATE INDEX IF NOT EXISTS account_decisions ON decisions(account,id DESC);
    CREATE TABLE IF NOT EXISTS heartbeat(id INTEGER PRIMARY KEY CHECK(id=1), time INTEGER NOT NULL);`);
  const query = sql => db.prepare(sql);
  atomic(() => {
    const columns = new Set(query('PRAGMA table_info(proposals)').all().map(row => row.name));
    for (const [column, definition] of [['current','INTEGER NOT NULL DEFAULT 1'],['reviewedAt','INTEGER'],['reviewBlock','TEXT']]) {
      if (!columns.has(column)) db.exec('ALTER TABLE proposals ADD COLUMN '+column+' '+definition);
    }
  });
  const get = account => query('SELECT * FROM monitors WHERE account=?').get(address(account));
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function invalidate(account) {
    query("UPDATE proposals SET current=0,state=CASE WHEN state='pending' THEN 'withdrawn' ELSE state END WHERE account=? AND current=1").run(account);
  }
  function snapshot(account) {
    const row = get(account);
    if (!row) return null;
    const decisions = query('SELECT observedAt,state,reason,blockNumber,proposalId FROM decisions WHERE account=? ORDER BY id DESC LIMIT 20').all(row.account);
    return { schemaVersion:1, chainId:1952, mode:'proposal-only', managementMode:row.mode, portfolioHash:row.portfolioHash,
      account:row.account, owner:row.owner, operator:row.operator, intervalMinutes:row.intervalMinutes, status:row.status,
      observedAt:iso(row.observedAt), nextEvaluationAt:iso(row.nextAt),
      decisions:decisions.map(d => ({ ...d, observedAt:iso(d.observedAt) })) };
  }
  async function enroll(input, observe) {
    const scope = normalize(input);
    await observe(scope);
    return atomic(() => {
      const row = get(scope.account);
      if (row && row.status !== 'stopped') {
        if (row.owner === scope.owner && row.operator === scope.operator && row.intervalMinutes === scope.intervalMinutes &&
            row.mode === scope.mode && row.portfolioHash === scope.portfolioHash) return snapshot(scope.account);
        throw Error('Stop the previous enrollment before changing its scope');
      }
      query(`INSERT INTO monitors(account,owner,operator,intervalMinutes,mode,portfolioHash,status,nextAt,revision)
        VALUES(?,?,?,?,?,?,'monitoring',?,1) ON CONFLICT(account) DO UPDATE SET owner=excluded.owner,operator=excluded.operator,
        intervalMinutes=excluded.intervalMinutes,mode=excluded.mode,portfolioHash=excluded.portfolioHash,status='monitoring',
        nextAt=excluded.nextAt,lease=NULL,leaseUntil=NULL,revision=revision+1`)
        .run(scope.account,scope.owner,scope.operator,scope.intervalMinutes,scope.mode,scope.portfolioHash,clock());
      return snapshot(scope.account);
    });
  }
  async function setStatus(account, status, observe) {
    const row = get(account);
    if (!row || !['paused','stopped','monitoring'].includes(status)) throw Error('Unknown monitor or status');
    if (row.status === status) return snapshot(account);
    if (row.status === 'stopped') throw Error('Enroll a stopped monitor again');
    if (status === 'monitoring') await observe(row, BigInt(row.lastBlock ?? 0));
    return atomic(() => {
      const changed = query('UPDATE monitors SET status=?,nextAt=?,lease=NULL,leaseUntil=NULL,revision=revision+1 WHERE account=? AND revision=?')
        .run(status,status==='monitoring'?clock():null,row.account,row.revision);
      if (!changed.changes) throw Error('Monitor changed; refresh its status');
      invalidate(row.account);
      return snapshot(row.account);
    });
  }
  function decide(row, obs, now) {
    const active = query("SELECT * FROM proposals WHERE account=? AND current=1 AND state IN ('reviewed','pending') ORDER BY created DESC LIMIT 1").get(row.account);
    if (obs.state !== 'proposal' || row.mode === 'advisory') {
      invalidate(row.account);
      return obs.state === 'proposal' ? {state:'no-action',reason:'Repayment opportunity observed in advisory mode',id:null} :
        {state:obs.state,reason:obs.reason,id:null};
    }
    const key = fingerprint(obs);
    const expires = Math.min(now+REVIEW_MS, Number(BigInt(obs.expiresAtSeconds)*1000n));
    if (expires <= now) {
      invalidate(row.account);
      return {state:'expired',reason:'Grant expired before proposal creation',id:null};
    }
    if (active && active.fingerprint === key) {
      if (active.state === 'pending')
        query('UPDATE proposals SET expires=?,observation=? WHERE id=?').run(expires,JSON.stringify(obs),active.id);
      return {state:'no-action', reason:active.state==='reviewed'?'Unchanged opportunity already reviewed':'Unchanged proposal awaiting review',id:active.id};
    }
    invalidate(row.account);
    const id = randomUUID();
    query("INSERT INTO proposals(id,account,fingerprint,state,created,expires,observation) VALUES(?,?,?,'pending',?,?,?)").run(id,row.account,key,now,expires,JSON.stringify(obs));
    return {state:'proposal',reason:obs.reason,id};
  }
  async function tick(observe) {
    const now = clock();
    query('INSERT INTO heartbeat VALUES(1,?) ON CONFLICT(id) DO UPDATE SET time=excluded.time').run(now);
    const due = query("SELECT account FROM monitors WHERE status='monitoring' AND nextAt<=? AND (lease IS NULL OR leaseUntil<=?) ORDER BY nextAt LIMIT 100").all(now,now);
    for (const {account} of due) {
      const token = randomUUID(), start = clock();
      const row = query(`UPDATE monitors SET lease=?,leaseUntil=? WHERE account=? AND status='monitoring'
        AND nextAt<=? AND (lease IS NULL OR leaseUntil<=?) RETURNING *`).get(token,start+LEASE_MS,account,start,start);
      if (!row) continue;
      let obs;
      try { obs = await observe(row,BigInt(row.lastBlock ?? 0)); }
      catch { obs = {state:'unavailable',reason:'Current testnet scope or data could not be verified',blockNumber:null}; }
      atomic(() => {
        if (get(account)?.lease !== token) return;
        const time = clock();
        const d = decide(row,obs,time);
        query('INSERT INTO decisions(account,observedAt,state,reason,blockNumber,proposalId) VALUES(?,?,?,?,?,?)')
          .run(account,time,d.state,d.reason,obs.blockNumber,d.id);
        query('DELETE FROM decisions WHERE account=? AND id NOT IN (SELECT id FROM decisions WHERE account=? ORDER BY id DESC LIMIT 128)').run(account,account);
        query('UPDATE monitors SET lease=NULL,leaseUntil=NULL,observedAt=?,nextAt=?,lastBlock=COALESCE(?,lastBlock) WHERE account=?')
          .run(time,time+row.intervalMinutes*60_000,obs.blockNumber,account);
        query('UPDATE heartbeat SET time=? WHERE id=1').run(time);
      });
    }
  }
  function proposal(id) {
    const p = query('SELECT * FROM proposals WHERE id=?').get(id);
    return p ? {id:p.id,account:p.account,state:p.state==='pending'&&p.expires<=clock()?'expired':p.state,
      createdAt:iso(p.created),expiresAt:iso(p.expires),reviewedAt:iso(p.reviewedAt),revalidatedAtBlock:p.reviewBlock,observation:JSON.parse(p.observation)} : null;
  }
  async function review(id, observe) {
    const p = proposal(id);
    if (!p || p.state !== 'pending') throw Error('Proposal unavailable for review');
    const row = get(p.account);
    if (row.status !== 'monitoring') throw Error('Monitor is inactive');
    const obs = await observe(row, BigInt(p.observation.blockNumber));
    const valid = obs.state === 'proposal' && fingerprint(obs) === fingerprint(p.observation);
    const applied = query(`UPDATE proposals SET state=?,reviewedAt=?,reviewBlock=? WHERE id=? AND current=1 AND state='pending' AND expires>?
      AND EXISTS(SELECT 1 FROM monitors WHERE account=? AND status='monitoring' AND revision=?)`)
      .run(valid?'reviewed':'withdrawn',valid?clock():null,valid?obs.blockNumber:null,id,clock(),p.account,row.revision);
    if (!applied.changes || !valid) throw Error('Proposal changed or expired; wait for another evaluation');
    return proposal(id);
  }
  function health() {
    const n = (sql,...args) => query(sql).get(...args).n;
    return {schemaVersion:1,chainId:1952,mode:'proposal-only',heartbeatAt:iso(query('SELECT time FROM heartbeat WHERE id=1').get()?.time),
      intervalSeconds:INTERVAL_SECONDS,enrolled:n("SELECT count(*) n FROM monitors WHERE status!='stopped'"),
      paused:n("SELECT count(*) n FROM monitors WHERE status='paused'"),pendingProposals:n("SELECT count(*) n FROM proposals WHERE state='pending' AND expires>?",clock())};
  }
  return {db,enroll,setStatus,snapshot,tick,proposal,review,health,close:()=>db.close()};
}
