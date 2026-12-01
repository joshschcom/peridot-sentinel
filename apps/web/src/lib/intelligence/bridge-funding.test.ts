import {test} from "node:test";
import assert from "node:assert/strict";
import {readBridgeObservation,bridgeStages} from "./bridge-funding.ts";
const scope={chainId:1952,portfolioHash:"0x"+"1".repeat(64),account:"0x"+"2".repeat(40),settlementAsset:"0x"+"3".repeat(40)};
const row={schema:"sentinel.bridge-funding/v1",...scope,observedAt:"2026-03-01T10:00:00Z",ibanEnding:"9123",name:"private",stage:"funded",receipt:{chainId:1952,transactionHash:"0x"+"4".repeat(64),recipient:scope.account,asset:scope.settlementAsset,amountRaw:"50",status:"success"}};
test("supports all stages and projects only masked or confirmed details",()=>{
  for (const stage of Object.keys(bridgeStages)) {
    const result=readBridgeObservation({...row,stage},scope); assert.ok(result.state==="reported");
    assert.equal(result.ibanEnding,stage==="iban-issued"?"9123":null);
    assert.equal("name" in result,false);
    assert.equal(result.transactionHash,["funded","stablecoin-settled"].includes(stage)?row.receipt.transactionHash:null);
  }
});
test("rejects cross-account observations and incomplete or wrong-asset credits",()=>{
  for(const patch of [{stage:"unknown"},{account:scope.settlementAsset},{chainId:196},{portfolioHash:null},{receipt:null},
    ...[{asset:scope.account},{amountRaw:"0"},{recipient:scope.settlementAsset},{status:"pending"},{transactionHash:"0x00"}].map(r=>({receipt:{...row.receipt,...r}}))])
    assert.deepEqual(readBridgeObservation({...row,...patch},scope),{state:"unavailable"});
});
