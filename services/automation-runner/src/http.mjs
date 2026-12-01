import { createServer } from 'node:http';
import { assertLoopbackHost } from './config.mjs';

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode);
  res.end(
    JSON.stringify(payload, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
  );
}

function parseLimit(raw) {
  const value = raw ?? '50';
  if (!/^\d{1,3}$/.test(value)) return null;
  const parsed = Number(value);
  if (parsed < 1 || parsed > 100) return null;
  return parsed;
}

export function createRunnerHttpServer({ store, getRuntimeState, config }) {
  const host = assertLoopbackHost(config.host ?? '127.0.0.1');
  const port = Number(config.port ?? 8788);

  const server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('access-control-allow-origin', '*');

    if (req.method !== 'GET') {
      res.setHeader('allow', 'GET');
      sendJson(res, 405, { error: 'GET required' });
      return;
    }

    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const runtime = getRuntimeState();
      const counts = store.getJobCounts();
      const schedule = store.getScheduleSummary();
      const nowMs = Date.now();
      const uptimeSec = Math.max(0, Math.floor((nowMs - runtime.startedAtMs) / 1000));

      if (url.pathname === '/v1/health') {
        sendJson(res, 200, {
          schemaVersion: 1,
          service: 'peridot-automation-runner',
          executionModel: 'deterministic-onchain-bounded',
          chainId: config.chainId,
          execute: Boolean(config.execute),
          heartbeatAt: runtime.heartbeatAt,
          uptimeSec,
          activeJobs: counts.active,
          pausedJobs: counts.paused,
          revokedJobs: counts.revoked,
          expiredJobs: counts.expired,
          pausedAfterRevertJobs: counts['paused-after-revert'],
          lastEvaluatedAt: schedule.lastEvaluatedAt ?? runtime.lastEvaluatedAt,
          nextRunAt: schedule.nextRunAt ?? runtime.nextRunAt,
          rpcHeadBlock: runtime.rpcHeadBlock !== null ? String(runtime.rpcHeadBlock) : null
        });
        return;
      }

      if (url.pathname === '/v1/jobs') {
        const stateFilter = url.searchParams.get('state') || null;
        sendJson(res, 200, {
          schemaVersion: 1,
          chainId: config.chainId,
          jobs: store.listJobs({ state: stateFilter })
        });
        return;
      }

      if (url.pathname === '/v1/decisions') {
        const limit = parseLimit(url.searchParams.get('limit'));
        if (limit === null) {
          sendJson(res, 400, { error: 'limit must be 1..100' });
          return;
        }
        const jobId = url.searchParams.get('jobId') || null;
        sendJson(res, 200, {
          schemaVersion: 1,
          chainId: config.chainId,
          jobId,
          items: store.listDecisions({ jobId, limit })
        });
        return;
      }

      // Backwards-compatible status endpoint matching services/keeper shape.
      if (url.pathname === '/v1/status') {
        const jobs = store.listJobs();
        const primaryJob = jobs[0] ?? null;
        sendJson(res, 200, {
          schemaVersion: 1,
          environment: config.chainId === 1952 ? 'xlayer-testnet' : 'anvil-local',
          chainId: config.chainId,
          account: primaryJob?.account ?? null,
          operator: config.operatorAddress ?? primaryJob?.operator ?? null,
          execute: Boolean(config.execute),
          intervalMs: config.tickMs,
          maxRetries: config.maxRetries,
          phase: runtime.phase,
          cycles: runtime.cycles,
          startedAt: new Date(runtime.startedAtMs).toISOString(),
          heartbeatAt: runtime.heartbeatAt,
          lastAt: schedule.lastEvaluatedAt ?? runtime.lastEvaluatedAt,
          lastOutcome: runtime.lastOutcome,
          nextAt: schedule.nextRunAt ?? runtime.nextRunAt,
          activeJobs: counts.active,
          rpcHeadBlock: runtime.rpcHeadBlock !== null ? String(runtime.rpcHeadBlock) : null
        });
        return;
      }

      // Backwards-compatible activity endpoint matching services/keeper shape.
      if (url.pathname === '/v1/activity') {
        const limit = parseLimit(url.searchParams.get('limit'));
        if (limit === null) {
          sendJson(res, 400, { error: 'limit must be 1..100' });
          return;
        }
        const decisions = store.listDecisions({ limit });
        const items = decisions.map((d) => ({
          at: d.evaluatedAtIso,
          jobId: d.jobId,
          state: d.outcome,
          hash: d.txHash,
          block: d.blockNumber,
          reason: d.errorCode,
          receiptStatus: d.receiptStatus,
          observed: d.observed,
          beforeAfter: d.beforeAfter
        }));
        sendJson(res, 200, {
          schemaVersion: 1,
          chainId: config.chainId,
          items,
          truncated: false
        });
        return;
      }

      sendJson(res, 404, { error: 'Unknown route' });
    } catch {
      sendJson(res, 503, { error: 'Runner status unavailable' });
    }
  });

  return {
    server,
    async listen() {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, resolve);
      });
      const address = server.address();
      return {
        host,
        port: typeof address === 'object' && address ? address.port : port
      };
    },
    async close() {
      await new Promise((resolve) => server.close(() => resolve()));
    }
  };
}
