"use client";
/**
 * Step 5, Review: the whole plan on one page. Name, assets and their strategies, who manages it, what it permits
 * (nothing), what it costs, what of it can run today and what is only saved, and what the person plans to fund.
 *
 * "Save draft" keeps the plan on this device and needs no wallet. The plan is judged by the SDK
 * (`toPortfolioConfig`): a complete plan gets its content hash, an incomplete one is still saved and says why.
 */
import { PriceRuleList } from "./price-rule-editor";
import { DraftYieldEstimate } from "./yield-estimate";
import { AssetNetworkBadge } from "@/components/marks";
import { modeLabels, runtimeLabels } from "@/lib/portfolio/alpha";
import type { ReactNode } from "react";
import { Button, cx } from "@/components/ui/core";
import { IconCheck, IconChevronDown } from "@/components/ui/icons";
import { Help } from "@/components/ui/tooltip";
import { EXPANSION } from "@/lib/expansion";
import { CAPABILITIES } from "@/lib/portfolio/capabilities";
import { NAME_LIMIT, PORTFOLIO_SCHEMA_VERSION, formatMoney, parseMoney, percentText, budgetPortions } from "@/lib/portfolio/plan";
import { INPUT, ROWS, StatusMark, TEXT_LINK } from "./bits";
import { type BuilderStepId, type StepProps, assetOf, allocationStanding, categoryOf, docsHref, itemOf, strategyLabel } from "./model";

export function StepReview({ draft, update, view, env, plan, feasibility, go, reviewArt, onSave, savedAt, storage }: StepProps & { reviewArt?: ReactNode; onSave: () => void; savedAt: string | null; storage: string }) {
  const rows = draft.allocations.map((entry) => ({ entry, standing: allocationStanding(view, entry) }));
  const runs = rows.filter((row) => row.standing.runs);
  const waits = rows.filter((row) => !row.standing.runs);
  const method = itemOf(view.management, draft.management.method);
  const mode = itemOf(view.autonomy, draft.management.autonomyMode);
  const rail = draft.funding ? itemOf(view.funding, draft.funding) : null;
  const a = draft.automation;
  const total = parseMoney(draft.targetAmount);
  const shares = total === null ? null : budgetPortions(total, draft.allocations, draft.reserveBps);
  const swaps = draft.allocations.some((entry) => categoryOf(view, entry.strategy)?.id === "bounded-swap");
  const swapFee = EXPANSION.manifest.status === "ok" ? EXPANSION.manifest.value.swap.feePpm : null;

  // Everything the plan holds that nothing does today, in the plan's own words.
  const plannedSettings = [
    a.rebalancingEnabled ? "Rebalancing back to targets" : null,
    a.checkCadence !== "manual" ? `${a.checkCadence[0]!.toUpperCase()}${a.checkCadence.slice(1)} checks` : null,
    a.rewardCompounding ? "Reward compounding" : null,
    a.minLiquidReserveBps > 0 ? `Minimum liquid reserve of ${percentText(a.minLiquidReserveBps)}%` : null,
    a.approvedProtocols.length > 0 ? "Your list of approved protocols" : null,
    a.leverageOptIn ? "Leverage" : null,
    a.loopsOptIn ? "Lending loops" : null,
    method && !method.activatable ? `Management: ${method.label}` : null,
    rail && !rail.activatable ? `Funding: ${rail.label}` : null,
  ].filter((entry): entry is string => entry !== null);

  return (
    <div className="space-y-10" data-testid="builder-review" data-valid={String(plan.ok)} data-runs={runs.length} data-waits={waits.length}>
      <div className="grid items-center gap-6 sm:grid-cols-[minmax(0,1fr)_9rem]">
        <label className="block min-w-0">
          <span className="text-sm font-medium">Portfolio name</span>
          <input className={cx(INPUT, "mt-1.5")} value={draft.name} maxLength={NAME_LIMIT} onChange={(event) => update((now) => ({ ...now, name: event.target.value }))} onBlur={() => update((now) => ({ ...now, name: now.name.trim() }))} data-testid="builder-name" />
        </label>
        {reviewArt ? (
          <div className="hidden sm:block" data-testid="builder-art-review">
            {reviewArt}
          </div>
        ) : null}
      </div>

      {plan.ok ? null : (
        <div className="rounded-control border border-warning bg-warning-soft p-3.5 text-sm" role="status" data-testid="builder-review-incomplete">
          <p className="font-medium">This plan is not complete yet.</p>
          <p className="mt-0.5 text-muted">
            {plan.error}.{" "}
            <button type="button" className={TEXT_LINK} onClick={() => go(/name|id/i.test(plan.error) ? "5" : /Leverage/.test(plan.error) ? "3" : "1")}>
              {/name/i.test(plan.error) ? "Change the name above" : /Leverage/.test(plan.error) ? "Go to automation" : "Go to assets"}
            </button>
          </p>
        </div>
      )}

      <Section title="Assets and strategies" edit={() => go("1")} editLabel="Edit assets">
        {rows.length === 0 ? (
          <p className="border-y border-line py-4 text-sm text-muted">No asset chosen yet.</p>
        ) : (
          <ul className={ROWS} data-testid="builder-review-assets">
            {rows.map(({ entry, standing }, index) => (
              <li key={entry.assetId} className="flex items-center justify-between gap-4 py-3.5" data-review-asset={entry.assetId} data-runs={String(standing.runs)}>
                <span className="flex min-w-0 items-center gap-3">
                  <AssetNetworkBadge assetId={entry.assetId} size={32} />
                  <span className="min-w-0">
                    <span className="block truncate text-[0.9375rem] font-medium">
                      {standing.asset?.symbol ?? entry.assetId} <span className="font-normal text-muted">· {strategyLabel(view, entry.strategy)}</span>
                    </span>
                    <span className="mt-0.5 block">{standing.asset ? <StatusMark item={standing.asset} /> : null}</span>
                  </span>
                </span>
                <span className="num shrink-0 text-right">
                  <span className="block text-[0.9375rem] font-semibold">{percentText(entry.weightBps)}%</span>
                  {shares ? <span className="block text-xs text-muted">{formatMoney(shares[index] ?? 0n, draft.displayCurrency)}</span> : null}
                </span>
              </li>
            ))}
            {draft.reserveBps > 0 ? (
              <li className="flex items-center justify-between gap-4 py-3.5 text-muted" data-review-asset="reserve">
                <span className="text-[0.9375rem]">Reserve, unallocated on purpose</span>
                <span className="num shrink-0 text-right">
                  <span className="block text-[0.9375rem] font-semibold">{percentText(draft.reserveBps)}%</span>
                  {shares ? <span className="block text-xs">{formatMoney(shares[shares.length - 1] ?? 0n, draft.displayCurrency)}</span> : null}
                </span>
              </li>
            ) : null}
          </ul>
        )}
      </Section>

      <DraftYieldEstimate draft={draft} scope="Portfolio review · target allocations"/>
      <PriceRuleList rules={draft.priceRules}/>
      {draft.alpha && <Section title="Sentinel Signals limits" edit={() => go("3")} editLabel="Edit Sentinel Signals limits">
        <dl className={ROWS}>
          <Row label="Capital and position caps">{draft.alpha.maxCapitalDisplay} {draft.displayCurrency} total · {draft.alpha.maxPositionDisplay} {draft.displayCurrency} per position</Row>
          <Row label="Allowed assets">{draft.alpha.allowedAssetIds.join(", ")}</Row>
          <Row label="Categories">{draft.alpha.categories.join(", ")}</Row>
          <Row label="Screening limits">{draft.alpha.minTokenAgeDays} days minimum age · {draft.alpha.minExecutableLiquidityUsd} USD minimum executable liquidity</Row>
          <Row label="Concentration / execution loss / daily turnover">{draft.alpha.maxHolderConcentrationBps} / {draft.alpha.maxExecutionLossBps} / {draft.alpha.maxDailyTurnoverBps} bps</Row>
          <Row label="Stop loss / take profit">{draft.alpha.stopLossBps ?? "Off"} / {draft.alpha.takeProfitBps ?? "Off"} (bps)</Row>
          <Row label="Authority">{draft.alpha.mode === "read-only" ? "Research only" : "User approval required"}</Row>
        </dl>
      </Section>}

      {draft.operationPreferences?.some(op => draft.allocations.some(a=>a.assetId===op.assetId)) && <Section title="Requested operations">
        <p className="text-sm text-muted">Planning preferences only. Each financial permission needs a separate review.</p>
        <ul className={ROWS}>{draft.operationPreferences.map((op,index) => draft.allocations.some(a=>a.assetId===op.assetId) && <li key={op.operation+op.assetId} className="flex items-center justify-between gap-3 py-3 text-sm">
          <div><p className="font-medium">{op.operation.replaceAll("_"," ").toLowerCase()} · {assetOf(view,op.assetId)?.symbol}</p><p className="text-muted">{op.maxPerCallDisplay} per call · {op.cumulativeLimitDisplay} total</p></div>
          <button type="button" className="min-h-11 underline" onClick={()=>update(now=>({...now,operationPreferences:now.operationPreferences?.filter((_,i)=>i!==index)}))}>Remove</button>
        </li>)}</ul>
      </Section>}

      <Section title="How it is run" edit={() => go("4")} editLabel="Edit management">
        <dl className={ROWS}>
          <Row label="Managed by">
            {method?.label ?? "—"}
            {method ? <StatusMark item={method} className="mt-1" /> : null}
          </Row>
          {draft.management.method === "byo-ai" || draft.management.method === "hosted-ai" ? <Row label="Execution mode">{mode?.label ?? "—"}</Row> : null}
          <Row label="Monitoring">{draft.monitoring ? `${runtimeLabels[draft.monitoring.runtime]} · ${modeLabels[draft.monitoring.mode]} · every ${draft.monitoring.intervalMinutes} minutes requested. Check enrollment in Agent settings.` : "No monitoring requested"}</Row>
          <Row label="Debt protection">{a.debtProtection ? "In the plan. It starts when you sign it in the strategy wizard." : "Not in the plan"}</Row>
        </dl>
      </Section>

      <Section
        title="Risk and permissions"
        help={
          <Help label="Permissions" topic="permissions" href={docsHref("security-and-risks")}>
            A plan is a description. Permission exists only after you sign a grant, and a grant names one operation, a budget and an expiry.
          </Help>
        }
      >
        <ul className={ROWS} data-testid="builder-review-permissions">
          <Check>This plan grants nothing. Saving it gives no one any access to your funds.</Check>
          <Check>Authority is created only when you sign in an existing flow, where you see the exact operation, budget and expiry first.</Check>
          {draft.allocations.some((entry) => entry.strategy.choice === "import") ? <Check>An imported strategy grants nothing either. It is a file that was checked; you still review and sign it yourself.</Check> : null}
          <Check>Only you can withdraw. An operator can never withdraw or change your limits.</Check>
          {a.leverageOptIn || a.loopsOptIn ? <Check tone="warning">You opted in to plan {[a.leverageOptIn ? "leverage" : null, a.loopsOptIn ? "lending loops" : null].filter(Boolean).join(" and ")}. Both can lose more than a plain holding, and neither can be activated.</Check> : null}
          <Check tone="muted">{env === "mainnet" ? "Mainnet is read-only here. Contracts are experimental and not audited." : "Testnet only: test tokens, mock prices, contracts that are not audited."}</Check>
        </ul>
      </Section>

      <Section
        title="Fees"
        help={
          <Help label="Fees" topic="fees" href={docsHref("funding-and-withdrawals")}>
            Gas is what the network charges for a transaction. You pay it from your wallet each time you sign; it does not go to Peridot.
          </Help>
        }
      >
        <dl className={ROWS} data-testid="builder-review-fees">
          <Row label="Planning and saving">Free</Row>
          <Row label="When you sign">Network gas only, paid from your wallet</Row>
          {swaps && swapFee !== null ? <Row label="Testnet swap venue">{`${percentText(Math.round(swapFee / 100))}% of each swap, taken by the mock venue`}</Row> : null}
          <Row label="Peridot fee">None</Row>
        </dl>
      </Section>

      <Section title="What can run today">
        <div className="grid gap-6 sm:grid-cols-2">
          <div data-testid="builder-review-runs" data-count={runs.length}>
            <p className="flex items-center gap-2 text-sm font-medium">
              <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
              Through the existing flows
            </p>
            {runs.length === 0 ? (
              <p className="mt-2 text-sm text-muted">{env === "mainnet" ? "Nothing. Mainnet is read-only here." : "Nothing yet."}</p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-sm text-muted">
                {runs.map(({ entry, standing }) => (
                  <li key={entry.assetId}>
                    <span className="font-medium text-fg">{standing.asset?.symbol}</span> · {strategyLabel(view, entry.strategy)}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div data-testid="builder-review-planned" data-count={waits.length + plannedSettings.length}>
            <p className="flex items-center gap-2 text-sm font-medium">
              <span className="size-1.5 rounded-full border border-line-strong" aria-hidden="true" />
              Saved in the plan only
            </p>
            {waits.length + plannedSettings.length === 0 ? (
              <p className="mt-2 text-sm text-muted">Nothing.</p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-sm text-muted">
                {waits.map(({ entry, standing }) => (
                  <li key={entry.assetId} title={standing.why}>
                    <span className="font-medium text-fg">{standing.asset?.symbol ?? entry.assetId}</span> · {strategyLabel(view, entry.strategy)} · {standing.asset && !standing.asset.activatable ? standing.asset.statusLabel.toLowerCase() : "planned"}
                  </li>
                ))}
                {plannedSettings.map((entry) => (
                  <li key={entry}>{entry}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Section>

      <Section title="Expected funding" edit={() => go("6")} editLabel="Edit funding">
        <dl className={ROWS} data-testid="builder-review-funding">
          <Row label="Planned amount">{total !== null ? formatMoney(total, draft.displayCurrency) : "Not set. The plan is in percent."}</Row>
          <Row label="Funding method">{rail ? rail.label : "Not chosen yet"}</Row>
          <Row label="Network">{env === "mainnet" ? "X Layer mainnet · read-only, funding closed" : "X Layer testnet · test tokens with no value"}</Row>
        </dl>
      </Section>

      <div className="rounded-card bg-subtle p-5 sm:p-6" data-testid="builder-save" data-saved={String(savedAt !== null)}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="font-medium">{savedAt ? "Draft saved on this device." : "Save this plan as a draft."}</p>
            <p className="mt-0.5 text-sm text-muted">{storage === "unavailable" ? "This browser does not let the page store anything, so the draft cannot be kept." : "No wallet needed. Nothing is funded and nothing is authorised."}</p>
          </div>
          <Button onClick={onSave} disabled={storage === "unavailable"} className="shrink-0" data-testid="builder-save-draft">
            {savedAt ? <IconCheck size={17} /> : null} {savedAt ? "Saved" : "Save draft"}
          </Button>
        </div>
      </div>

      <details className="group text-sm" data-testid="builder-technical">
        <summary className="inline-flex min-h-8 items-center gap-1 text-faint hover:text-fg" data-testid="builder-technical-toggle">
          Technical details <IconChevronDown size={14} className="transition-transform group-open:rotate-180" />
        </summary>
        <dl className="mt-2 space-y-2 text-[0.8125rem] text-muted">
          <div>
            <dt className="font-medium text-fg">Plan format</dt>
            <dd className="font-mono text-xs">{PORTFOLIO_SCHEMA_VERSION}</dd>
          </div>
          <div>
            <dt className="font-medium text-fg">Content hash</dt>
            <dd className="font-mono text-xs break-all" data-testid="builder-plan-hash">
              {plan.ok ? plan.hash : "Available once the plan is complete"}
            </dd>
            <dd className="mt-0.5 text-xs text-faint">Identifies the plan&apos;s content. It is not a signature and grants nothing.</dd>
          </div>
          <div>
            <dt className="font-medium text-fg">Capability matrix</dt>
            <dd className="font-mono text-xs">
              {CAPABILITIES.schema} · {CAPABILITIES.updatedAt}
            </dd>
          </div>
          {feasibility ? (
            <div data-testid="builder-feasibility" data-can-execute={String(feasibility.canExecuteNow)} data-closed-pilot={String(feasibility.closedPilotOnly)}>
              <dt className="font-medium text-fg">Feasibility report</dt>
              <dd className="text-xs">
                Executable assets {feasibility.executableAssetIds.length}, read-only {feasibility.readOnlyAssetIds.length}, planned {feasibility.plannedAssetIds.length}. Planned components: {feasibility.plannedComponents.length === 0 ? "none" : feasibility.plannedComponents.join("; ")}.
              </dd>
            </div>
          ) : null}
          <div>
            <dt className="font-medium text-fg">Network notice of the matrix</dt>
            <dd className="text-xs">{CAPABILITIES.sdkNotice[env]}</dd>
          </div>
        </dl>
      </details>
    </div>
  );
}

function Section({ title, children, edit, editLabel, help }: { title: string; children: ReactNode; edit?: () => void; editLabel?: string; help?: ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h3 className="text-[0.9375rem] font-semibold">
          {title}
          {help}
        </h3>
        {edit ? (
          <button type="button" onClick={edit} className="text-[0.8125rem] font-medium text-muted underline underline-offset-4 hover:text-fg" aria-label={editLabel}>
            Edit
          </button>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="flex min-w-0 flex-col font-medium sm:items-end sm:text-right">{children}</dd>
    </div>
  );
}

function Check({ children, tone = "fg" }: { children: ReactNode; tone?: "fg" | "warning" | "muted" }) {
  return (
    <li className="flex gap-3 py-3 text-sm">
      <span className={cx("mt-2 size-1.5 shrink-0 rounded-full", tone === "warning" ? "bg-warning" : tone === "muted" ? "bg-line-strong" : "bg-fg")} aria-hidden="true" />
      <span className={cx("min-w-0", tone === "muted" ? "text-muted" : "")}>{children}</span>
    </li>
  );
}

export type { BuilderStepId };
