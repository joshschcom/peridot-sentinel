import {test} from "node:test";
import assert from "node:assert/strict";
import {readJobHistory,outcomeLabel} from "./job-history.ts";
const scope={chainId:1952,account:"0x"+"1".repeat(40),operator:"0x"+"2".repeat(40),portfolioHash:null};
const job={...scope,jobId:"job1",state:"active",lastEvaluatedAt:1700000000000,nextRunAt:1700001000000,triggerParams:"private"};
const decision={...scope,jobId:job.jobId,decisionId:"decision",evaluatedAt:1700000000000,outcome:"executed",txHash:"0x"+"b".repeat(64),receiptStatus:"success",blockNumber:"17000",observed:{private:true}};
const data={schemaVersion:1,job,decisions:[decision]};
test("private response binds job scope and strips internal fields",()=>{
  const history=readJobHistory(data,scope);
  assert.ok(history);
  assert.deepEqual(readJobHistory(history,scope),history);
  assert.equal("observed" in history.decisions[0]!,false);
  assert.equal("triggerParams" in history.job,false);
  for(const key of ["account","operator","portfolioHash","chainId"]) assert.equal(readJobHistory(data,{...scope,[key]:"other"}),null);
});
test("executed requires a successful mined receipt and matching unique decision",()=>{
  for(const patch of [{outcome:"unknown"},{account:scope.operator},{jobId:"another"},{txHash:null},{receiptStatus:null},{receiptStatus:"reverted"},{blockNumber:null}])
    assert.equal(readJobHistory({...data,decisions:[{...decision,...patch}]},scope),null);
  assert.equal(readJobHistory({...data,decisions:[decision,decision]},scope),null);
  assert.equal(outcomeLabel("simulated"),"Simulated");
  assert.equal(outcomeLabel("blocked-policy"),"Rejected");
  assert.equal(outcomeLabel("no-op"),"Skipped");
});
