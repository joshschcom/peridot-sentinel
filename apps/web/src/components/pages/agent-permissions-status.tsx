"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getAddress, isAddress, zeroAddress } from "viem";
import { Button } from "@/components/ui/core";
import { parseJudgeCampaign } from "@/lib/judge";
import { RAW_CONFIG } from "@/generated/config";
import { formatAmount } from "@/lib/amount";
import { shortAddress } from "@/lib/format";
import { readPortfolioBalances } from "@/services/chain/portfolio-balances";
import { grantOperations, readAgentPermissions } from "@/services/chain/agent-permissions";
import { AgentRevocationReview } from "./agent-revocation-review";
import type { GrantScope } from "@/services/chain/agent-revocation";
import type { Address } from "@/services/types";

const source=RAW_CONFIG.judge;
const campaign=parseJudgeCampaign(source.json,source.file,source.activity,source.activityFile);
const publishedOperator=campaign.status==="ok" ? campaign.value.operator : null;

export function AgentPermissionsStatus({owner}:{owner:Address}) {
  const [operator,setOperator]=useState<Address|null>(publishedOperator);
  const [input,setInput]=useState("");
  const [review,setReview]=useState<GrantScope|null>(null);
  const [cleared,setCleared]=useState<{account:Address;operator:Address;block:bigint}|null>(null);
  const valid=isAddress(input) && input.toLowerCase()!==zeroAddress;
  const snapshot=useQuery({queryKey:["portfolio-balances",1952,owner],queryFn:({signal})=>readPortfolioBalances(owner,signal),retry:false});
  const grants=useQuery({queryKey:["agent-lending-permissions",1952,owner,operator,snapshot.data?.block.toString()],
    enabled:Boolean(snapshot.data && operator),retry:false,
    queryFn:({signal})=>readAgentPermissions(snapshot.data!,owner,operator!,signal)});
  const failed=snapshot.isError || grants.isError;
  const refresh=async()=>{
    const result=await snapshot.refetch();
    if(!result.isError && result.data?.block===snapshot.data?.block && operator) await grants.refetch();
  };
  return <section id="lending-permissions" className="scroll-mt-24 space-y-3 rounded-card border border-line p-4 text-sm" aria-label="Lending permissions" data-testid="agent-lending-permissions">
    <h3 className="font-semibold">Lending permissions</h3>
    {operator && <p className="break-all text-xs text-muted">{operator===publishedOperator?"Published testnet operator":"Selected operator"} · {operator}</p>}
    <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();if(valid && !review){setOperator(getAddress(input));setReview(null);}}}>
      <label className="min-w-0 flex-1"><span className="sr-only">Operator address</span><input className="h-10 w-full rounded-control border border-line px-3" value={input} placeholder="Check another operator (0x…)" autoComplete="off" onChange={e=>setInput(e.target.value)}/></label>
      <Button type="submit" size="sm" variant="secondary" disabled={!valid || Boolean(review)}>Check</Button>
    </form>
    {operator && (snapshot.isPaused || grants.isPaused ? <p>Offline · permission status unavailable.</p> : failed ? <p>Permission status unavailable. <button className="underline" onClick={()=>void refresh()}>Retry</button></p> : grants.data && snapshot.data ? <>
      <p className="text-xs text-muted">Onchain at block {snapshot.data.block.toLocaleString("en-US")} · {new Date(snapshot.data.timestamp).toISOString().slice(0,19).replace("T"," ")} UTC</p>
      {grants.data.length ? <ul className="divide-y divide-line">{grants.data.map(row=>{
        const receipt = cleared?.account === row.account && cleared.operator === operator && cleared.block >= snapshot.data!.block ? cleared : null;
        return <li key={row.account} className="space-y-1 py-3">
        <p className="font-medium">Market #{row.market} · {shortAddress(row.account)}</p>
        <p>{receipt ? `No permission · verified at block ${receipt.block.toLocaleString("en-US")}` : <>{row.status}{row.mask!==0 && <> · {grantOperations(row.mask)}</>}</>}</p>
        {!receipt && row.mask!==0 && <p className="text-muted">{formatAmount(row.remaining,row.token.decimals,{maxFractionDigits:row.token.decimals})} {row.token.symbol} remaining · Expiry {row.expiry<=253402300799n?new Date(Number(row.expiry)*1000).toISOString().slice(0,19).replace("T"," ")+" UTC":"outside display range"}</p>}
        {!receipt && row.mask!==0 && <Button size="sm" variant="secondary" disabled={Boolean(review)} onClick={()=>setReview({owner,account:row.account,operator})}>Review revocation</Button>}
      </li>;})}</ul> : <p>No verified lending accounts for this wallet.</p>}
    </> : <p role="status">Reading testnet permissions…</p>)}
    {review && <AgentRevocationReview key={review.account+review.operator} scope={review} onVerified={block=>{setCleared({account:review.account,operator:review.operator,block});void refresh();}} close={()=>setReview(null)}/>}
  </section>;
}
