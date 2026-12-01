import test from "node:test";
import assert from "node:assert/strict";
import {aaveEvidenceFile,aavePilotReceipts} from "./aave-pilot-receipts.mjs";
const tx={id:"model-selected-supply",hash:"0x"+"7".repeat(64),block:"123",status:"success"};
const manifest={schema:"peridot-mainnet-aave-manifest-v1",chainId:196,status:"deployed",llmSession:{status:"executed-and-verified",evidenceFile:aaveEvidenceFile,transactions:[tx]}};
const receipt={...tx,dualRpcMatched:true,expectedStatus:"success"};
const packet={schema:"peridot-mainnet-aave-llm-execution-v1",chainId:196,transactions:[receipt]};
test("displays only an agreeing mined record, never a simulation or conflicting receipt",()=>{
  assert.equal(aavePilotReceipts(manifest,packet)[0].hash,tx.hash);
  for (const transactions of [[],[receipt,receipt],[{...receipt,dualRpcMatched:false}],[{...receipt,status:"reverted"}],[{...receipt,block:"122"}]]) {
    assert.deepEqual(aavePilotReceipts(manifest,{...packet,transactions,simulatedRejections:[receipt]}),[]);
  }
  assert.deepEqual(aavePilotReceipts({...manifest,status:"awaiting-founder-approval"},packet),[]);
});
