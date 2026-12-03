"use client";
import { AssetIcon } from "@/components/marks";
import { useState } from "react";
import { Button } from "@/components/ui/core";
import { CAPABILITIES } from "@/lib/portfolio/capabilities";
import { draftExamples, proposePortfolio, type DraftProposal } from "@/lib/intelligence/draft";
import type { EnvironmentKey, PortfolioDraft } from "@/lib/portfolio/plan";

type Props = {
  environment: EnvironmentKey;
  restoring: boolean;
  existing: boolean;
  onClose(): void;
  onApply(draft: PortfolioDraft): void;
};

export function DraftPlanner({environment, existing, restoring, onClose, onApply}: Props) {
  const [text, setText] = useState("");
  const [proposal, setProposal] = useState<DraftProposal | null>(null);
  const edit = (value: string) => { setText(value); setProposal(null); };
  const draft = proposal?.ok ? proposal.draft : null;
  const catalogue = CAPABILITIES[environment];
  return <section className="mx-auto max-w-2xl space-y-6 pb-12" data-testid="draft-planner">
    <p className="text-sm font-medium text-muted">Portfolio Builder · {environment === "mainnet" ? "Mainnet" : "Testnet"}</p>
    <h1 className="headline">Build with Sentinel AI</h1>
    <p className="lede">Describe how much you want to invest and how to divide it. You can edit every choice in the Builder.</p>
    <p className="border-l-2 border-line-strong pl-3 text-sm text-muted">Local planning demo. Rules interpret your words on this device. Hosted AI is unavailable.</p>
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); setProposal(proposePortfolio(text,environment,Date.now().toString(36))); }}>
      <label className="block font-medium" htmlFor="plan-objective">Your investment plan</label>
      <textarea id="plan-objective" rows={4} maxLength={2000} value={text} onChange={e => edit(e.target.value)} placeholder={draftExamples[environment]} className="w-full rounded-card border border-line-strong bg-surface p-4 text-base"/>
      <button type="button" className="block min-h-11 text-sm font-medium underline underline-offset-4" onClick={() => edit(draftExamples[environment])}>Use an example plan</button>
      <details className="text-sm text-muted"><summary className="cursor-pointer py-2">What else can I include?</summary>
        <p>Try “Split $500 equally between {environment === "mainnet" ? "USDC and WOKB" : "mUSDC and mWOKB"}”, “Keep at least 10% liquid”, “Use rules”, “Limit transaction costs to 1%”, or “Sentinel Signals $100 with $20 per position and at least $50000 liquidity”. For operation preferences, try “Consider swaps of {environment === "mainnet" ? "WOKB" : "mWOKB"} up to 1 per call and 3 total”. Limits use units of the input asset.</p></details>
      <Button type="submit" disabled={!text.trim()}>Preview draft</Button>
    </form>
    {proposal && !proposal.ok && <p role="alert" className="rounded-control border border-line p-3">{proposal.message}</p>}
    {proposal?.ok && draft && <section aria-label="Proposed portfolio" aria-live="polite" className="space-y-4 rounded-widget border border-line bg-surface p-5 sm:p-7">
      <h2 className="section-title">Your proposed portfolio</h2>
      <p className="text-sm text-muted">{draft.targetAmount ? draft.displayCurrency + " " + draft.targetAmount + " · Wallet funding selected for review" : "No target budget set"}</p>
      <ul className="divide-y divide-line border-y border-line">{draft.allocations.map(a => <li key={a.assetId} className="flex items-center justify-between gap-3 py-3"><span className="flex flex-wrap items-center gap-2"><AssetIcon assetId={a.assetId} size={22}/>{catalogue.assets.find(item => item.id === a.assetId)?.symbol ?? a.assetId}<small className="ml-2 text-muted">{a.strategy.choice === "planned" ? a.strategy.category + " · planned" : "Hold"}</small></span><b className="num">{a.weightBps / 100}%</b></li>)}
      {draft.reserveBps > 0 && <li className="flex justify-between py-3">Reserve <b>{draft.reserveBps/100}%</b></li>}</ul>
      <p className="text-sm">{catalogue.management.find(m => m.id === draft.management.method)?.label} · {draft.automation.rebalancingEnabled ? draft.automation.checkCadence + " rebalancing at " + draft.automation.maxDriftBps/100 + "% drift" : "Rebalancing off"} · Cost limit {draft.automation.maxTransactionCostBps/100}%</p>
      {draft.automation.minLiquidReserveBps > 0 && <p className="text-sm">Minimum liquid reserve · {draft.automation.minLiquidReserveBps / 100}%</p>}
      {draft.alpha && <p className="text-sm">Read-only trending research · {draft.displayCurrency} {draft.alpha.maxCapitalDisplay} budget · {draft.alpha.maxPositionDisplay} per position · USD {draft.alpha.minExecutableLiquidityUsd} minimum liquidity. Review token age, concentration and other limits in Automation.</p>}
      <p className="text-sm text-muted">{draft.operationPreferences?.length ?? 0} operation preferences. Opening this draft grants no financial or agent permissions.</p>
      {proposal.feasibility.plannedComponents.length > 0 && <details className="text-sm"><summary className="cursor-pointer py-2">Planned capabilities</summary>{proposal.feasibility.plannedComponents.join(", ")}</details>}
      <Button type="button" disabled={restoring} onClick={() => onApply(draft)}>{existing ? "Replace saved draft and review" : "Open in Portfolio Builder"}</Button>
    </section>}
    <Button type="button" variant="ghost" onClick={onClose}>Back to manual Builder</Button>
  </section>;
}
