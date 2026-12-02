type DecisionState = "proposal" | "no-action" | "expired" | "revoked" | "unavailable";
export interface RuntimeHealth {
  schemaVersion: 1;
  chainId: 1952;
  mode: "proposal-only";
  heartbeatAt: string | null;
  intervalSeconds: number;
  enrolled: number;
  paused: number;
  pendingProposals: number;
}
export interface MonitorSnapshot {
  schemaVersion: 1;
  chainId: 1952;
  account: string;
  owner: string;
  operator: string;
  portfolioHash: string | null;
  mode: "proposal-only";
  managementMode: "approval-required" | "advisory";
  status: "monitoring" | "paused" | "stopped";
  observedAt: string | null;
  nextEvaluationAt: string | null;
  intervalMinutes: number;
  decisions: Array<{ observedAt: string; state: DecisionState; reason: string; blockNumber: string | null; proposalId: string | null }>;
}

const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const time = (v: unknown): v is string => typeof v === "string" && v.length < 36 && /^\d{4}-\d\d-\d\dT/.test(v) && Number.isFinite(Date.parse(v));
const nullableTime = (v: unknown): v is string | null => v === null || time(v);
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const address = (v: unknown): v is string => typeof v === "string" && /^0x[0-9a-f]{40}$/i.test(v);

/** Only return these aggregate fields even if a future upstream returns private enrollment data. */
export function publicHealth(value: unknown): RuntimeHealth | null {
  if (!obj(value) || value.schemaVersion !== 1 || value.chainId !== 1952 || value.mode !== "proposal-only"
    || !nullableTime(value.heartbeatAt) || !count(value.intervalSeconds) || value.intervalSeconds < 1
    || !count(value.enrolled) || !count(value.paused) || !count(value.pendingProposals)) return null;
  return { schemaVersion: 1, chainId: 1952, mode: "proposal-only", heartbeatAt: value.heartbeatAt, intervalSeconds: value.intervalSeconds,
    enrolled: value.enrolled, paused: value.paused, pendingProposals: value.pendingProposals };
}

/** Public, aggregate fields from services/automation-runner/src/http.mjs GET /v1/health. */
export function automationHealth(value: unknown) {
  if (!obj(value) || value.schemaVersion !== 1 || value.chainId !== 1952 ||
      value.service !== "peridot-automation-runner" || value.executionModel !== "deterministic-onchain-bounded" ||
      typeof value.execute !== "boolean" || !time(value.heartbeatAt) || !count(value.activeJobs) ||
      !nullableTime(value.lastEvaluatedAt) || !nullableTime(value.nextRunAt)) return null;
  return { schemaVersion: 1, chainId: 1952, service: value.service, executionModel: value.executionModel,
    execute: value.execute, heartbeatAt: value.heartbeatAt, activeJobs: value.activeJobs,
    lastEvaluatedAt: value.lastEvaluatedAt, nextRunAt: value.nextRunAt };
}

export function recentHeartbeat(health: RuntimeHealth, now: number): boolean {
  if (!health.heartbeatAt) return false;
  const age = now - Date.parse(health.heartbeatAt);
  return age >= 0 && age <= Math.min(300, Math.max(30, health.intervalSeconds * 2)) * 1000;
}

export function readSnapshot(value: unknown): MonitorSnapshot | null {
  if (!obj(value) || value.schemaVersion !== 1 || value.chainId !== 1952 || value.mode !== "proposal-only" || !address(value.owner) || !address(value.account) || !address(value.operator)
    || (value.portfolioHash !== null && (typeof value.portfolioHash !== "string" || !/^0x[0-9a-f]{64}$/i.test(value.portfolioHash)))
    || (value.managementMode !== "advisory" && value.managementMode !== "approval-required")
    || !["monitoring","paused","stopped"].includes(String(value.status)) || !nullableTime(value.observedAt) || !nullableTime(value.nextEvaluationAt)
    || !count(value.intervalMinutes) || value.intervalMinutes < 5 || value.intervalMinutes > 1440 || !Array.isArray(value.decisions) || value.decisions.length > 20) return null;
  const decisions: MonitorSnapshot["decisions"] = [];
  for (const row of value.decisions) {
    if (!obj(row) || !time(row.observedAt) || !["proposal","no-action","expired","revoked","unavailable"].includes(String(row.state))
      || typeof row.reason !== "string" || row.reason.length > 600 || (row.blockNumber !== null && (typeof row.blockNumber !== "string" || !/^\d{1,32}$/.test(row.blockNumber)))
      || (row.proposalId !== null && (typeof row.proposalId !== "string" || row.proposalId.length > 160))) return null;
    decisions.push({ observedAt: row.observedAt, state: row.state as DecisionState, reason: row.reason, blockNumber: row.blockNumber, proposalId: row.proposalId });
  }
  return { schemaVersion: 1, chainId: 1952, mode: "proposal-only", account: value.account, owner: value.owner, operator: value.operator,
    portfolioHash: value.portfolioHash, managementMode: value.managementMode, status: value.status as MonitorSnapshot["status"],
    observedAt: value.observedAt, nextEvaluationAt: value.nextEvaluationAt, intervalMinutes: value.intervalMinutes, decisions };
}

export type ControlScope = { operation: "status" | "enroll" | "pause" | "resume"; owner: string; account: string; operator?: string; mode?: string; intervalMinutes?: number; portfolioHash?: string };

/** Check the displayed owner intent before handing any server-provided message to a signer. */
export function validControlChallenge(value: unknown, scope: ControlScope, origin: string, now: number): value is { message: string; challengeId: string; expiresAt: string } {
  if (!obj(value) || typeof value.message !== "string" || typeof value.challengeId !== "string" || value.challengeId.length === 0 || value.challengeId.length > 3000 ||
    !time(value.expiresAt) || Date.parse(value.expiresAt) <= now) return false;
  const lines = ["Peridot Sentinel monitoring request", "Application: " + origin, "Network: X Layer testnet (1952)", "Operation: " + scope.operation,
    "Wallet owner: " + scope.owner.toLowerCase(), "Sentinel account: " + scope.account.toLowerCase()];
  if (scope.operation === "enroll") lines.push("Repay operator: " + scope.operator?.toLowerCase(), "Mode: " + scope.mode,
    "Interval (minutes): " + scope.intervalMinutes, "Portfolio hash: " + scope.portfolioHash?.toLowerCase());
  lines.push("This signature controls monitoring only. No transaction, transfer or financial grant is authorized.", "Expires: " + value.expiresAt);
  const nonce = value.message.split("\n").at(-1);
  return Boolean(nonce && /^Request: [0-9a-f]{48}$/.test(nonce) && value.message === [...lines, nonce].join("\n"));
}
