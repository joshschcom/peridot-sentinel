import { createPublicClient, http, isAddressEqual, zeroAddress } from "viem";
import { SentinelAccountAbi } from "@peridot/chain-config";
import { xLayerTestnet } from "../../lib/chains.ts";
import { boundedRead } from "../../lib/portfolio/read-deadline.ts";
import type { Address } from "../types.ts";
import type { readPortfolioBalances } from "./portfolio-balances.ts";

type Snapshot = Awaited<ReturnType<typeof readPortfolioBalances>>;
export function grantStatus(mask:number,remaining:bigint,expiry:bigint,observedMs:number) {
  if (mask === 0) return "No permission";
  if (expiry <= BigInt(Math.floor(observedMs/1000))) return "Expired";
  return remaining === 0n ? "Budget spent" : "Granted";
}
export function grantOperations(mask:number) {
  if (mask === 0) return "None";
  if ((mask & ~12) !== 0) return "Unrecognized permission mask";
  return [mask & 4 ? "Borrow" : "",mask & 8 ? "Repay" : ""].filter(Boolean).join(" and ");
}

/** The account list and debt-token metadata come exclusively from the verified Portfolio balance snapshot. */
export function readAgentPermissions(snapshot:Snapshot,owner:Address,operator:Address,signal:AbortSignal) {
  return boundedRead(async requestSignal=>{
    if (!isAddressEqual(snapshot.owner,owner) || isAddressEqual(operator,zeroAddress)) throw new Error("Invalid account scope.");
    const rpc=createPublicClient({chain:xLayerTestnet,transport:http(xLayerTestnet.rpcUrls.default.http[0],{retryCount:0,fetchOptions:{signal:requestSignal}})});
    if (await rpc.getChainId() !== 1952) throw new Error("Testnet identity could not be verified.");
    return Promise.all(snapshot.accounts.map(async row=>{
      const at={address:row.account,abi:SentinelAccountAbi,blockNumber:snapshot.block} as const;
      const [observedOwner,[mask,remaining,expiry]]=await Promise.all([
        rpc.readContract({...at,functionName:"owner"}),rpc.readContract({...at,functionName:"operators",args:[operator]}),
      ]);
      if(!isAddressEqual(observedOwner,owner)) throw new Error("Account ownership changed.");
      return {account:row.account,market:row.index,token:row.debtAsset,mask,remaining,expiry,
        status:grantStatus(mask,remaining,expiry,snapshot.timestamp)};
    }));
  },14000,signal);
}
