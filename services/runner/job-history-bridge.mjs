// Read-only loopback bridge projecting owner-scoped execution jobHistory from peridot-runner (127.0.0.1:8788).
// Never exposes raw job administration, other owners' accounts, signer credentials, or non-loopback hosts.

const VALID_STATES = new Set(['active', 'paused', 'revoked', 'expired', 'paused-after-revert']);
const VALID_OUTCOMES = new Set([
  'executed', 'simulated', 'no-op', 'blocked-duplicate', 'blocked-overlap',
  'blocked-policy', 'blocked-stale', 'blocked-revoked', 'blocked-expired',
  'blocked-budget', 'paused-after-revert', 'rpc-error',
]);

function same(a, b) {
  return typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
}

function validTimestamp(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value < 8640000000000000;
}

function loopbackOrigin(configured) {
  if (typeof configured !== 'string' || !configured.trim()) return null;
  try {
    const url = new URL(configured.trim());
    const isLoopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]';
    if (url.protocol !== 'http:' || !isLoopback || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

async function fetchJsonBounded(fetchImpl, url, maxBytes) {
  const response = await fetchImpl(url, {
    method: 'GET',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) return null;
  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) return null;
  return JSON.parse(text);
}

/**
 * Project a single owner-scoped JobHistory matching an already-authenticated control snapshot.
 * Returns undefined on any scope mismatch, missing job, or upstream unavailability (fail-closed).
 */
export async function fetchOwnerJobHistory(
  snapshot,
  { baseUrl = process.env.SENTINEL_AUTOMATION_RUNNER_LOOPBACK_URL, fetchImpl = globalThis.fetch } = {},
) {
  try {
    const origin = loopbackOrigin(baseUrl);
    if (!origin || !snapshot || snapshot.chainId !== 1952) return undefined;
    const jobsPayload = await fetchJsonBounded(fetchImpl, `${origin}/v1/jobs`, 65_536);
    if (!jobsPayload || jobsPayload.chainId !== 1952 || !Array.isArray(jobsPayload.jobs)) return undefined;

    const matching = jobsPayload.jobs.filter(
      (job) =>
        job &&
        job.chainId === 1952 &&
        same(job.account, snapshot.account) &&
        same(job.operator, snapshot.operator) &&
        (job.portfolioHash ?? null) === (snapshot.portfolioHash ?? null) &&
        typeof job.jobId === 'string' &&
        job.jobId.length > 0 &&
        job.jobId.length <= 160 &&
        VALID_STATES.has(job.state),
    );
    if (matching.length === 0) return undefined;

    // Prefer an active job, then most recently updated.
    matching.sort((a, b) => {
      const aActive = a.state === 'active' ? 1 : 0;
      const bActive = b.state === 'active' ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
    });
    const job = matching[0];

    const decisionsPayload = await fetchJsonBounded(
      fetchImpl,
      `${origin}/v1/decisions?jobId=${encodeURIComponent(job.jobId)}&limit=20`,
      131_072,
    );
    if (!decisionsPayload || decisionsPayload.chainId !== 1952 || !Array.isArray(decisionsPayload.items)) {
      return undefined;
    }

    const seen = new Set();
    const decisions = [];
    for (const row of decisionsPayload.items) {
      if (decisions.length >= 20) break;
      if (
        !row ||
        row.chainId !== 1952 ||
        !same(row.account, snapshot.account) ||
        !same(row.operator, snapshot.operator) ||
        row.jobId !== job.jobId ||
        typeof row.decisionId !== 'string' ||
        row.decisionId.length === 0 ||
        row.decisionId.length > 160 ||
        seen.has(row.decisionId) ||
        !validTimestamp(row.evaluatedAt) ||
        !VALID_OUTCOMES.has(row.outcome)
      ) {
        continue;
      }
      const txHash = typeof row.txHash === 'string' && /^0x[0-9a-f]{64}$/i.test(row.txHash) ? row.txHash : null;
      const blockNumber = typeof row.blockNumber === 'string' && /^\d{1,32}$/.test(row.blockNumber) ? row.blockNumber : null;
      const receiptStatus = row.receiptStatus === 'success' || row.receiptStatus === 'reverted' ? row.receiptStatus : null;
      if (row.outcome === 'executed' && (!txHash || receiptStatus !== 'success' || !blockNumber)) continue;
      if (receiptStatus === 'success' && row.outcome !== 'executed') continue;
      seen.add(row.decisionId);
      decisions.push({
        jobId: job.jobId,
        account: snapshot.account,
        operator: snapshot.operator,
        chainId: 1952,
        decisionId: row.decisionId,
        outcome: row.outcome,
        evaluatedAt: row.evaluatedAt,
        txHash,
        receiptStatus,
        blockNumber,
      });
    }

    return {
      schemaVersion: 1,
      job: {
        chainId: 1952,
        account: snapshot.account,
        operator: snapshot.operator,
        portfolioHash: snapshot.portfolioHash ?? null,
        jobId: job.jobId,
        state: job.state,
        lastEvaluatedAt: validTimestamp(job.lastEvaluatedAt) ? job.lastEvaluatedAt : null,
        nextRunAt: validTimestamp(job.nextRunAt) ? job.nextRunAt : null,
      },
      decisions,
    };
  } catch {
    return undefined;
  }
}
