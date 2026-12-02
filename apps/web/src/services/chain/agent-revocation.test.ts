import assert from "node:assert/strict";
import test from "node:test";
import { decodeFunctionData, encodeFunctionResult, type Hash, type Address, type Hex } from "viem";
import { SentinelAccountAbi } from "@peridot/chain-config";
import { inspectAgentRevocation, reviewedAgentRevocation, revocationData } from "./agent-revocation.ts";

const address=(n:number)=>("0x"+n.toString(16).padStart(40,"0")) as Address;
const scope={owner:address(1),account:address(2),operator:address(3)};
const hash=("0x"+"1".repeat(64)) as Hash;

test("one reviewed operator call, pending hash, reverted receipt and exact mined scope",async()=>{
  const original=globalThis.fetch;
  let chain=1952,mask=8,owner=scope.owner,outcome:"success"|"reverted"|"pending"="success";
  let input=revocationData(scope),recipient=scope.account,readingReceipt=false;
  const methods=new Set<string>();
  globalThis.fetch=async (_url,options)=>{
    const q=JSON.parse(String(options?.body)) as {id:number;method:string;params:unknown[]};
    methods.add(q.method);
    let result:unknown;
    if(q.method==="eth_chainId") result="0x"+chain.toString(16);
    else if(q.method==="eth_blockNumber") result="0x44";
    else if(q.method==="eth_getTransactionReceipt") {
      assert.deepEqual(q.params,[hash]);
      result=outcome==="pending" ? null : {transactionHash:hash,status:outcome==="success"?"0x1":"0x0",to:recipient,from:scope.owner,blockNumber:"0x35",logs:[]};
    } else if(q.method==="eth_getTransactionByHash"){
      assert.deepEqual(q.params,[hash]);result={hash,to:recipient,from:scope.owner,input};
    } else {
      assert.equal(q.method,"eth_call");
      assert.equal(q.params[1],readingReceipt?"0x35":"0x44");
      const call=q.params[0] as {data:Hex;to:Address};assert.equal(call.to,scope.account);
      const decoded=decodeFunctionData({abi:SentinelAccountAbi,data:call.data});
      if(decoded.functionName==="owner") result=encodeFunctionResult({abi:SentinelAccountAbi,functionName:"owner",result:owner});
      else {
        assert.equal(decoded.functionName,"operators");assert.deepEqual(decoded.args,[scope.operator]);
        result=encodeFunctionResult({abi:SentinelAccountAbi,functionName:"operators",result:[mask,mask?1n:0n,mask?100n:0n]});
      }
    }
    return Response.json({jsonrpc:"2.0",id:q.id,result});
  };
  try {
    const [step]=reviewedAgentRevocation(scope);
    assert.ok(step);
    const context={wallet:scope.owner,receipts:[]};
    const call=await step.build(context);
    assert.ok(call);assert.equal(call.address,scope.account);assert.equal(call.functionName,"revokeOperator");
    assert.deepEqual(call.args,[scope.operator]);assert.deepEqual(call.reviewed,{from:scope.owner,data:input});
    await assert.rejects(step.build({...context,wallet:address(4)}),/wallet changed/);
    owner=address(5);await assert.rejects(step.build(context),/does not own/);owner=scope.owner;
    mask=0;await assert.rejects(step.build(context),/already has no permission/);
    chain=196;await assert.rejects(step.build(context),/testnet/);chain=1952;
    readingReceipt=true;
    outcome="pending";assert.deepEqual(await inspectAgentRevocation(scope,hash),{state:"pending"});
    outcome="reverted";assert.deepEqual(await inspectAgentRevocation(scope,hash),{state:"reverted",block:53n});
    outcome="success";assert.deepEqual(await inspectAgentRevocation(scope,hash),{state:"cleared",block:53n});
    mask=8;assert.deepEqual(await inspectAgentRevocation(scope,hash),{state:"not-cleared",block:53n});
    recipient=address(6);await assert.rejects(inspectAgentRevocation(scope,hash),/does not match/);recipient=scope.account;
    input=revocationData({...scope,operator:address(8)});await assert.rejects(inspectAgentRevocation(scope,hash),/does not match/);
    assert.deepEqual([...methods].sort(),["eth_blockNumber","eth_call","eth_chainId","eth_getTransactionByHash","eth_getTransactionReceipt"].sort());
  } finally {globalThis.fetch=original;}
});
