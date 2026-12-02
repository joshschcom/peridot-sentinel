"use client";
/**
 * The live visual next to the steps: the allocation donut, the same allocation as text, and what the plan says so
 * far. It reads the draft and the capability view; it asks no chain and no wallet for anything.
 */
import { AssetIcon } from "@/components/marks";
import { IconCheck, IconCircuit, IconDiscover, IconLock, IconShield, IconWallet, IconArrowDown } from "@/components/ui/icons";
import type { ReactNode } from "react";
import { cx } from "@/components/ui/core";
import { modeLabels, runtimeLabels } from "@/lib/portfolio/alpha";
import { budgetPortions, formatMoney, parseMoney, percentText, sumBps } from "@/lib/portfolio/plan";
import { AllocationDonut, shadeOf } from "./donut";
import { type StepProps, type BuilderStepId, allocationStanding, assetOf, itemOf, strategyLabel } from "./model";

export function PlanSummary({ draft, view, env, art, compact = false }: Pick<StepProps, "draft" | "view" | "env"> & { art?: ReactNode; compact?: boolean }) {
  const slices = draft.allocations.map((entry) => ({ id: entry.assetId, label: assetOf(view, entry.assetId)?.symbol ?? entry.assetId, bps: entry.weightBps }));
  const total = parseMoney(draft.targetAmount);
  const budget = total === null ? undefined : formatMoney(total, draft.displayCurrency);
  const running = draft.allocations.filter((entry) => allocationStanding(view, entry).runs).length;
  const strategies = [...new Set(draft.allocations.filter((entry) => entry.strategy.choice !== "hold").map((entry) => strategyLabel(view, entry.strategy)))];
  const method = itemOf(view.management, draft.management.method);
  const empty = draft.allocations.length === 0;

  if (compact) {
    return (
      <div className="flex items-center gap-5" data-testid="builder-summary-compact">
        <AllocationDonut budget={budget} slices={slices} reserveBps={draft.reserveBps} size="sm" className="mx-0 w-[7.5rem] shrink-0" />
        <ul className="num min-w-0 flex-1 space-y-1.5 text-[0.8125rem]">
          {empty ? <li className="text-muted">Pick assets to see your allocation.</li> : null}
          {draft.allocations.slice(0, 5).map((entry, index) => (
            <li key={entry.assetId} className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2">
                <span className={cx("size-2 shrink-0 rounded-full bg-fg", shadeOf(index))} aria-hidden="true" />
                <AssetIcon assetId={entry.assetId} size={18}/><span className="truncate">{assetOf(view, entry.assetId)?.symbol ?? entry.assetId}</span>
              </span>
              <span className="font-medium">{percentText(entry.weightBps)}%</span>
            </li>
          ))}
          {draft.allocations.length > 5 ? <li className="text-faint">and {draft.allocations.length - 5} more</li> : null}
          {draft.reserveBps > 0 ? (
            <li className="flex items-center justify-between gap-3 text-muted">
              <span className="flex items-center gap-2">
                <span className="size-2 shrink-0 rounded-full bg-line-strong" aria-hidden="true" />
                Reserve
              </span>
              <span>{percentText(draft.reserveBps)}%</span>
            </li>
          ) : null}
        </ul>
      </div>
    );
  }

  return (
    <div data-testid="builder-summary" data-allocations={draft.allocations.length} data-runs={running}>
      {empty && art && !budget ? (
        <div className="mx-auto max-w-[20rem]" data-testid="builder-art-welcome">
          {art}
        </div>
      ) : (
        <AllocationDonut budget={budget} slices={slices} reserveBps={draft.reserveBps} />
      )}
      <p className="mt-7 truncate text-center text-lg font-semibold tracking-tight" data-testid="builder-summary-name">
        {draft.name.trim() || "Untitled portfolio"}
      </p>
      <p className="mt-1 flex items-center justify-center gap-2 text-[0.8125rem] text-muted" data-testid="builder-summary-network">
        <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
        {env === "mainnet" ? "X Layer mainnet · read-only" : "X Layer testnet · test tokens only"}
      </p>

      {empty ? (
        <p className="mt-7 border-y border-line py-4 text-center text-sm text-muted">Pick assets to see your allocation.</p>
      ) : (
        <ul className="mt-7 divide-y divide-line border-y border-line" data-testid="builder-legend">
          {draft.allocations.map((entry, index) => {
            const asset = assetOf(view, entry.assetId);
            return (
              <li key={entry.assetId} className="flex items-center justify-between gap-4 py-2.5 text-sm" data-legend={entry.assetId}>
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className={cx("size-2.5 shrink-0 rounded-full bg-fg", shadeOf(index))} aria-hidden="true" />
                  <AssetIcon assetId={entry.assetId} size={24}/><span className="min-w-0">
                    <span className="block truncate font-medium">{asset?.symbol ?? entry.assetId}</span>
                    <span className="block truncate text-xs text-faint">{strategyLabel(view, entry.strategy)}</span>
                  </span>
                </span>
                <span className="num shrink-0 font-medium">{percentText(entry.weightBps)}%</span>
              </li>
            );
          })}
          {draft.reserveBps > 0 ? (
            <li className="flex items-center justify-between gap-4 py-2.5 text-sm text-muted" data-legend="reserve">
              <span className="flex items-center gap-2.5">
                <span className="size-2.5 shrink-0 rounded-full bg-line-strong" aria-hidden="true" />
                Reserve
              </span>
              <span className="num">{percentText(draft.reserveBps)}%</span>
            </li>
          ) : null}
        </ul>
      )}

      <dl className="mt-5 space-y-2.5 text-sm">
        <Line label="Strategy">{empty ? "—" : strategies.length === 0 ? "Hold" : strategies.join(", ")}</Line>
        <Line label="Managed by">{method?.label ?? "—"}</Line>
        {total !== null ? <Line label="Planned amount">{formatMoney(total, draft.displayCurrency)}</Line> : null}
        {empty ? null : (
          <Line label="Can run today">
            <span data-testid="builder-summary-runs">
              {running} of {draft.allocations.length} {draft.allocations.length === 1 ? "part" : "parts"}
            </span>
          </Line>
        )}
      </dl>
      {empty || sumBps(draft.allocations) === 0 ? null : <p className="mt-5 text-xs text-faint">A plan grants nothing. You sign in the existing flows.</p>}
    </div>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="num min-w-0 text-right font-medium break-words">{children}</dd>
    </div>
  );
}

/** A live reading of the current decision. A plan preview never infers execution from an allocation. */
export function StepPreview({step, draft, view, art, plan}: StepProps & {step: Exclude<BuilderStepId, "1">}) {
  const budget = parseMoney(draft.targetAmount);
  const title = {"2":"Strategy mix","3":"Automation preferences","4":"Portfolio manager","5":"Your allocation","6":"Funding preview","7":view.environment === "mainnet" ? "Draft review" : "Activation review"}[step];
  const names = draft.allocations.map((entry) => assetOf(view,entry.assetId)?.symbol ?? entry.assetId);
  let visual: ReactNode;
  if (step === "2") {
    visual = <>
      <div role="img" aria-label="Strategy allocation by portfolio weight" className="my-5 flex h-10 overflow-hidden rounded-control bg-raised">
        {draft.allocations.map((row,i) => <span key={row.assetId} className={cx("border-r border-surface bg-fg",shadeOf(i))} style={{width:percentText(row.weightBps)+"%"}}/>)}
      </div>
      <ul className="divide-y divide-line border-t border-line">{draft.allocations.map((row,i) => <li key={row.assetId} className="flex items-center gap-2.5 py-3"><span className={cx("size-2 shrink-0 rounded-full bg-fg",shadeOf(i))}/><div className="flex-1"><p className="font-medium">{names[i]}</p><p className="text-xs text-muted">{strategyLabel(view,row.strategy)}</p></div><b className="num">{percentText(row.weightBps)}%</b></li>)}
      {draft.reserveBps > 0 && <li className="flex justify-between py-3 text-muted"><span>Reserve</span>{percentText(draft.reserveBps)}%</li>}</ul>
    </>;
  } else if (step === "3") {
    const rules = [{title:"Rebalancing",enabled:draft.automation.rebalancingEnabled,icon:IconCircuit},{title:"Reward compounding",enabled:draft.automation.rewardCompounding,icon:IconWallet},{title:"Sentinel Signals",enabled:Boolean(draft.alpha),icon:IconDiscover},{title:"Debt protection",enabled:draft.automation.debtProtection,icon:IconShield}];
    visual = <div className="mt-4 grid grid-cols-2 gap-2">{rules.map(({title,enabled,icon:Icon}) => <div key={title} className={cx("rounded-control border p-3",enabled ? "border-fg bg-subtle" : "border-line")}><Icon size={20}/><p className="mt-3 font-medium">{title}</p><p className="mt-1 flex items-center gap-1.5 text-xs text-muted"><span className={cx("size-2 rounded-full",enabled ? "bg-fg" : "border border-line-strong")}/>{enabled ? "In plan" : "Off"}</p></div>)}</div>;
  } else if (step === "4") {
    const managers = {"byo-ai":"product-connect","rule-based":"product-automation","hosted-ai":"product-intelligence",manual:"product-portfolio"} as const;
    visual = <><div className="mt-4 flex h-32 items-center justify-center overflow-hidden rounded-card bg-subtle [&>*]:w-40">{art?.[managers[draft.management.method]]}</div>
      <p className="mt-4 text-base font-semibold">{itemOf(view.management,draft.management.method)?.label}</p>
      <div className="mt-3 space-y-3 rounded-control border border-line p-3"><div className="flex gap-2"><IconCircuit size={17}/><div><p className="font-medium">Runtime</p><p className="text-xs text-muted">{draft.monitoring ? `${runtimeLabels[draft.monitoring.runtime]} · every ${draft.monitoring.intervalMinutes} min requested` : "No monitoring requested"}</p></div></div>
      <div className="flex gap-2 border-t border-line pt-3"><IconLock size={17}/><div><p className="font-medium">Authorized scope</p><p className="text-xs text-muted">This draft grants no permissions.{draft.monitoring ? ` Requested mode: ${modeLabels[draft.monitoring.mode]}.` : ""}</p></div></div></div></>;
  } else if (step === "5") {
    return <div data-testid="builder-preview-5" className="p-5"><PlanSummary draft={draft} view={view} env={view.environment} /></div>;
  } else if (step === "6") {
    const amounts = budget === null ? null : budgetPortions(budget,draft.allocations,draft.reserveBps);
    visual = <div className="mt-4"><div className="flex items-center gap-3 rounded-card bg-subtle p-4"><IconWallet size={23}/><div><p className="text-xs text-muted">Planned source</p><p className="font-semibold">{itemOf(view.funding,draft.funding ?? "")?.label ?? "Choose a funding method"}</p></div></div>
      <div className="flex h-9 items-center justify-center text-muted"><IconArrowDown size={20}/></div>
      <div className="rounded-card border border-line p-4"><p className="text-xs text-muted">Allocation targets</p><p className="num mt-1 text-xl font-semibold">{budget === null ? "By weight" : formatMoney(budget,draft.displayCurrency)}</p>
      <ul className="mt-3 space-y-2 border-t border-line pt-3">{draft.allocations.map((row,i) => <li key={row.assetId} className="flex justify-between gap-2"><span>{names[i]}</span><b className="num">{amounts ? formatMoney(amounts[i] ?? 0n,draft.displayCurrency) : percentText(row.weightBps)+"%"}</b></li>)}{draft.reserveBps > 0 && <li className="flex justify-between gap-2 text-muted"><span>Reserve</span><span>{amounts ? formatMoney(amounts[draft.allocations.length] ?? 0n,draft.displayCurrency) : percentText(draft.reserveBps)+"%"}</span></li>}</ul></div></div>;
  } else {
    const checkpoints = view.environment === "mainnet" ? [
      {label:"Plan",done:plan.ok,state:plan.ok ? "Ready to save" : "Incomplete"},
      {label:"Funding preference",done:Boolean(draft.funding),state:itemOf(view.funding,draft.funding ?? "")?.label ?? "Optional"},
      {label:"Public mainnet funding",done:false,state:"Closed"},
    ] : [{label:"Plan validated",done:plan.ok,state:plan.ok ? "Ready" : "Incomplete"},{label:"Funding method",done:Boolean(draft.funding),state:draft.funding ? "Selected in draft" : "Choose a source"},{label:"Funds received",done:false,state:"Unverified"},{label:"Initial allocation",done:false,state:"Unverified"},{label:"Agent authority",done:false,state:"Review separately"}];
    visual = <ol className="mt-5">{checkpoints.map(({label,done,state},i) => <li key={label} className="relative flex min-h-14 gap-3 pb-3 last:min-h-0 last:pb-0">{i < checkpoints.length-1 && <span className="absolute top-5 bottom-0 left-2.5 w-px bg-line-strong"/>}<span className={cx("relative z-10 grid size-5 shrink-0 place-items-center rounded-full border",done ? "border-fg bg-inverse text-on-inverse" : "border-line-strong bg-surface")}>{done && <IconCheck size={12}/>}</span><div><p className="font-medium">{label}</p><p className="text-xs text-muted">{state}</p></div></li>)}</ol>;
  }
  return <section data-testid={`builder-preview-${step}`} className="p-5 text-sm sm:p-6"><div className="flex items-center justify-between gap-3"><div className="min-w-0"><h2 className="text-xl font-semibold tracking-tight">{title}</h2><p className="mt-1 truncate text-sm text-muted">{draft.name}</p></div>{step === "7" && art?.["product-activation"] && <div className="w-16 shrink-0">{art["product-activation"]}</div>}</div>{visual}</section>;
}
