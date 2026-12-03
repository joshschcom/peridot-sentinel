"use client";
import { useEffect, useRef, useState } from "react";
import type { Hash } from "viem";
import { Button } from "@/components/ui/core";
import { TxFeedback } from "@/components/domain/tx-feedback";
import { useChainTx } from "@/hooks/use-chain-tx";
import { useWriteGate } from "@/hooks/use-wallet";
import { explorerTxUrl } from "@/lib/chains";
import { inspectAgentRevocation, reviewedAgentRevocation, revocationData, type GrantScope } from "@/services/chain/agent-revocation";

type Props={scope:GrantScope;close:()=>void;onVerified:(block:bigint)=>void};
export function AgentRevocationReview({scope,close,onVerified}:Props) {
  const gate=useWriteGate("account");
  const tx=useChainTx();
  const lock=useRef(false);
  const [busy,setBusy]=useState(false);
  const [ready,setReady]=useState(false);
  const [hash,setHash]=useState<Hash|null>(null);
  const [terminal,setTerminal]=useState(false);
  const [message,setMessage]=useState("");
  const key=["sentinel","pending-revocation",1952,scope.owner,scope.account,scope.operator].join(":").toLowerCase();
  useEffect(()=>{
    try {
      const saved=sessionStorage.getItem(key);
      if(saved && /^0x[0-9a-f]{64}$/i.test(saved)) setHash(saved as Hash);
    } catch { /* Storage is optional for the current review. */ }
    setReady(true);
  },[key]);
  const remember=(submitted:Hash)=>{
    setHash(submitted);
    try {sessionStorage.setItem(key,submitted);} catch { /* This review still retains the hash in memory. */ }
  };
  const inspect=async (submitted:Hash)=>{
    try{
      const result=await inspectAgentRevocation(scope,submitted);
      if(result.state==="pending") {setMessage("Awaiting a confirmed testnet receipt.");return;}
      if(result.state==="not-cleared") {setMessage("The receipt block still shows a permission or budget.");return;}
      setTerminal(true);
      try {sessionStorage.removeItem(key);} catch { /* Optional browser cache. */ }
      if(result.state==="reverted") {setMessage("The transaction reverted on testnet.");return;}
      setMessage(`No permission or budget remained at block ${result.block.toLocaleString("en-US")}.`);
      onVerified(result.block);
    }catch{ setMessage("Receipt or account state unavailable. Recheck the submitted transaction."); }
  };
  const submit=async()=>{
    if(!ready || lock.current || hash || !gate.allowed) return;
    lock.current=true;setBusy(true);setMessage("");
    try {
      const result=await tx.run(reviewedAgentRevocation(scope,remember),"Transaction receipt received.");
      const submitted=result.hashes[0];
      if(submitted){remember(submitted);await inspect(submitted);}
    } catch {setMessage("Check the transaction feedback for this request.");}
    finally {lock.current=false;setBusy(false);}
  };
  const recheck=async()=>{
    if(!hash || lock.current) return;
    lock.current=true;setBusy(true);
    try {await inspect(hash);} finally {lock.current=false;setBusy(false);}
  };
  const explorer=hash && explorerTxUrl(1952,hash);
  return <section className="space-y-3 rounded-control border border-line p-4 text-sm" aria-label="Review revocation">
    <h4 className="font-semibold">Review operator revocation</h4>
    <p>Remove this operator’s permissions on one lending account. The owner signs one transaction on X Layer testnet.</p>
    <dl className="space-y-2 break-all text-xs">
      <div><dt className="text-muted">Owner</dt><dd>{scope.owner}</dd></div>
      <div><dt className="text-muted">Lending account</dt><dd>{scope.account}</dd></div>
      <div><dt className="text-muted">Operator to revoke</dt><dd>{scope.operator}</dd></div>
    </dl>
    <details><summary className="cursor-pointer">Transaction details</summary><p className="mt-2 break-all font-mono text-xs">revokeOperator(address) · {revocationData(scope)}</p></details>
    <div className="flex flex-wrap gap-2">
      {!hash && <Button variant="danger" size="sm" disabled={!ready || busy || !gate.allowed} onClick={()=>void submit()}>Confirm in wallet</Button>}
      {hash && !terminal && <Button variant="secondary" size="sm" disabled={busy} onClick={()=>void recheck()}>Recheck receipt and permission</Button>}
      <Button variant="ghost" size="sm" disabled={busy} onClick={close}>{hash?"Close":"Cancel"}</Button>
    </div>
    {!gate.allowed && !hash && <p className="text-muted">{gate.message}</p>}
    {!hash && <TxFeedback state={tx.state} chainId={1952}/>}
    {hash && explorer && <a className="block break-all text-xs underline" href={explorer} target="_blank" rel="noreferrer">Submitted transaction · {hash}</a>}
    {(message || hash) && <p role="status">{message || "Awaiting receipt and account verification."}</p>}
  </section>;
}
