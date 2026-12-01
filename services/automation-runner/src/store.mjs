import { appendFileSync, chmodSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getAddress, isAddress, keccak256, toBytes } from 'viem';
import { assertAllowedChainId, assertAllowedOperatorAddress } from './config.mjs';

export const VALID_JOB_KINDS = Object.freeze(['v1-auto-repay', 'v2-bounded-swap']);
export const VALID_JOB_STATES = Object.freeze([
  'active',
  'paused',
  'revoked',
  'expired',
  'paused-after-revert'
]);
export const VALID_OUTCOMES = Object.freeze([
  'no-op',
  'executed',
  'simulated',
  'blocked-policy',
  'blocked-stale',
  'blocked-revoked',
  'blocked-expired',
  'blocked-budget',
  'blocked-overlap',
  'blocked-duplicate',
  'paused-after-revert',
  'rpc-error'
]);

function jsonSerialize(value) {
  return JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? v.toString() : v));
}

export function computeDecisionId(jobId, windowKey, actionKind, calldata) {
  const payload = `${String(jobId)}|${String(windowKey)}|${String(actionKind)}|${String(calldata).toLowerCase()}`;
  return keccak256(toBytes(payload));
}

export class RunnerStore {
  constructor(stateDir, { allowLocalTest = false } = {}) {
    this.stateDir = stateDir;
    this.allowLocalTest = allowLocalTest;
    mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    try {
      chmodSync(stateDir, 0o700);
    } catch {
      // Best-effort on filesystems where chmod may be restricted.
    }

    this.dbPath = join(stateDir, 'runner.sqlite');
    this.ndjsonPath = join(stateDir, 'decisions.ndjson');
    this.db = new DatabaseSync(this.dbPath);

    if (existsSync(this.dbPath)) {
      try {
        chmodSync(this.dbPath, 0o600);
      } catch {
        // Best-effort permission hardening.
      }
    }

    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec('PRAGMA busy_timeout = 3000');
    this.db.exec('PRAGMA foreign_keys = ON');
    this._initSchema();
  }

  _initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS jobs (
        jobId TEXT PRIMARY KEY,
        chainId INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('v1-auto-repay', 'v2-bounded-swap')),
        account TEXT NOT NULL,
        operator TEXT NOT NULL,
        portfolioHash TEXT,
        triggerParamsJson TEXT NOT NULL,
        intervalSec INTEGER NOT NULL CHECK(intervalSec >= 1),
        state TEXT NOT NULL CHECK(state IN ('active', 'paused', 'revoked', 'expired', 'paused-after-revert')),
        nextRunAt INTEGER NOT NULL,
        lastEvaluatedAt INTEGER,
        createdAt INTEGER NOT NULL,
        updatedAt INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS leases (
        account TEXT NOT NULL,
        jobId TEXT NOT NULL,
        leaseOwner TEXT NOT NULL,
        leaseExpiresAt INTEGER NOT NULL,
        PRIMARY KEY (account, jobId)
      );

      CREATE TABLE IF NOT EXISTS decisions (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        decisionId TEXT NOT NULL UNIQUE,
        jobId TEXT NOT NULL,
        chainId INTEGER NOT NULL,
        account TEXT NOT NULL,
        operator TEXT NOT NULL,
        evaluatedAt INTEGER NOT NULL,
        blockNumber TEXT,
        outcome TEXT NOT NULL CHECK(outcome IN (
          'no-op', 'executed', 'simulated',
          'blocked-policy', 'blocked-stale', 'blocked-revoked',
          'blocked-expired', 'blocked-budget', 'blocked-overlap',
          'blocked-duplicate', 'paused-after-revert', 'rpc-error'
        )),
        observedJson TEXT NOT NULL,
        txHash TEXT,
        receiptStatus TEXT,
        beforeAfterJson TEXT,
        errorCode TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_decisions_job_seq ON decisions(jobId, seq DESC);

      CREATE TABLE IF NOT EXISTS pending_txs (
        operator TEXT PRIMARY KEY,
        jobId TEXT NOT NULL,
        decisionId TEXT NOT NULL,
        chainId INTEGER NOT NULL,
        account TEXT NOT NULL,
        hash TEXT NOT NULL UNIQUE,
        nonce INTEGER NOT NULL,
        rawCalldataHash TEXT NOT NULL,
        createdAt INTEGER NOT NULL
      );
    `);
  }

  registerJob(job, nowMs = Date.now()) {
    const chainId = assertAllowedChainId(job.chainId, { allowLocalTest: this.allowLocalTest });
    if (!job.jobId || typeof job.jobId !== 'string' || !/^[a-zA-Z0-9._:-]{1,80}$/.test(job.jobId)) {
      throw new Error('INVALID_JOB_ID: jobId must match /^[a-zA-Z0-9._:-]{1,80}$/');
    }
    if (!VALID_JOB_KINDS.includes(job.kind)) {
      throw new Error(`INVALID_JOB_KIND: must be one of ${VALID_JOB_KINDS.join(', ')}`);
    }
    if (!job.account || !isAddress(job.account)) {
      throw new Error('INVALID_ACCOUNT_ADDRESS: expected valid EVM address');
    }
    const account = getAddress(job.account);
    const operator = assertAllowedOperatorAddress(job.operator);

    const intervalSec = Number(job.intervalSec ?? 30);
    if (!Number.isSafeInteger(intervalSec) || intervalSec < 1 || intervalSec > 86400) {
      throw new Error('INVALID_INTERVAL_SEC: must be an integer between 1 and 86400');
    }

    const state = job.state ?? 'active';
    if (!VALID_JOB_STATES.includes(state)) {
      throw new Error(`INVALID_JOB_STATE: ${state}`);
    }

    const triggerParamsJson =
      typeof job.triggerParamsJson === 'string'
        ? job.triggerParamsJson
        : jsonSerialize(job.triggerParams ?? {});
    JSON.parse(triggerParamsJson);

    const portfolioHash = job.portfolioHash ?? null;
    const nextRunAt = Number(job.nextRunAt ?? nowMs);
    const createdAt = Number(job.createdAt ?? nowMs);

    this.db
      .prepare(`
        INSERT INTO jobs (
          jobId, chainId, kind, account, operator, portfolioHash,
          triggerParamsJson, intervalSec, state, nextRunAt, lastEvaluatedAt, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(jobId) DO UPDATE SET
          chainId = excluded.chainId,
          kind = excluded.kind,
          account = excluded.account,
          operator = excluded.operator,
          portfolioHash = excluded.portfolioHash,
          triggerParamsJson = excluded.triggerParamsJson,
          intervalSec = excluded.intervalSec,
          state = excluded.state,
          nextRunAt = excluded.nextRunAt,
          updatedAt = excluded.updatedAt
      `)
      .run(
        job.jobId,
        chainId,
        job.kind,
        account,
        operator,
        portfolioHash,
        triggerParamsJson,
        intervalSec,
        state,
        nextRunAt,
        job.lastEvaluatedAt ?? null,
        createdAt,
        nowMs
      );

    return this.getJob(job.jobId);
  }

  _hydrateJob(row) {
    if (!row) return null;
    return {
      jobId: row.jobId,
      chainId: row.chainId,
      kind: row.kind,
      account: row.account,
      operator: row.operator,
      portfolioHash: row.portfolioHash ?? null,
      triggerParamsJson: row.triggerParamsJson,
      triggerParams: JSON.parse(row.triggerParamsJson),
      intervalSec: row.intervalSec,
      state: row.state,
      nextRunAt: row.nextRunAt,
      lastEvaluatedAt: row.lastEvaluatedAt ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt
    };
  }

  getJob(jobId) {
    const row = this.db.prepare('SELECT * FROM jobs WHERE jobId = ?').get(jobId);
    return this._hydrateJob(row);
  }

  listJobs({ state = null } = {}) {
    const rows = state
      ? this.db.prepare('SELECT * FROM jobs WHERE state = ? ORDER BY createdAt ASC, jobId ASC').all(state)
      : this.db.prepare('SELECT * FROM jobs ORDER BY createdAt ASC, jobId ASC').all();
    return rows.map((r) => this._hydrateJob(r));
  }

  listDueJobs(nowMs = Date.now()) {
    const rows = this.db
      .prepare("SELECT * FROM jobs WHERE state = 'active' AND nextRunAt <= ? ORDER BY nextRunAt ASC, jobId ASC")
      .all(nowMs);
    return rows.map((r) => this._hydrateJob(r));
  }

  updateJobState(jobId, state, nowMs = Date.now()) {
    if (!VALID_JOB_STATES.includes(state)) {
      throw new Error(`INVALID_JOB_STATE: ${state}`);
    }
    this.db
      .prepare('UPDATE jobs SET state = ?, lastEvaluatedAt = ?, updatedAt = ? WHERE jobId = ?')
      .run(state, nowMs, nowMs, jobId);
    return this.getJob(jobId);
  }

  scheduleNextRun(jobId, nowMs, intervalSec) {
    const nextRunAt = nowMs + intervalSec * 1000;
    this.db
      .prepare('UPDATE jobs SET lastEvaluatedAt = ?, nextRunAt = ?, updatedAt = ? WHERE jobId = ?')
      .run(nowMs, nextRunAt, nowMs, jobId);
    return nextRunAt;
  }

  getJobCounts() {
    const counts = {
      active: 0,
      paused: 0,
      revoked: 0,
      expired: 0,
      'paused-after-revert': 0
    };
    const rows = this.db.prepare('SELECT state, COUNT(*) AS cnt FROM jobs GROUP BY state').all();
    for (const row of rows) {
      if (row.state in counts) counts[row.state] = Number(row.cnt);
    }
    return counts;
  }

  getScheduleSummary() {
    const row = this.db
      .prepare(
        "SELECT MAX(lastEvaluatedAt) AS lastEvaluatedAt, MIN(CASE WHEN state = 'active' THEN nextRunAt END) AS nextRunAt FROM jobs"
      )
      .get();
    return {
      lastEvaluatedAt: row?.lastEvaluatedAt ? new Date(Number(row.lastEvaluatedAt)).toISOString() : null,
      nextRunAt: row?.nextRunAt ? new Date(Number(row.nextRunAt)).toISOString() : null
    };
  }

  acquireLease(account, jobId, leaseOwner, ttlMs = 60_000, nowMs = Date.now()) {
    const normalizedAccount = getAddress(account);
    const expiresAt = nowMs + ttlMs;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare('DELETE FROM leases WHERE account = ? AND jobId = ? AND leaseExpiresAt <= ?')
        .run(normalizedAccount, jobId, nowMs);

      const existing = this.db
        .prepare('SELECT leaseOwner, leaseExpiresAt FROM leases WHERE account = ? AND jobId = ?')
        .get(normalizedAccount, jobId);

      if (existing && existing.leaseOwner !== leaseOwner) {
        this.db.exec('COMMIT');
        return {
          acquired: false,
          holder: existing.leaseOwner,
          leaseExpiresAt: Number(existing.leaseExpiresAt)
        };
      }

      this.db
        .prepare(`
          INSERT INTO leases (account, jobId, leaseOwner, leaseExpiresAt)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(account, jobId) DO UPDATE SET
            leaseOwner = excluded.leaseOwner,
            leaseExpiresAt = excluded.leaseExpiresAt
        `)
        .run(normalizedAccount, jobId, leaseOwner, expiresAt);

      this.db.exec('COMMIT');
      return { acquired: true, leaseOwner, leaseExpiresAt: expiresAt };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  releaseLease(account, jobId, leaseOwner) {
    const normalizedAccount = getAddress(account);
    this.db
      .prepare('DELETE FROM leases WHERE account = ? AND jobId = ? AND leaseOwner = ?')
      .run(normalizedAccount, jobId, leaseOwner);
  }

  hasDecision(decisionId) {
    const row = this.db.prepare('SELECT 1 AS found FROM decisions WHERE decisionId = ?').get(decisionId);
    return Boolean(row?.found);
  }

  getDecision(decisionId) {
    const row = this.db.prepare('SELECT * FROM decisions WHERE decisionId = ?').get(decisionId);
    return row ? this._hydrateDecision(row) : null;
  }

  _hydrateDecision(row) {
    return {
      seq: Number(row.seq),
      decisionId: row.decisionId,
      jobId: row.jobId,
      chainId: Number(row.chainId),
      account: row.account,
      operator: row.operator,
      evaluatedAt: Number(row.evaluatedAt),
      evaluatedAtIso: new Date(Number(row.evaluatedAt)).toISOString(),
      blockNumber: row.blockNumber ?? null,
      outcome: row.outcome,
      observed: JSON.parse(row.observedJson),
      txHash: row.txHash ?? null,
      receiptStatus: row.receiptStatus ?? null,
      beforeAfter: row.beforeAfterJson ? JSON.parse(row.beforeAfterJson) : null,
      errorCode: row.errorCode ?? null
    };
  }

  recordDecision(entry) {
    if (!VALID_OUTCOMES.includes(entry.outcome)) {
      throw new Error(`INVALID_OUTCOME: ${entry.outcome}`);
    }
    const chainId = assertAllowedChainId(entry.chainId, { allowLocalTest: this.allowLocalTest });
    const observedJson =
      typeof entry.observedJson === 'string' ? entry.observedJson : jsonSerialize(entry.observed ?? {});
    const beforeAfterJson =
      entry.beforeAfter === undefined || entry.beforeAfter === null
        ? null
        : typeof entry.beforeAfter === 'string'
          ? entry.beforeAfter
          : jsonSerialize(entry.beforeAfter);

    const evaluatedAt = Number(entry.evaluatedAt ?? Date.now());
    const blockNumber = entry.blockNumber !== undefined && entry.blockNumber !== null ? String(entry.blockNumber) : null;

    this.db
      .prepare(`
        INSERT INTO decisions (
          decisionId, jobId, chainId, account, operator, evaluatedAt,
          blockNumber, outcome, observedJson, txHash, receiptStatus, beforeAfterJson, errorCode
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        entry.decisionId,
        entry.jobId,
        chainId,
        getAddress(entry.account),
        getAddress(entry.operator),
        evaluatedAt,
        blockNumber,
        entry.outcome,
        observedJson,
        entry.txHash ?? null,
        entry.receiptStatus ?? null,
        beforeAfterJson,
        entry.errorCode ?? null
      );

    const hydrated = this.getDecision(entry.decisionId);
    try {
      appendFileSync(this.ndjsonPath, `${jsonSerialize(hydrated)}\n`, { mode: 0o600 });
    } catch {
      // SQLite record is authoritative; NDJSON mirror is best-effort.
    }
    return hydrated;
  }

  listDecisions({ jobId = null, limit = 50 } = {}) {
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
    const rows = jobId
      ? this.db
          .prepare('SELECT * FROM decisions WHERE jobId = ? ORDER BY seq DESC LIMIT ?')
          .all(jobId, safeLimit)
      : this.db.prepare('SELECT * FROM decisions ORDER BY seq DESC LIMIT ?').all(safeLimit);
    return rows.map((r) => this._hydrateDecision(r));
  }

  getPendingTx(operator) {
    const normalized = getAddress(operator);
    const row = this.db.prepare('SELECT * FROM pending_txs WHERE operator = ?').get(normalized);
    if (!row) return null;
    return {
      operator: row.operator,
      jobId: row.jobId,
      decisionId: row.decisionId,
      chainId: Number(row.chainId),
      account: row.account,
      hash: row.hash,
      nonce: Number(row.nonce),
      rawCalldataHash: row.rawCalldataHash,
      createdAt: Number(row.createdAt)
    };
  }

  reservePendingTx(row) {
    const chainId = assertAllowedChainId(row.chainId, { allowLocalTest: this.allowLocalTest });
    const operator = assertAllowedOperatorAddress(row.operator);
    const account = getAddress(row.account);
    const createdAt = Number(row.createdAt ?? Date.now());

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.db.prepare('SELECT * FROM pending_txs WHERE operator = ?').get(operator);
      if (existing) {
        this.db.exec('COMMIT');
        return {
          reserved: false,
          existing: {
            operator: existing.operator,
            jobId: existing.jobId,
            decisionId: existing.decisionId,
            chainId: Number(existing.chainId),
            account: existing.account,
            hash: existing.hash,
            nonce: Number(existing.nonce),
            rawCalldataHash: existing.rawCalldataHash,
            createdAt: Number(existing.createdAt)
          }
        };
      }
      this.db
        .prepare(`
          INSERT INTO pending_txs (
            operator, jobId, decisionId, chainId, account, hash, nonce, rawCalldataHash, createdAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          operator,
          row.jobId,
          row.decisionId,
          chainId,
          account,
          row.hash,
          Number(row.nonce),
          row.rawCalldataHash,
          createdAt
        );
      this.db.exec('COMMIT');
      return { reserved: true, pending: this.getPendingTx(operator) };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  clearPendingTx(operator, hash) {
    const normalized = getAddress(operator);
    const result = this.db
      .prepare('DELETE FROM pending_txs WHERE operator = ? AND hash = ?')
      .run(normalized, hash);
    return result.changes > 0;
  }

  close() {
    this.db.close();
  }
}
