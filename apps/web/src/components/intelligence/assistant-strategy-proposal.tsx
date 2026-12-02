"use client";
import { AssetIcon } from "@/components/marks";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/core";
import { CURATED, budgetAsset, type CheckedStrategy } from "@/lib/strategy";
import { saveRevision, type StrategyRevision } from "@/lib/strategy-revisions";
import { reviewProposal, suggestedLimits, type ProposalFields } from "@/lib/intelligence/assistant-proposal";

export function AssistantStrategyProposal({profile}:{profile:string|null}) {
  const [selected,select] = useState(CURATED.find(entry=>entry.template.profile===profile) ?? CURATED[0]);
  if (!selected) return null;
  return <details className="rounded-card border border-line p-4" data-testid="assistant-strategy-proposal">
    <summary className="cursor-pointer font-semibold">Draft a strategy proposal</summary>
    <p className="mt-2 text-sm text-muted">Start from a reviewed testnet template. Edit its limits before saving it in your local Strategy Workshop.</p>
    <label className="mt-3 block text-sm">Template<select className="mt-1 h-11 w-full rounded-control border border-line bg-bg px-2" value={selected.template.profile} onChange={event=>select(CURATED.find(entry=>entry.template.profile===event.target.value) ?? selected)}>{CURATED.map(entry=><option key={entry.hash} value={entry.template.profile}>{entry.template.name}</option>)}</select></label>
    <ProposalEditor key={selected.hash} entry={selected}/>
  </details>;
}
function ProposalEditor({entry}:{entry:CheckedStrategy}) {
  const template=entry.template, token=budgetAsset(template), symbol=token.symbol;
  const [fields,setFields]=useState(()=>suggestedLimits(template));
  const [revision,setRevision]=useState<StrategyRevision|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const result=reviewProposal(template,fields);
  const matches=Boolean(result.ok && revision?.hash===result.strategy.hash);
  async function save() {
    if(!result.ok || busy || matches) return;
    setBusy(true);setError("");
    try {
      const row=await saveRevision(result.strategy,revision?.series ?? crypto.randomUUID(),revision?.version ?? 0,revision?.hash ?? entry.hash);
      setRevision(row);
    } catch {setError("Local saving failed. Check whether browser storage is available and retry.");}
    finally {setBusy(false);}
  }
  const labels:Record<keyof ProposalFields,string>={
    name:"Proposal name", budget:`Total allowance (${symbol})`,
    rule:template.profile==="debt-protection-v1" ? "Debt repayment trigger (% LTV)" : `Per-swap cap (${symbol})`,
    duration:"Duration (seconds)",
  };
  return <div className="mt-3 space-y-3">
    <div className="grid gap-3 sm:grid-cols-2">{(Object.keys(labels) as Array<keyof ProposalFields>).map(key=><label key={key} className="text-sm">{key === "budget" && <AssetIcon chainId={template.chainId} address={token.address} size={18} className="mr-1 align-middle"/>}{labels[key]}
      <input className="mt-1 h-11 w-full rounded-control border border-line-strong bg-bg px-2" disabled={busy} inputMode={key==="name" ? "text" : key==="duration" ? "numeric" : "decimal"} value={fields[key]} maxLength={key==="name" ? 80 : 24} onChange={event=>{const value=event.target.value;setFields(previous=>({...previous,[key]:value}));setError("");}}/>
    </label>)}</div>
    <p className="text-sm text-muted" role="status">{!result.ok ? result.error : matches ? `Local version ${revision!.version} saved. No authority was granted.` : "Template limits validated. Saving creates a local version. Deployment and permission grants require separate review."}</p>
    <div className="flex flex-wrap items-center gap-3"><Button size="sm" onClick={()=>void save()} disabled={!result.ok || busy || matches} data-testid="assistant-save-proposal">{busy ? "Saving…" : matches ? "Saved" : "Save local proposal"}</Button>{revision && <Link className="text-sm underline underline-offset-4" href="/studio/strategies">Open Strategy Workshop</Link>}</div>
    {error && <p className="text-sm text-danger" role="alert">{error}</p>}
  </div>;
}
