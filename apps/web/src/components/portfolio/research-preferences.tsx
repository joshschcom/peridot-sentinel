"use client";
import Link from "next/link";
import { Help } from "@/components/ui/tooltip";
import { ALPHA_CATEGORIES, toAlphaAllocation, type ResearchDraft } from "@/lib/portfolio/research-draft";
import { ALPHA_ASSETS, categoryLabels, modeLabels, newAlpha, runtimeLabels, type Monitoring } from "@/lib/portfolio/alpha";
import { INPUT, Switch, TEXT_LINK } from "./bits";
import type { StepProps } from "./model";

export function AlphaPreferences({ draft, update }: StepProps) {
  const alpha = draft.alpha;
  const set = (change: Partial<ResearchDraft>) => update((now) => now.alpha ? { ...now, alpha: { ...now.alpha, ...change } } : now);
  const decimal = (key: "maxCapitalDisplay" | "maxPositionDisplay" | "minExecutableLiquidityUsd", label: string) => (
    <label className="text-sm" key={key}>{label}<input className={INPUT + " mt-1"} inputMode="decimal" placeholder="0.00" value={alpha![key]} onChange={(event) => {
      if (/^\d{0,15}(?:\.\d{0,2})?$/.test(event.target.value)) set({ [key]: event.target.value });
    }} /></label>
  );
  const bounds = [
    ["minTokenAgeDays", "Minimum observed token age (days)"], ["maxHolderConcentrationBps", "Maximum top-ten holder concentration (bps)"],
    ["maxExecutionLossBps", "Maximum execution loss (bps)"], ["maxDailyTurnoverBps", "Maximum daily turnover (bps)"],
    ["stopLossBps", "Stop loss (bps, optional)"], ["takeProfitBps", "Take profit (bps, optional)"],
  ] as const;
  const chains = [...new Map(ALPHA_ASSETS.map((asset) => [asset.chainId!,asset.network])).entries()];
  return <section className="border-t border-line pt-3" data-testid="builder-alpha">
    <Switch label="Sentinel Signals allocation" checked={Boolean(alpha)} onChange={(on) => update((now) => ({ ...now, alpha: on ? newAlpha() : undefined }))} sub="Set a separate budget and screen market signals before considering an opportunity." testid="builder-toggle-alpha"
      help={<Help label="Sentinel Signals" href="/docs/alpha-hunting">Sentinel Signals limits describe which opportunities you want reviewed. Saving a plan never starts trading.</Help>} />
    {alpha && <div className="mt-4 space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">{decimal("maxCapitalDisplay", `Maximum capital (${draft.displayCurrency})`)}{decimal("maxPositionDisplay", `Maximum per position (${draft.displayCurrency})`)}</div>
      <p className="text-xs text-muted">The Sentinel Signals plan stores the position cap as a share of the capital limit, rounded down to the nearest basis point. Minimum liquidity rounds up to whole USD.</p>
      <fieldset><legend className="font-medium">Networks and assets</legend><p className="mt-1 text-sm text-muted">Choose the networks and exact assets the plan may consider.</p>
        {chains.map(([chain, name]) => <div key={chain} className="mt-3"><label className="flex items-center gap-2"><input type="checkbox" checked={alpha.allowedChainIds.includes(chain)} onChange={(e) => {
          const enabled = e.target.checked;
          set({ allowedChainIds: enabled ? [...alpha.allowedChainIds, chain] : alpha.allowedChainIds.filter((id) => id !== chain), allowedAssetIds: enabled ? alpha.allowedAssetIds : alpha.allowedAssetIds.filter((id) => !ALPHA_ASSETS.some((asset) => asset.chainId === chain && asset.id === id)) });
        }} />{name}</label>
        {alpha.allowedChainIds.includes(chain) && <div className="mt-2 flex flex-wrap gap-3 pl-5">{ALPHA_ASSETS.filter((asset) => asset.chainId === chain).map((asset) => <label key={asset.id} className="inline-flex items-center gap-1 text-sm"><input type="checkbox" checked={alpha.allowedAssetIds.includes(asset.id)} onChange={(e) => set({ allowedAssetIds: e.target.checked ? [...alpha.allowedAssetIds, asset.id] : alpha.allowedAssetIds.filter((id) => id !== asset.id) })} />{asset.symbol}</label>)}</div>}</div>)}
      </fieldset>
      <fieldset><legend className="font-medium">Opportunity categories</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{ALPHA_CATEGORIES.map((id) => <label key={id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={alpha.categories.includes(id)} onChange={(e) => set({ categories: e.target.checked ? [...alpha.categories, id] : alpha.categories.filter((cat) => cat !== id) })} />{categoryLabels[id]}</label>)}</div></fieldset>
      {decimal("minExecutableLiquidityUsd", "Minimum executable liquidity (USD)")}
      <details className="rounded-control border border-line p-4"><summary className="cursor-pointer font-medium">Risk limits</summary><p className="mt-2 text-sm text-muted">100 basis points equals 1%. A price trigger records your preference and cannot guarantee an exit.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">{bounds.map(([key,label]) => <label key={key} className="text-sm">{label}<input className={INPUT + " mt-1"} type="number" min="0" step="1" value={alpha[key] ?? ""} onChange={(e) => {
          const raw = e.target.value;
          if (/^\d{0,7}$/.test(raw)) set({ [key]: raw === "" && (key === "stopLossBps" || key === "takeProfitBps") ? null : Number(raw) });
        }} /></label>)}</div></details>
      <label className="block text-sm">Opportunity review<select className={INPUT + " mt-1"} value={alpha.mode} onChange={(e) => set({ mode: e.target.value as ResearchDraft["mode"] })}><option value="read-only">Research only</option><option value="approval-required">Prepare for my approval</option></select></label>
      <Link href="/discover/opportunities?builderStep=3" className={TEXT_LINK}>Explore market opportunities</Link>
    </div>}
  </section>;
}

export function alphaProblem(alpha?: ResearchDraft): string | null {
  if (!alpha) return null;
  try { toAlphaAllocation(alpha); return null; } catch (error) { return error instanceof Error ? error.message : "Complete the Sentinel Signals limits."; }
}

export function MonitoringPreferences({ draft, update }: StepProps) {
  const config = draft.monitoring;
  const set = (change: Partial<Monitoring>) => update((now) => now.monitoring ? { ...now, monitoring: { ...now.monitoring, ...change } } : now);
  return <section className="border-t border-line pt-3" data-testid="builder-monitor-preferences">
    <Switch checked={Boolean(config)} onChange={(enabled) => update((now) => ({ ...now, monitoring: enabled ? { runtime: "deterministic", mode: "advisory", intervalMinutes: 60 } : undefined }))} label="Plan ongoing monitoring" sub="Choose a runtime, authority level and check interval. Operator enrollment is a separate step." testid="builder-monitor-toggle" help={<Help label="Continuous monitoring" href="/docs/continuous-automation">Periodic checks require a running service. Only a fresh heartbeat confirms that a service has reported in.</Help>} />
    {config && <div className="mt-3 space-y-4">
      <label className="block text-sm">Runtime<select className={INPUT + " mt-1"} value={config.runtime} onChange={(e) => set({ runtime: e.target.value as Monitoring["runtime"] })}>{Object.entries(runtimeLabels).map(([id,label]) => <option key={id} value={id} disabled={id !== "deterministic"}>{label}{id === "deterministic" ? "" : " · planned for continuous monitoring"}</option>)}</select></label>
      <label className="block text-sm">Monitoring mode<select className={INPUT + " mt-1"} value={config.mode} onChange={(e) => set({ mode: e.target.value as Monitoring["mode"] })}>{Object.entries(modeLabels).map(([id,label]) => <option key={id} value={id} disabled={id === "bounded-independent"}>{label}{id === "bounded-independent" ? " · planned" : ""}</option>)}</select></label>
      <label className="block text-sm">Requested check interval<select className={INPUT + " mt-1"} value={config.intervalMinutes} onChange={(e) => set({ intervalMinutes: Number(e.target.value) })}>{[...new Set([5,15,30,60,240,1440,config.intervalMinutes])].sort((a,b) => a-b).map((n) => <option key={n} value={n}>{n} minutes</option>)}</select></label>
      <p className="text-sm text-muted">The testnet runner evaluates debt protection and can record repayment proposals. View its heartbeat in <Link className={TEXT_LINK} href="/strategies/agent?builderStep=4#runtime">Agent settings</Link>.</p>
    </div>}
  </section>;
}
