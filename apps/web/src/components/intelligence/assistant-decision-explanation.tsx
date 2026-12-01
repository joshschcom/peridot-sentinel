import type { MonitorSnapshot } from "@/lib/runner-status";
import type { JobHistory } from "@/lib/intelligence/job-history";
import { explainDecisions } from "@/lib/intelligence/assistant-decisions";

export function AssistantDecisionExplanation({snapshot,history}:{snapshot:MonitorSnapshot;history:JobHistory|null}) {
  return <details className="rounded-card border border-line p-4 text-sm" data-testid="assistant-decision-explanation">
    <summary className="cursor-pointer font-semibold">Explain the latest decisions</summary>
    <p className="mt-2 text-xs text-muted">Sentinel AI · deterministic · owner-verified testnet response</p>
    <ul className="mt-2 space-y-2">{explainDecisions(snapshot,history).map((line,i)=><li className="break-words" key={i}>{line}</li>)}</ul>
  </details>;
}
