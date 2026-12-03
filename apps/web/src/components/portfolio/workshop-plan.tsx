"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AssetNetworkBadge } from "@/components/marks";
import { Button } from "@/components/ui/core";
import { useEnvironment } from "@/hooks/use-environment";
import { CAPABILITIES } from "@/lib/portfolio/capabilities";
import { readDeviceDraft, saveDeviceDraft } from "@/lib/portfolio/device-draft";
import { addDraftAsset, emptyDraft, serialiseDraft, toPortfolioConfig, type DraftStrategy, type EnvironmentKey, type PortfolioDraft } from "@/lib/portfolio/plan";
import { assetOf, strategyKey, strategyLabel } from "./model";
import { DraftPriceRules } from "./price-rule-editor";
import { DraftYieldEstimate } from "./yield-estimate";

const field = "mt-1.5 min-h-11 w-full rounded-control border border-line-strong bg-bg px-3 text-sm text-fg";
type WorkingPlan = { draft: PortfolioDraft; original: string | null };

function PlanEditor({ env }: { env: EnvironmentKey }) {
  const view = CAPABILITIES[env];
  const [work, setWork] = useState<WorkingPlan | null>(null);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    try {
      const original = readDeviceDraft(localStorage, env);
      setWork({ draft: original ?? emptyDraft(env, crypto.randomUUID()), original: original ? serialiseDraft(original) : null });
      setMessage("");
    } catch {
      setWork({ draft: emptyDraft(env, crypto.randomUUID()), original: null });
      setMessage("Device storage is unavailable. You can still explore an estimate.");
    }
    setReload(false);
  }, [env, revision]);
  if (!work) return <p role="status" className="text-sm text-muted">Opening your plan…</p>;
  const { draft } = work;
  function edit(changes: Partial<PortfolioDraft>) {
    setWork(current => current ? { ...current, draft: { ...current.draft, ...changes } } : current);
    setMessage("");
  }
  function save() {
    if (!work) return;
    const valid = toPortfolioConfig(work.draft);
    if (!valid.ok) { setMessage(valid.error); return; }
    try {
      const current = readDeviceDraft(localStorage, env);
      if ((current ? serialiseDraft(current) : null) !== work.original) {
        setReload(true);
        setMessage("The portfolio changed elsewhere. Reload the current plan before saving.");
        return;
      }
      saveDeviceDraft(localStorage, work.draft);
      setWork({ draft: work.draft, original: serialiseDraft(work.draft) });
      setMessage("Saved to your portfolio draft on this device.");
    } catch { setMessage("This browser could not save the plan. Your edits are still open."); }
  }
  return <section className="space-y-6" aria-labelledby="investment-plan-heading" data-testid="workshop-investment-plan">
    <div><h2 id="investment-plan-heading" className="section-title">Portfolio strategy</h2>
      <p className="mt-2 text-sm text-muted">Choose how your assets earn and when you would sell. Changes apply to your {env} portfolio draft when saved.</p></div>
    {draft.allocations.length === 0 ? <label className="block max-w-sm text-sm font-medium">First asset
      <select className={field} value="" onChange={e => {
        if (view.assets.some(asset => asset.id === e.target.value)) edit({ allocations: addDraftAsset(draft, e.target.value).allocations });
      }}><option value="" disabled>Choose an asset</option>{view.assets.filter(asset => env === "mainnet" ? asset.chainId !== 1952 : asset.chainId === view.chainId).map(asset => <option key={asset.id} value={asset.id}>{asset.symbol} · {asset.network}</option>)}</select></label> :
      <div className="space-y-5">
        <label className="block max-w-sm text-sm font-medium">Planned investment ({draft.displayCurrency})
          <input className={field} inputMode="decimal" value={draft.targetAmount} placeholder="Optional" maxLength={24} onChange={e => edit({ targetAmount: e.target.value })}/></label>
        <div className="divide-y divide-line border-y border-line">{draft.allocations.map(row => {
          const asset = assetOf(view, row.assetId);
          const isUsdc = env === "mainnet" && row.assetId === "xlayer-196:usdc";
          const choices: { label: string; strategy: DraftStrategy }[] = [{ label: "Hold", strategy: { choice: "hold" } }];
          if (isUsdc) choices.push({ label: "Lend with Aave", strategy: { choice: "planned", category: "lending" } }, { label: "Save with Spark", strategy: { choice: "planned", category: "vault-allocation" } });
          const key = strategyKey(row.strategy);
          if (!choices.some(c => strategyKey(c.strategy) === key)) choices.push({ label: strategyLabel(view, row.strategy), strategy: row.strategy });
          return <label key={row.assetId} className="grid items-center gap-2 py-3 text-sm sm:grid-cols-2"><span className="flex items-center gap-2"><AssetNetworkBadge assetId={row.assetId} size={28}/>{asset?.symbol ?? row.assetId} · {row.weightBps / 100}%</span>
            <select className={field} aria-label={'Product for ' + (asset?.symbol ?? row.assetId)} value={key} onChange={e => {
              const next = choices.find(c => strategyKey(c.strategy) === e.target.value);
              if (next) edit({ allocations: draft.allocations.map(a => a.assetId === row.assetId ? { ...a, strategy: next.strategy } : a) });
            }}>{choices.map(c => <option key={strategyKey(c.strategy)} value={strategyKey(c.strategy)}>{c.label}</option>)}</select></label>;
        })}</div>
        <DraftYieldEstimate draft={draft} scope="Workshop plan" />
        <DraftPriceRules draft={draft} onChange={rules => edit({ priceRules: rules })} />
        <div className="flex flex-wrap items-center gap-4"><Button onClick={save} disabled={reload}>Save portfolio plan</Button>
          {reload && <Button variant="secondary" onClick={() => setRevision(n => n + 1)}>Reload saved plan</Button>}
          <Link className="inline-flex min-h-11 items-center text-sm underline underline-offset-4" href="/portfolio/create?step=1">Open saved plan in Builder</Link></div>
        <p className="text-xs text-muted">Save your changes before leaving. Rule settings stay in the portfolio plan and grant no permission to trade.</p>
      </div>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}
export function WorkshopPlan() {
  const { env } = useEnvironment();
  return <PlanEditor key={env} env={env}/>;
}
