import { SentinelAccountAbi } from "@peridot/chain-config";
import { encodeFunctionData, isAddressEqual, type Hash, TransactionReceiptNotFoundError } from "viem";
import type { Address } from "../types.ts";
import { WRITE_CHAIN_ID } from "../../lib/chains.ts";
import { client } from "./client.ts";
import { revokeOperatorPlan } from "./plans.ts";
import type { TxPlanStep } from "./tx.ts";

export interface GrantScope { owner:Address; account:Address; operator:Address }
export function revocationData(scope:GrantScope) {
  return encodeFunctionData({abi:SentinelAccountAbi,functionName:"revokeOperator",args:[scope.operator]});
}

async function currentGrant(scope:GrantScope,blockNumber?:bigint) {
  const rpc=client();
  if (WRITE_CHAIN_ID!==1952 || await rpc.getChainId()!==1952) throw new Error("A verified X Layer testnet connection is required.");
  const block=blockNumber ?? await rpc.getBlockNumber({cacheTime:0});
  const at={abi:SentinelAccountAbi,address:scope.account,blockNumber:block} as const;
  const [owner,grant]=await Promise.all([
    rpc.readContract({...at,functionName:"owner"}),rpc.readContract({...at,functionName:"operators",args:[scope.operator]}),
  ]);
  if(!isAddressEqual(owner,scope.owner)) throw new Error("The current wallet does not own this account.");
  return grant;
}

/** Wrap the standard owner action with the sender and calldata displayed in this exact review. */
export function reviewedAgentRevocation(scope:GrantScope,onBroadcast?:(hash:Hash)=>void):TxPlanStep[] {
  const step=revokeOperatorPlan(scope.account,scope.operator)[0]!;
  return [{...step,onBroadcast,build:async context=>{
    if(!isAddressEqual(scope.owner,context.wallet)) throw new Error("The wallet changed. Review the revocation again.");
    const [mask]=await currentGrant(scope);
    if(mask===0) throw new Error("This operator already has no permission on the account.");
    const call=await step.build(context);
    if(!call || !isAddressEqual(call.address,scope.account)) throw new Error("The account differs from the review.");
    return {...call,reviewed:{from:scope.owner,data:revocationData(scope)}};
  }}];
}

/** Reads only. A timeout or an unmined hash does not authorize another submission. */
export async function inspectAgentRevocation(scope:GrantScope,hash:Hash) {
  const rpc=client();
  if (WRITE_CHAIN_ID!==1952 || await rpc.getChainId()!==1952) throw new Error("Wrong network.");
  const receipt=await rpc.getTransactionReceipt({hash}).catch(error=>{
    if(error instanceof TransactionReceiptNotFoundError) return null;
    throw error;
  });
  if(!receipt) return {state:"pending"} as const;
  const transaction=await rpc.getTransaction({hash});
  if(receipt.transactionHash!==hash || !receipt.to || !transaction.to || !isAddressEqual(receipt.to,scope.account) ||
     !isAddressEqual(receipt.from,scope.owner) || !isAddressEqual(transaction.to,scope.account) ||
     !isAddressEqual(transaction.from,scope.owner) || transaction.input.toLowerCase()!==revocationData(scope).toLowerCase()) {
    throw new Error("This transaction does not match the reviewed revocation.");
  }
  if(receipt.status==="reverted") return {state:"reverted",block:receipt.blockNumber} as const;
  const [mask,remaining,expiry]=await currentGrant(scope,receipt.blockNumber);
  return {state:mask===0 && remaining===0n && expiry===0n ? "cleared" : "not-cleared",block:receipt.blockNumber} as const;
}
