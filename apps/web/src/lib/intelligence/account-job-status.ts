import type { JobHistory } from "./job-history.ts";

/** Counts cover the returned, scope-validated decision window. A receipt can appear in more than one poll. */
export function accountJobStatus(history: JobHistory) {
  const receipts = new Set<string>();
  let skipped = 0;
  for (const decision of history.decisions) {
    if (decision.outcome === "executed" && decision.receiptStatus === "success" && decision.blockNumber && decision.txHash) {
      receipts.add(decision.txHash.toLowerCase());
    }
    if (["no-op","blocked-duplicate","blocked-overlap"].includes(decision.outcome)) skipped++;
  }
  return { evaluated:history.decisions.length, skipped, executed:receipts.size };
}
