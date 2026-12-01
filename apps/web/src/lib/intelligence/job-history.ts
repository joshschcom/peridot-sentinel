/** Projection of Gemini's v1 job and decision rows. Supply a single job via an owner-authenticated gateway. */
const outcomes = {
  executed: "Executed", simulated: "Simulated", "no-op": "Skipped", "blocked-duplicate": "Skipped", "blocked-overlap": "Skipped",
  "blocked-policy": "Rejected", "blocked-stale": "Rejected", "blocked-revoked": "Rejected", "blocked-expired": "Rejected",
  "blocked-budget": "Rejected", "paused-after-revert": "Reverted", "rpc-error": "Unavailable",
} as const;
const states = ["active","paused","revoked","expired","paused-after-revert"] as const;
type Outcome = keyof typeof outcomes;
type JobState = typeof states[number];
type Scope = {account: string; operator: string; portfolioHash: string | null; chainId: number};
type Summary = {jobId: string; state: JobState; lastEvaluatedAt: number | null; nextRunAt: number | null};
type Decision = {decisionId: string; outcome: Outcome; evaluatedAt: number; txHash: string | null; receiptStatus: "success" | "reverted" | null; blockNumber: string | null};
export interface JobHistory { schemaVersion: 1; job: Scope & Summary; decisions: Array<ScopeRow & Decision> }
type ScopeRow = Pick<Scope,"account"|"operator"|"chainId"> & {jobId: string};
const obj = (v: unknown): v is Record<string,unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const id = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 160;
const same = (v: unknown, expected: string) => typeof v === "string" && v.toLowerCase() === expected.toLowerCase();
const timestamp = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v < 8640000000000000;
const hash = (v: unknown): v is string => typeof v === "string" && /^0x[0-9a-f]{64}$/i.test(v);

/** Only whitelisted fields are forwarded. Reject mixed jobs and ambiguous receipts as a unit. */
export function readJobHistory(raw: unknown, scope: Scope): JobHistory | null {
  if (scope.chainId !== 1952 || !obj(raw) || raw.schemaVersion !== 1 || !obj(raw.job) || !Array.isArray(raw.decisions) || raw.decisions.length > 20) return null;
  const job = raw.job;
  const matches = (r: Record<string,unknown>) => r.chainId === scope.chainId && same(r.account,scope.account) && same(r.operator,scope.operator);
  if (!matches(job) || job.portfolioHash !== scope.portfolioHash || !id(job.jobId) || !states.includes(job.state as JobState) ||
    !(job.lastEvaluatedAt === null || timestamp(job.lastEvaluatedAt)) || !(job.nextRunAt === null || timestamp(job.nextRunAt))) return null;
  const decisions: JobHistory["decisions"] = [];
  const seen = new Set<string>();
  for (const row of raw.decisions) {
    if (!obj(row) || !matches(row) || row.jobId !== job.jobId || !id(row.decisionId) || seen.has(row.decisionId) ||
      !timestamp(row.evaluatedAt) || typeof row.outcome !== "string" || !Object.hasOwn(outcomes,row.outcome) ||
      !(row.txHash === null || hash(row.txHash)) || !(row.blockNumber === null || typeof row.blockNumber === "string" && /^\d{1,32}$/.test(row.blockNumber)) ||
      !(row.receiptStatus === null || row.receiptStatus === "success" || row.receiptStatus === "reverted")) return null;
    if (row.outcome === "executed" && (!row.txHash || row.receiptStatus !== "success" || !row.blockNumber)) return null;
    if (row.receiptStatus === "success" && row.outcome !== "executed") return null;
    seen.add(row.decisionId);
    decisions.push({jobId:job.jobId,account:scope.account,operator:scope.operator,chainId:scope.chainId,decisionId:row.decisionId,
      outcome:row.outcome as Outcome,evaluatedAt:row.evaluatedAt,txHash:row.txHash,blockNumber:row.blockNumber,receiptStatus:row.receiptStatus});
  }
  return {schemaVersion:1, job:{...scope,jobId:job.jobId,state:job.state as JobState,lastEvaluatedAt:job.lastEvaluatedAt,nextRunAt:job.nextRunAt},decisions};
}

export const outcomeLabel = (state: Outcome) => outcomes[state];
