"use client";
/**
 * Step 1, Assets: the catalogue (search, category filters, availability from the capability matrix) and the
 * allocation in percent. An amount is a second, optional figure: the person's own planned total in the display
 * currency. A token quantity is shown only for an asset this app really reads a price for, and says which price.
 */
import { AssetNetworkBadge } from "@/components/marks";
import { useEffect, useMemo, useState } from "react";
import { Button, cx } from "@/components/ui/core";
import { IconCheck, IconX } from "@/components/ui/icons";
import { Help } from "@/components/ui/tooltip";
import { useMarkets } from "@/hooks/use-data";
import { amountFromUsdE18, formatAmount } from "@/lib/amount";
import { CAPABILITIES, type AssetView } from "@/lib/portfolio/capabilities";
import { BPS_TOTAL, addDraftAsset, budgetPortions, MAX_ALLOCATIONS, allocationProblem, evenBps, parseMoney, parsePercent, percentText, moneyText, splitByWeights, sumBps, unassignedBps } from "@/lib/portfolio/plan";
import { INPUT, ROWS, Segments, StatusMark } from "./bits";
import { shadeOf } from "./donut";
import { type StepProps, assetOf, docsHref } from "./model";

export function StepAssets({ draft, update, view, env, go }: StepProps) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [category, setCategory] = useState<string>("all");
  const chosen = new Set(draft.allocations.map((entry) => entry.assetId));
  const needle = query.trim().toLowerCase();
  const catalogue = view.assets.filter((asset) => (category === "all" || asset.categories.includes(category)) && (needle === "" || `${asset.symbol} ${asset.label} ${asset.network}`.toLowerCase().includes(needle)));
  const sorted = [...catalogue].sort((a, b) => Number(b.activatable) - Number(a.activatable));
  const limited = !expanded && !needle && category === "all";
  const displayed = limited ? sorted.slice(0, 5) : sorted;
  const groups = CAPABILITIES.categories.map((group) => ({...group, assets: displayed.filter((asset) => asset.categories[0] === group.id)})).filter((group) => group.assets.length);
  const left = unassignedBps(draft);
  const hasRoom = draft.allocations.length < Math.min(MAX_ALLOCATIONS, BPS_TOTAL - draft.reserveBps) && left >= 0;
  const problem = allocationProblem(draft);
  const total = parseMoney(draft.targetAmount);
  const shares = total === null ? null : budgetPortions(total, draft.allocations, draft.reserveBps);


  const toggle = (asset: AssetView) =>
    update((now) => {
      if (now.priceRules?.some(rule => rule.assetId === asset.id)) return now;
      if (now.allocations.some((entry) => entry.assetId === asset.id)) return { ...now, allocations: now.allocations.filter((entry) => entry.assetId !== asset.id) };
      return addDraftAsset(now, asset.id);
    });
  const setWeight = (assetId: string, weightBps: number) => update((now) => ({ ...now, allocations: now.allocations.map((entry) => (entry.assetId === assetId ? { ...entry, weightBps } : entry)) }));
  const splitEvenly = () =>
    update((now) => {
      const weights = evenBps(now.allocations.length, BPS_TOTAL - now.reserveBps);
      return { ...now, allocations: now.allocations.map((entry, index) => ({ ...entry, weightBps: weights[index] ?? 0 })) };
    });

  return (
    <div className="space-y-10">
      <section data-testid="builder-amount">
        <label htmlFor="builder-budget" className="font-medium">Total budget <span className="font-normal text-muted">(optional)</span></label>
        <div className="mt-2 flex items-center gap-3">
          <input id="builder-budget" className={cx(INPUT, "num", draft.targetAmount !== "" && total === null && "border-danger")} inputMode="decimal" placeholder="0.00" value={draft.targetAmount} onChange={(event) => update((now) => ({ ...now, targetAmount: event.target.value.trim() }))} data-testid="builder-amount-input" />
          <div className="shrink-0"><Segments label="Display currency" value={draft.displayCurrency} options={[{ value: "USD", label: "USD" }, { value: "EUR", label: "EUR" }]} onChange={(displayCurrency) => update((now) => ({ ...now, displayCurrency }))} testid="builder-currency" /></div>
        </div>
        {draft.targetAmount !== "" && total === null && <p className="mt-2 text-sm text-danger">Use a positive amount with up to two decimals.</p>}
      </section>
      {draft.allocations.length === 0 ? null : (
        <section aria-labelledby="builder-allocation-title" data-testid="builder-allocation" data-unassigned={left}>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h3 id="builder-allocation-title" className="text-[0.9375rem] font-semibold">
              Your allocation
              <Help label="Allocation" topic="allocation" href={docsHref("assets-and-allocations")}>
                The share of your portfolio each asset should have. The shares must add up to 100%, or you keep the rest as a reserve.
              </Help>
            </h3>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => document.getElementById("builder-asset-search")?.focus()} data-testid="builder-open-catalogue">Add asset +</Button>
              <Button variant="secondary" size="sm" onClick={splitEvenly} disabled={draft.allocations.length < 2} data-testid="builder-split-evenly">
                Split evenly
              </Button>
              {left !== 0 && sumBps(draft.allocations) > 0 && (
                <Button variant="secondary" size="sm" onClick={() => update((now) => {
                  const normalized = splitByWeights(BigInt(BPS_TOTAL - now.reserveBps), now.allocations.map((entry) => BigInt(entry.weightBps)));
                  return { ...now, allocations: now.allocations.map((entry, index) => ({ ...entry, weightBps: Number(normalized[index]) })) };
                })}>Normalize weights</Button>
              )}
              {left > 0 ? (
                <Button variant="secondary" size="sm" onClick={() => update((now) => ({ ...now, reserveBps: now.reserveBps + unassignedBps(now) }))} data-testid="builder-keep-reserve">
                  Keep {percentText(left)}% as reserve
                </Button>
              ) : null}
            </div>
          </div>
          <ul className={cx("mt-3", ROWS)}>
            {draft.allocations.map((entry, index) => {
              const asset = assetOf(view, entry.assetId);
              if (!asset) return null;
              return (
                <li key={entry.assetId} className="py-3.5" data-testid={`builder-row-${entry.assetId}`} data-bps={entry.weightBps}>
                  <div className="flex items-center gap-3">
                    <span className={cx("size-2.5 shrink-0 rounded-full bg-fg", shadeOf(index))} aria-hidden="true" />
                    <AssetNetworkBadge assetId={asset.id} size={32} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[0.9375rem] font-medium">{asset.symbol}</p>
                      <p className="truncate text-xs text-faint">{asset.label}</p>
                    </div>
                    <PercentField label={`${asset.symbol} share`} bps={entry.weightBps} onChange={(bps) => setWeight(entry.assetId, bps)} testid={`builder-weight-${entry.assetId}`} />
                    <button type="button" disabled={draft.priceRules?.some(rule => rule.assetId === asset.id)} onClick={() => toggle(asset)} aria-label={`Remove ${asset.symbol}`} className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-raised hover:text-fg" data-testid={`builder-remove-${entry.assetId}`}>
                      <IconX size={16} />
                    </button>
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
                    <button type="button" onClick={() => go("3",asset.id)} className="min-h-8 font-medium underline underline-offset-2" aria-label={`Plan price rules for ${asset.symbol}`}>Price rules</button>
                    {draft.priceRules?.some(rule => rule.assetId === asset.id) && <span>Remove this asset’s price rules before removing the asset.</span>}
                  </div>
                  <input type="range" min={0} max={100} step={1} value={Math.round(entry.weightBps / 100)} onChange={(event) => setWeight(entry.assetId, Number(event.target.value) * 100)} aria-label={`${asset.symbol} share, slider`} className="mt-2.5 block h-5 w-full" data-testid={`builder-slider-${entry.assetId}`} />
                  {total !== null && total > 0n && shares && <BudgetShare asset={asset} currency={draft.displayCurrency} cents={shares[index] ?? 0n} total={total} onWeight={(bps) => setWeight(entry.assetId, bps)} />}
                </li>
              );
            })}
            {draft.reserveBps > 0 ? (
              <li className="flex items-center gap-3 py-3.5" data-testid="builder-reserve" data-bps={draft.reserveBps}>
                <span className="size-2.5 shrink-0 rounded-full bg-line-strong" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-[0.9375rem] font-medium">
                    Reserve
                    <Help label="Reserve" topic="reserve" href={docsHref("assets-and-allocations")}>
                      The part of your funds the plan leaves unallocated on purpose. It is not invested and earns nothing.
                    </Help>
                  </p>
                  <p className="text-xs text-faint">Unallocated on purpose</p>
                </div>
                <PercentField label="Reserve share" bps={draft.reserveBps} max={BPS_TOTAL - 1} onChange={(bps) => update((now) => ({ ...now, reserveBps: bps }))} testid="builder-weight-reserve" />
                <button type="button" onClick={() => update((now) => ({ ...now, reserveBps: 0 }))} aria-label="Remove the reserve" className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-raised hover:text-fg" data-testid="builder-remove-reserve">
                  <IconX size={16} />
                </button>
              </li>
            ) : null}
          </ul>
          <p className={cx("mt-3 flex items-center gap-2 text-sm", problem ? "text-muted" : "text-fg")} role="status" aria-live="polite" data-testid="builder-allocation-status" data-complete={String(problem === null)}>
            <span className={cx("size-1.5 shrink-0 rounded-full", problem ? "bg-warning" : "bg-success")} aria-hidden="true" />
            {problem ?? (draft.reserveBps > 0 ? `${percentText(sumBps(draft.allocations))}% in assets, ${percentText(draft.reserveBps)}% reserve.` : "100% allocated.")}
          </p>


        </section>
      )}

      <section aria-labelledby="builder-catalogue-title" data-testid="builder-catalogue" data-count={catalogue.length}>
        <h3 id="builder-catalogue-title" className="text-[0.9375rem] font-semibold">
          {draft.allocations.length === 0 ? "Assets" : "Add assets"}
          <Help label="Availability" topic="availability" href={docsHref("assets-and-allocations")}>
            Each asset says what this app can do with it today: act on it on testnet, only read it, or only plan it. Mainnet is a closed pilot.
          </Help>
        </h3>
        <p className="mt-1 text-sm text-muted">{!hasRoom ? "Adjust your allocation or reserve to make room for another asset." : chosen.size === 0 ? "Select an asset to start. Add more to build a mix." : left === 0 ? "Adding an asset shares the invested portion proportionally. Your reserve stays the same." : "The next asset takes the unallocated share."}</p>
        <label className="mt-3 block">
          <span className="sr-only">Search assets</span>
          <input id="builder-asset-search" className={INPUT+" scroll-mt-24"} type="search" placeholder="Search by name or symbol" value={query} onChange={(event) => setQuery(event.target.value)} data-testid="builder-search" />
        </label>
        <div className="-mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible" role="radiogroup" aria-label="Category" data-testid="builder-categories">
          {[{ id: "all", label: "All" }, ...CAPABILITIES.categories].map((entry) => (
            <button key={entry.id} type="button" role="radio" aria-checked={category === entry.id} onClick={() => setCategory(entry.id)} className={cx("h-9 shrink-0 rounded-full border px-3.5 text-[0.8125rem] font-medium whitespace-nowrap transition-colors", category === entry.id ? "border-fg bg-inverse text-on-inverse" : "border-line text-muted hover:border-line-strong hover:text-fg")} data-testid={`builder-category-${entry.id}`}>
              {entry.label.replace(" & ", " and ")}
            </button>
          ))}
        </div>
        {catalogue.length === 0 ? (
          <p className="mt-4 border-y border-line py-4 text-sm text-muted" data-testid="builder-catalogue-empty">
            No asset matches. Clear the search or pick another category.
          </p>
        ) : (
          <div className="mt-4 space-y-4">{groups.map((group) => <div key={group.id}><h4 className="mb-1.5 text-xs font-medium text-muted">{group.label}</h4><ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
            {group.assets.map((asset) => {
              const selected = chosen.has(asset.id);
              return (
                <li key={asset.id}>
                  <button type="button" aria-pressed={selected} onClick={() => toggle(asset)} aria-label={`${selected ? "Remove" : "Add"} ${asset.symbol}, ${asset.label}, ${asset.statusLabel}`} disabled={(!selected && !hasRoom) || (selected && draft.priceRules?.some(rule=>rule.assetId===asset.id))} className={cx("group flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-raised disabled:opacity-45", selected && "bg-subtle")} data-testid={`builder-asset-${asset.id}`} data-status={asset.status} data-selected={String(selected)}>
                    <AssetNetworkBadge assetId={asset.id} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block sm:flex sm:items-baseline sm:gap-2">
                        <span className="text-[0.9375rem] font-medium">{asset.symbol}</span>
                        <span className="block truncate text-xs text-muted sm:text-sm">{asset.label}</span>
                      </span>
                      <span className="mt-0.5 block text-xs text-faint">{asset.assetClass === "tokenized-security" ? "Tokenized exposure · issuer unverified" : asset.network}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row sm:items-center sm:gap-4">
                      <StatusMark item={asset} />
                      <span className={cx("grid size-6 place-items-center rounded-full border transition-colors", selected ? "border-fg bg-inverse text-on-inverse" : "border-line-strong text-muted group-hover:border-fg")} aria-hidden="true">
                        {selected ? <IconCheck size={13} strokeWidth={2.6} /> : <span className="text-base leading-none">+</span>}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul></div>)}</div>
        )}
        {!needle && category === "all" && catalogue.length > 5 && (
          <Button variant="ghost" size="sm" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} data-testid="builder-expand-assets">
            {expanded ? "Show fewer assets" : `View all ${catalogue.length} assets`}
          </Button>
        )}
        <p className="mt-3 text-xs text-faint">{env === "mainnet" ? "Mainnet is read-only here: everything can be planned, nothing can be executed." : "Testnet assets use test tokens with no monetary value."}</p>
      </section>
    </div>
  );
}

/** A share in percent. The text is the person's own until it parses; only a valid figure reaches the plan. */
function PercentField({ label, bps, onChange, testid, max = BPS_TOTAL }: { label: string; bps: number; onChange: (bps: number) => void; testid: string; max?: number }) {
  const [text, setText] = useState(percentText(bps));
  // Follow changes made elsewhere (the slider, "Split evenly") without fighting what is being typed.
  useEffect(() => {
    setText((now) => (parsePercent(now) === bps ? now : percentText(bps)));
  }, [bps]);
  const parsed = parsePercent(text);
  const invalid = parsed === null || parsed > max;
  return (
    <label className="relative shrink-0">
      <span className="sr-only">{label}, in percent</span>
      <input
        className={cx("num h-10 w-[4.75rem] rounded-control border bg-bg pr-7 pl-2.5 text-right text-[0.9375rem] font-medium outline-none focus:border-fg", invalid ? "border-danger" : "border-line-strong")}
        inputMode="decimal"
        value={text}
        aria-invalid={invalid}
        onChange={(event) => {
          setText(event.target.value);
          const next = parsePercent(event.target.value);
          if (next !== null && next <= max) onChange(next);
        }}
        onBlur={() => setText(percentText(bps))}
        data-testid={testid}
      />
      <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-sm text-muted" aria-hidden="true">
        %
      </span>
    </label>
  );
}

/** How many tokens the planned share is at the testnet lending market's mock price. Shown only when that price is read. */
function BudgetShare({ asset, cents, total, currency, onWeight }: { asset: AssetView; cents: bigint; total: bigint; currency: string; onWeight: (bps: number) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const amount = editing === null ? cents : parseMoney(editing);
  const invalid = amount === null || amount > total;
  return (
    <div className="mt-2 text-sm text-muted">
          <label className="flex items-center gap-3">
            <span>{asset.symbol} budget in {currency}</span>
            <input className={cx(INPUT, "num max-w-28", invalid && "border-danger")} inputMode="decimal" value={editing ?? moneyText(cents)} aria-invalid={invalid} onChange={(event) => {
              const next = event.target.value;
              setEditing(next);
              const value = parseMoney(next);
              if (value !== null && value <= total) onWeight(Number((value * BigInt(BPS_TOTAL) + total / 2n) / total));
            }} onBlur={() => setEditing(null)} />
          </label>
      {invalid && <p className="mt-1 text-xs text-danger">Enter an amount within the planned total.</p>}
      {currency === "USD" && asset.priceSource === "testnet-mock-price" && asset.address && <TokenEstimate asset={asset} cents={cents} />}
    </div>
  );
}

function TokenEstimate({ asset, cents }: { asset: AssetView; cents: bigint }) {
  const markets = useMarkets();
  const leg = useMemo(() => markets.data?.status === "ok"
    ? markets.data.value.flatMap((market) => [market.collateral, market.debt]).find(({ token, price }) => token.address.status === "ok" && token.address.value.toLowerCase() === asset.address?.toLowerCase() && price.status === "ok" && price.value.fresh)
    : undefined, [markets.data, asset.address]);
  const price = leg?.price.status === "ok" ? leg.price.value.usdE18 : null;
  const quantity = price === null ? null : amountFromUsdE18(cents * 10n ** 16n, asset.decimals, price);
  return <p className="mt-1 text-xs" data-testid={`builder-estimate-${asset.id}`}>
    {quantity === null ? "Token estimate unavailable." : `≈ ${formatAmount(quantity, asset.decimals, { maxFractionDigits: 4 })} ${asset.symbol} at the mock test price`}
  </p>;
}
