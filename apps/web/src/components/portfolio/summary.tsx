"use client";
/**
 * The live visual next to the steps: the allocation donut, the same allocation as text, and what the plan says so
 * far. It reads the draft and the capability view; it asks no chain and no wallet for anything.
 */
import type { ReactNode } from "react";
import { cx } from "@/components/ui/core";
import { formatMoney, parseMoney, percentText, sumBps } from "@/lib/portfolio/plan";
import { AllocationDonut, shadeOf } from "./donut";
import { type StepProps, allocationStanding, assetOf, itemOf, strategyLabel } from "./model";

export function PlanSummary({ draft, view, env, art, compact = false }: Pick<StepProps, "draft" | "view" | "env"> & { art?: ReactNode; compact?: boolean }) {
  const slices = draft.allocations.map((entry) => ({ id: entry.assetId, label: assetOf(view, entry.assetId)?.symbol ?? entry.assetId, bps: entry.weightBps }));
  const total = parseMoney(draft.targetAmount);
  const budget = total === null ? undefined : formatMoney(total, draft.displayCurrency);
  const running = draft.allocations.filter((entry) => allocationStanding(view, entry).runs).length;
  const strategies = [...new Set(draft.allocations.filter((entry) => entry.strategy.choice !== "hold").map((entry) => strategyLabel(view, entry.strategy)))];
  const method = itemOf(view.management, draft.management.method);
  const rail = draft.funding ? itemOf(view.funding, draft.funding) : null;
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
                <span className="truncate">{assetOf(view, entry.assetId)?.symbol ?? entry.assetId}</span>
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
                  <span className="min-w-0">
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
        <Line label="Funding">{rail?.label ?? "Not chosen"}</Line>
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
