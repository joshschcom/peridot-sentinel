import assert from "node:assert/strict";
import test from "node:test";
import { SentinelAccountAbi } from "@peridot/chain-config";
import { decodeFunctionData, encodeFunctionResult, zeroAddress, type Address, type Hex } from "viem";
import { grantOperations, grantStatus, readAgentPermissions } from "./agent-permissions.ts";

const address=(n:number)=>("0x"+n.toString(16).padStart(40,"0")) as Address;
const owner=address(1),operator=address(2),account=address(3);
const token={address:address(4),supplied:0n,idle:0n,decimals:6,symbol:"TEST"};
const snapshot={owner,block:42n,timestamp:1000,accounts:[{index:"4",account,borrowed:0n,collateral:token,debtAsset:token}]};

test("a direct lending lookup checks network, operator, block and wallet ownership",async()=>{
  const original=globalThis.fetch;
  let chain=1952,observedOwner=owner;
  globalThis.fetch=async (_url,options)=>{
    const q=JSON.parse(String(options?.body)) as {id:number;method:string;params:[{to:Address;data:Hex},string]};
    let result:unknown;
    if(q.method==="eth_chainId") result="0x"+chain.toString(16);
    else {
      assert.equal(q.method,"eth_call");
      assert.equal(q.params[0].to.toLowerCase(),account);
      assert.equal(q.params[1],"0x2a");
      const decoded=decodeFunctionData({abi:SentinelAccountAbi,data:q.params[0].data});
      if(decoded.functionName==="owner") result=encodeFunctionResult({abi:SentinelAccountAbi,functionName:"owner",result:observedOwner});
      else {
        assert.equal(decoded.functionName,"operators");
        assert.deepEqual(decoded.args,[operator]);
        result=encodeFunctionResult({abi:SentinelAccountAbi,functionName:"operators",result:[8,2_000_000n,100n]});
      }
    }
    return Response.json({jsonrpc:"2.0",id:q.id,result});
  };
  const signal=new AbortController().signal;
  try {
    assert.deepEqual(await readAgentPermissions(snapshot,owner,operator,signal),[{market:"4",account,token,mask:8,remaining:2_000_000n,expiry:100n,status:"Granted"}]);
    observedOwner=address(5);
    await assert.rejects(readAgentPermissions(snapshot,owner,operator,signal),/ownership/);
    chain=196;
    await assert.rejects(readAgentPermissions(snapshot,owner,operator,signal),/Testnet/);
    await assert.rejects(readAgentPermissions(snapshot,address(6),operator,signal),/scope/);
    await assert.rejects(readAgentPermissions(snapshot,owner,zeroAddress,signal),/scope/);
  } finally {globalThis.fetch=original;}
});

test("interpret zero, expired, exhausted and other operator grants precisely",()=>{
  assert.equal(grantStatus(0,0n,0n,1000),"No permission");
  assert.equal(grantStatus(8,1n,1n,1000),"Expired");
  assert.equal(grantStatus(8,0n,2n,1000),"Budget spent");
  assert.equal(grantOperations(12),"Borrow and Repay");
  assert.equal(grantOperations(1),"Unrecognized permission mask");
});
