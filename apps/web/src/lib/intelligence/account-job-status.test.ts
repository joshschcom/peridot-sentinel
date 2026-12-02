import assert from "node:assert/strict";
import test from "node:test";
import { readJobHistory } from "./job-history.ts";
import { accountJobStatus } from "./account-job-status.ts";

test("only account-scoped decisions and distinct successful execution receipts count",()=>{
  const scope={chainId:1952,account:"0x"+"1".repeat(40),operator:"0x"+"2".repeat(40),portfolioHash:null};
  const job={...scope,jobId:"job",lastEvaluatedAt:null,nextRunAt:null,state:"paused"};
  const txHash="0x"+"a".repeat(64);
  const rows=["no-op","blocked-duplicate","blocked-policy","simulated","executed","executed"].map((outcome,index)=>({
    ...scope,jobId:job.jobId,decisionId:String(index),evaluatedAt:1711111111000+index,outcome,
    receiptStatus:outcome==="executed"?"success":null,txHash:outcome==="executed"?txHash:null,blockNumber:"5",
  }));
  const history=readJobHistory({schemaVersion:1,job,decisions:rows},scope);
  assert.ok(history);
  assert.deepEqual(accountJobStatus(history),{evaluated:6,skipped:2,executed:1});
  assert.deepEqual(accountJobStatus({...history,decisions:[]}),{evaluated:0,skipped:0,executed:0});
  assert.equal(readJobHistory({schemaVersion:1,job,decisions:[{...rows[4],receiptStatus:null}]},scope),null);
});
