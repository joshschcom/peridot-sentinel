"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useEnvironment } from "@/hooks/use-environment";
import { readDeviceDraft } from "@/lib/portfolio/device-draft";
import type { EnvironmentKey, PortfolioDraft } from "@/lib/portfolio/plan";
import { PriceRuleList } from "./price-rule-editor";
import { DraftYieldEstimate } from "./yield-estimate";

export function SavedPlanYield() {
  const {env} = useEnvironment();
  return <SavedEstimate key={env} environment={env}/>;
}

function SavedEstimate({environment}:{environment:EnvironmentKey}) {
  const [draft,setDraft] = useState<PortfolioDraft|null>(null);
  useEffect(()=>{
    function restore() {
      try { setDraft(readDeviceDraft(localStorage,environment)); }
      catch { setDraft(null); }
    }
    restore();
    window.addEventListener("pageshow",restore);
    window.addEventListener("storage",restore);
    return ()=>{
      window.removeEventListener("pageshow",restore);
      window.removeEventListener("storage",restore);
    };
  },[environment]);
  if (!draft?.allocations.length) return null;
  return <div className="mt-8 max-w-3xl space-y-4">
    <DraftYieldEstimate draft={draft} scope={`Saved plan · ${draft.name}. Based on target allocations.`}/>
    {draft.priceRules?.length ? <div>
      <PriceRuleList rules={draft.priceRules}/>
      <Link href="/portfolio/create?step=3" className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">Edit plan rules in Builder</Link>
    </div> : null}
  </div>;
}
