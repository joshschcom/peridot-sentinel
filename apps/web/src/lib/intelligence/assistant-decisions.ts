import type { MonitorSnapshot } from "../runner-status.ts";
import { outcomeLabel, type JobHistory } from "./job-history.ts";

const monitorMeanings:Record<MonitorSnapshot["decisions"][number]["state"],string>={
  proposal:"A repayment candidate was recorded. Review rechecks current debt, available funds and remaining authority.",
  "no-action":"The evaluation finished without creating a new proposal.",
  expired:"The operator grant had passed its expiry at evaluation time.",
  revoked:"The runner observed no active permission for this operator at that block. This observation does not identify a revocation transaction.",
  unavailable:"Required account, price or scope data could not be verified.",
};
const jobMeanings:Record<JobHistory["decisions"][number]["outcome"],string>={
  executed:"The decision has a successful mined receipt.",
  simulated:"The runner evaluated a simulation. No execution receipt is recorded for it.",
  "no-op":"The evaluation found no eligible action.",
  "blocked-duplicate":"The run matched an existing decision, so the duplicate was skipped.",
  "blocked-overlap":"An overlapping operation prevented another run.",
  "blocked-policy":"The action exceeded or conflicted with the verified policy.",
  "blocked-stale":"One or more required observations were stale.",
  "blocked-revoked":"The operator permission check failed. The decision alone cannot identify a revocation transaction.",
  "blocked-expired":"The authority used for the proposed action expired.",
  "blocked-budget":"The requested amount was outside the available permission budget.",
  "paused-after-revert":"The runner paused after a reverted operation. Review the receipt and current policy before resuming.",
  "rpc-error":"The chain read was unavailable, so no successful operation can be confirmed.",
};
export function explainDecisions(snapshot: MonitorSnapshot, history:JobHistory|null): string[] {
  const lines:string[]=[];
  const decision=snapshot.decisions.reduce<MonitorSnapshot["decisions"][number]|null>((last,row)=>
    !last || Date.parse(row.observedAt)>Date.parse(last.observedAt) ? row : last,null);
  if(decision) {
    lines.push(`Proposal runner · ${decision.observedAt}${decision.blockNumber ? " · block "+decision.blockNumber : ""}. ${monitorMeanings[decision.state]}`);
    if(decision.state!=="revoked") lines.push(`Reported reason: ${decision.reason}`);
  } else lines.push("The authenticated snapshot contains no proposal-runner decisions.");
  const job=history?.job;
  if(history && job?.account.toLowerCase()===snapshot.account.toLowerCase() && job.operator.toLowerCase()===snapshot.operator.toLowerCase() && job.chainId===snapshot.chainId && job.portfolioHash===snapshot.portfolioHash) {
    const row=history.decisions.reduce<JobHistory["decisions"][number]|null>((latest,entry)=>!latest || entry.evaluatedAt>latest.evaluatedAt ? entry : latest,null);
    if(row) lines.push(`Job runner · ${new Date(row.evaluatedAt).toISOString()} · ${outcomeLabel(row.outcome)}. ${jobMeanings[row.outcome]}${row.outcome==="executed" ? " Block "+row.blockNumber+" · "+row.txHash : ""}`);
  }
  lines.push(snapshot.status==="monitoring" && snapshot.nextEvaluationAt ? `At the time of this snapshot, its next proposal check was scheduled for ${snapshot.nextEvaluationAt}.` : `Snapshot status: ${snapshot.status}. No upcoming proposal check is confirmed.`);
  return lines;
}
