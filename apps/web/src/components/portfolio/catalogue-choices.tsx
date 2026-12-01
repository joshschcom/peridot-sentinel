"use client";
import {useRef} from "react";
import Link from "next/link";
import {CONSUMER_STRATEGIES, type ConsumerStrategy} from "@/lib/consumer-strategies";
import {Button} from "@/components/ui/core";
import {assetOf, strategyKey, strategyOptions, type StepProps} from "./model";

export function CatalogueChoices({draft,update,view,env,imported,go,picked,onPick}:StepProps & {picked:ConsumerStrategy|null;onPick:(product:ConsumerStrategy)=>void}) {
  const picker = useRef<HTMLDetailsElement>(null);
  const available = CONSUMER_STRATEGIES.filter(p=>p.destination==="builder" && (p.network==="both" || p.network===env));
  const matches = picked && (picked.network === "both" || picked.network === env) ? draft.allocations.flatMap(row=>{
    const asset=assetOf(view,row.assetId);
    if (!asset || asset.chainId!==view.chainId || (picked.assetIds && !picked.assetIds.includes(asset.id))) return [];
    const key=picked.profile ? "curated:"+picked.profile : "planned:"+picked.categoryId;
    const match=strategyOptions(asset,view,imported).find(opt=>opt.key===key);
    return match ? [{asset,match,selected:strategyKey(row.strategy)===key}] : [];
  }) : [];
  return <section className="space-y-3 rounded-card border border-line p-4" aria-label="Portfolio strategy catalogue">
    {picked && <div className="space-y-2" data-testid="builder-catalogue-selection">
      <h3 className="text-lg font-semibold">{picked.name}</h3>
      <p className="text-sm text-muted">{picked.description}</p>
      {picked.network!=="both" && picked.network!==env ? <p className="text-sm">Available to plan on X Layer {picked.network}. Your current plan uses {env}.</p>
      : picked.slug==="balanced-portfolio" ? <Button size="sm" variant="secondary" onClick={()=>go("1")}>Edit target allocation</Button>
      : picked.slug==="stay-balanced" ? <>
        <p className="text-sm">Planning preference · current drift threshold {draft.automation.maxDriftBps/100}%. Any future trade requires separate authorization.</p>
        <Button size="sm" variant="secondary" onClick={()=>{update(now=>({...now,automation:{...now.automation,rebalancingEnabled:true}}));go("3");}}>{draft.automation.rebalancingEnabled ? "Review rebalancing settings" : "Plan rebalancing"}</Button>
      </> : matches.length ? <>
        <p className="text-sm">{picked.profile ? "Add this template to a testnet allocation." : "Choose the asset for this planning preference."} Your target weights stay the same.</p>
        <div className="flex flex-wrap gap-2">{matches.map(({asset,match,selected})=><Button key={asset.id} variant="secondary" size="sm" disabled={selected} onClick={()=>update(now=>({...now,allocations:now.allocations.map(a=>a.assetId===asset.id ? {...a,strategy:match.strategy} : a)}))}>{selected ? "Added to " : "Add to "}{asset.symbol}</Button>)}</div>
      </> : <div className="space-y-2"><p className="text-sm">This plan needs a compatible allocation. {picked.assets}.</p><Button size="sm" variant="secondary" onClick={()=>go("1")}>Choose assets</Button></div>}
      <Link className="inline-flex min-h-11 items-center text-sm underline underline-offset-4" href={"/discover/"+picked.slug+"?from=builder&env="+env}>View product, fees and risks</Link>
    </div>}
    <details ref={picker} className={picked ? "border-t border-line pt-1" : undefined}>
      <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium">{picked ? "Choose another catalogue strategy" : "Choose from the strategy catalogue"}</summary>
      <div className="flex flex-wrap gap-2 pb-2">{available.map(p=><button type="button" key={p.slug} aria-pressed={p.slug===picked?.slug} className="min-h-11 rounded-full border border-line px-3 text-sm aria-pressed:border-fg aria-pressed:bg-subtle" onClick={()=>{onPick(p);if(picker.current) {picker.current.open=false;picker.current.querySelector("summary")?.focus();}}}>{p.name}</button>)}</div>
    </details>
  </section>;
}
