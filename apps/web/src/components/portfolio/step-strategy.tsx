"use client";
/**
 * Step 2, Strategy: how each allocation should be run. Four ways to get a strategy (create a custom one in the
 * strategy wizard, pick one from Discover, import a strategy file, or hold), chosen per allocation where a template
 * applies to that asset. Categories without a template are listed as planned: they can be written into the plan and
 * cannot be activated.
 *
 * Nothing chosen here grants anything. The plan keeps a category and a content hash; the strategy wizard is where
 * the exact operation, budget and expiry are reviewed and signed.
 */
import { DraftYieldEstimate } from "./yield-estimate";
import { AssetIcon, ProtocolIcon } from "@/components/marks";
import { consumerStrategy, type ConsumerStrategy } from "@/lib/consumer-strategies";
import { useSearchParams } from "next/navigation";
import { CatalogueChoices } from "./catalogue-choices";
import { useRef, useState } from "react";
import Link from "next/link";
import { Button, cx } from "@/components/ui/core";
import { IconCheck, IconChevronDown, IconDiscover } from "@/components/ui/icons";
import type { DraftStrategy } from "@/lib/portfolio/plan";
import { percentText } from "@/lib/portfolio/plan";
import { CURATED, type CheckedStrategy, IMPORT_LIMIT, parseStrategy, refusalHints } from "@/lib/strategy";
import { INPUT, StatusMark, TEXT_LINK } from "./bits";
import { type StepProps, assetOf, itemOf, strategyKey, strategyLabel, strategyOptions } from "./model";

type StrategyStepProps = StepProps & {requestedProfile?: string | null};
export function StepStrategy(props: StrategyStepProps) {
  const slug = useSearchParams().get("product");
  const product = consumerStrategy(slug);
  return <StrategyChoices key={props.env+"-"+slug} {...props} initialProduct={product?.destination==="builder" ? product : null}/>;
}
function StrategyChoices({initialProduct,...props}: StrategyStepProps & {initialProduct: ConsumerStrategy | null}) {
  const {draft,update,view,imported,go,art,requestedProfile}=props;
  const catalogueProduct = initialProduct;
  function setCatalogueProduct(product: ConsumerStrategy) {
    const url = new URL(window.location.href);
    url.searchParams.set("product", product.slug);
    url.searchParams.delete("template");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  const catalogue=<CatalogueChoices {...props} picked={catalogueProduct} onPick={setCatalogueProduct}/>;
  const [picked, setPicked] = useState("");
  const entry = draft.allocations.find((row) => row.assetId === picked) ?? draft.allocations[0];
  const recommendation = CURATED.find((candidate) => candidate.template.profile === requestedProfile);
  const requestedTitle = catalogueProduct?.name ?? recommendation?.template.name;
  if (!entry) return <><div className="space-y-4 rounded-card border border-line bg-surface p-5" data-testid="builder-strategy-empty"><p>Choose your assets first.</p><Button variant="secondary" onClick={() => go("1")}>Go to assets</Button></div>{catalogue}</>;
  const asset = assetOf(view,entry.assetId);
  if (!asset) return null;
  const options = strategyOptions(asset,view,imported);
  const assign = (id: string, strategy: DraftStrategy) => update((now) => ({...now,allocations:now.allocations.map((row) => row.assetId === id ? {...row,strategy} : row)}));
  const optionsWithPlans = [...options];
  for (const [category,label] of [["lending","Earn · lending plan"],["vault-allocation","Vault allocation"]] as const) {
    if (!options.some((item) => item.key === `planned:${category}`)) optionsWithPlans.push({key:`planned:${category}`,label,group:"Planned",strategy:{choice:"planned",category}});
  }
  const pickedKey = strategyKey(entry.strategy);
  const custom = options.find((opt) => opt.key.startsWith("custom:")) ?? options.find((opt) => opt.key === "planned:custom-composition");
  const mainUsdc = asset.id === "xlayer-196:usdc";
  const spark = mainUsdc || asset.id === "xlayer-196:spusdc";
  const cards = [
    {label:"Hold", image:"liquidity", slot:"product-portfolio", key:"hold", body:"Keep this asset in your portfolio."},
    {label:mainUsdc ? "Passive Income · Aave" : "Earn", image:"strategies", slot:"product-lending", key:"planned:lending", body:mainUsdc ? "Plan USDC supply to Aave V3 on X Layer mainnet." : "Plan to supply this asset to a lending market."},
    {label:spark ? "Everyday Savings · Spark" : "Use a vault", image:"vaults", slot:"product-savings", key:"planned:vault-allocation", body:spark ? "Plan an spUSDC vault position on X Layer mainnet." : "Plan an allocation to a managed vault."},
    {label:"Custom strategy", image:"studio", slot:"product-studio", key:custom?.key, body:"Choose a template and review its limits."},
  ] as const;
  const importedMode = itemOf(view.strategyModes,"import");
  const reviewLink = requestedTitle && <a className="inline-flex min-h-11 items-center gap-1 text-right text-sm font-medium underline underline-offset-4" href="#builder-returned-strategy">Review {requestedTitle} <IconChevronDown size={14} className="shrink-0"/></a>;
  return <div className="space-y-6">
    <section data-testid="builder-strategies" aria-label="Strategy for each asset">
      <div className="mb-2 flex min-w-0 items-center justify-between gap-2 sm:hidden max-sm:[@media(max-height:640px)]:mb-0">
        <label className="min-w-0 text-sm font-medium">
          <span className="sr-only">Choose an allocation</span>
          <select className="h-11 max-w-full rounded-full border border-line bg-surface px-3" value={entry.assetId} onChange={event=>setPicked(event.target.value)}>
            {draft.allocations.map(row=>{const target=assetOf(view,row.assetId);return target && <option key={row.assetId} value={row.assetId}>{target.symbol} · {percentText(row.weightBps)}%</option>;})}
          </select>
        </label>
        {reviewLink}
      </div>
      <div className="mb-4 hidden flex-wrap gap-2 sm:flex" role="group" aria-label="Choose an allocation">{draft.allocations.map((row) => {
        const target=assetOf(view,row.assetId); return target && <button key={row.assetId} type="button" aria-pressed={row.assetId === entry.assetId} onClick={() => setPicked(row.assetId)} className={cx("flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm",row.assetId === entry.assetId ? "border-fg bg-subtle font-semibold" : "border-line")}><AssetIcon assetId={target.id} size={22}/>{target.symbol}<span className="num text-muted">{percentText(row.weightBps)}%</span></button>;
      })}{reviewLink}</div>
      <div data-testid={`builder-strategy-row-${entry.assetId}`} data-strategy={pickedKey}>
        <div className="grid grid-cols-2 gap-3" role="group" aria-label={`Strategy products for ${asset.symbol}`}>{cards.map((card) => {
          const option = optionsWithPlans.find((opt) => opt.key === card.key);
          const active = pickedKey === card.key || (card.label === "Custom strategy" && pickedKey.startsWith("custom:"));
          return <button key={card.label} type="button" data-testid={`builder-product-${card.image}`} disabled={!option} aria-pressed={active} onClick={() => option && assign(entry.assetId,option.strategy)} className={cx("group relative flex flex-col items-stretch overflow-hidden rounded-card border bg-surface p-3 text-left sm:p-4",active ? "border-fg" : "border-line hover:border-line-strong")}><span className="absolute top-3 right-3 z-10 grid size-5 place-items-center rounded-full border border-line-strong bg-surface" aria-hidden="true">{active && <IconCheck size={13}/>}</span>{art?.[card.slot] && <span className="mb-2 flex h-20 items-center justify-center overflow-hidden rounded-control bg-subtle sm:mb-3 sm:h-24 [&>*]:w-24">{art[card.slot]}</span>}<span className="block font-semibold">{card.image === "strategies" && mainUsdc && <ProtocolIcon protocol="aave" size={16} className="mr-1 align-middle"/>}{card.image === "vaults" && spark && <ProtocolIcon protocol="spark" size={16} className="mr-1 align-middle"/>}{card.label}</span><span className="mt-1 block text-xs text-muted sm:text-sm">{card.body}</span>{option?.group === "Planned" && <span className="mt-2 block text-xs font-medium text-muted">Planning only</span>}</button>;
        })}</div>
        <details className="mt-3 rounded-control border border-line p-3 text-sm"><summary className="cursor-pointer font-medium">All templates for {asset.symbol}</summary><label className="mt-3 block">Assigned strategy<select className={INPUT+" mt-1"} value={pickedKey} onChange={(e) => {const option=optionsWithPlans.find((opt) => opt.key === e.target.value);if(option) assign(entry.assetId,option.strategy);}} data-testid={`builder-strategy-${entry.assetId}`}>{optionsWithPlans.map((opt) => <option value={opt.key} key={opt.key}>{opt.label}{opt.group ? ` · ${opt.group}` : ""}</option>)}</select></label></details>
        <p className="mt-2 text-sm text-muted" role="status">{asset.symbol} · {strategyLabel(view,entry.strategy)}</p>
      </div>
    </section>
    <div id="builder-returned-strategy" tabIndex={-1} className="scroll-mt-28 space-y-4 focus:outline-none">
    {recommendation && <section className="rounded-card border border-line-strong bg-subtle p-4" aria-label="Strategy from Discover"><p className="font-semibold">{recommendation.template.name}</p><p className="mt-1 text-sm text-muted">Choose the allocation that should use this strategy.</p>
      <div className="mt-3 flex flex-wrap gap-2">{draft.allocations.map((row) => {
        const target = assetOf(view,row.assetId);
        const match = target && strategyOptions(target,view,imported).find((opt) => opt.key === `curated:${recommendation.template.profile}`);
        if (!match) return null;
        return <Button key={row.assetId} size="sm" variant="secondary" disabled={strategyKey(row.strategy) === match.key} onClick={() => {setPicked(row.assetId);assign(row.assetId,match.strategy);}}>{strategyKey(row.strategy) === match.key ? "Assigned to" : "Use for"} {target?.symbol}</Button>;
      })}</div>
      {!draft.allocations.some((row) => {const target = assetOf(view,row.assetId);return target && strategyOptions(target,view,imported).some((opt) => opt.key === `curated:${recommendation.template.profile}`);}) && <p className="mt-2 text-sm">No compatible asset in your current allocation. <button className={TEXT_LINK} onClick={() => go("1")}>Edit assets</button></p>}
    </section>}
      {catalogue}
    </div>
    <DraftYieldEstimate draft={draft} scope="Selected strategies · target allocations"/>
    <div data-testid="builder-strategy-ways" className="divide-y divide-line rounded-card border border-line bg-surface">
      <Link href="/discover?from=builder" className="flex items-center gap-3 p-4 hover:bg-subtle" data-testid="builder-handoff-discover"><IconDiscover size={22}/><span className="flex-1"><span className="block font-medium">Explore Discover</span><span className="text-sm text-muted">Bring a compatible strategy back to this draft.</span></span><span aria-hidden="true">→</span></Link>
      <div className="p-4"><ImportFile status={importedMode ? <StatusMark item={importedMode}/> : null} imported={imported} onLoaded={(canonical) => update((now) => now.imports.includes(canonical) ? now : {...now,imports:[...now.imports,canonical]})} assignments={(strategy) => draft.allocations.flatMap((row) => {
        const target = assetOf(view,row.assetId);
        const opt = target && strategyOptions(target,view,[strategy]).find((candidate) => candidate.key === `import:${strategy.hash}`);
        return target && opt ? [{assetId:row.assetId,label:target.symbol,selected:strategyKey(row.strategy) === opt.key,apply:() => {setPicked(row.assetId);assign(row.assetId,opt.strategy);}}] : [];
      })}/></div>
    </div>
  </div>;
}

/**
 * Import a strategy file for planning. The text goes through the app's existing `parseStrategy` (the SDK's own
 * validator) and through nothing else. Imported text is untrusted: it is never rendered here, only its content hash.
 */
function ImportFile({ onLoaded, imported, assignments, status }: {
  onLoaded: (canonical: string) => void;
  imported: CheckedStrategy[];
  assignments: (strategy: CheckedStrategy) => { assetId: string; label: string; selected: boolean; apply: () => void }[];
  status: React.ReactNode;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [hints, setHints] = useState<string[]>([]);
  const [last, setLast] = useState<string | null>(null);
  const revision = useRef(0);
  const loadedStrategy = imported.find((entry) => entry.hash === last);
  const matches = loadedStrategy ? assignments(loadedStrategy) : [];
  const check = (source: string) => {
    const outcome = parseStrategy(source);
    if (outcome.ok) {
      if (imported.length >= 10 && !imported.some((entry) => entry.hash === outcome.strategy.hash)) {
        setError("This draft already contains ten strategy files");
        setLast(null);
        setHints([]);
        return;
      }
      onLoaded(outcome.strategy.canonical);
      setLast(outcome.strategy.hash);
      setError(null);
      setHints([]);
      setText("");
    } else {
      setError(outcome.error);
      setHints(refusalHints(source));
      setLast(null);
    }
  };
  const openFile = async (file?: File) => {
    if (!file) return;
    const current = ++revision.current;
    setError(null);
    setLast(null);
    setHints([]);
    if (file.size > IMPORT_LIMIT) {
      setError(`Choose a JSON file smaller than ${IMPORT_LIMIT.toLocaleString("en-US")} bytes`);
      return;
    }
    try {
      const source = await file.text();
      if (current === revision.current) check(source);
    } catch {
      if (current === revision.current) setError("The browser could not read this file. Paste its JSON below");
    }
  };
  return (
    <details className="group" data-testid="builder-import">
      <summary className="flex items-center justify-between gap-3" data-testid="builder-import-toggle">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.9375rem] font-medium">
            Import a strategy file
            {status}
          </span>
          <span className="mt-0.5 block text-sm text-muted">A compatible JSON strategy. It is checked in your browser and grants nothing.{imported.length > 0 ? ` ${imported.length} loaded on this device.` : ""}</span>
        </span>
        <IconChevronDown size={16} className="shrink-0 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-4 space-y-3">
        <label className="block text-sm">
          <span className="font-medium">Choose a JSON file</span>
          <input type="file" accept=".json,application/json" className="mt-2 block w-full text-sm file:mr-3 file:cursor-pointer file:rounded-full file:border file:border-line-strong file:bg-bg file:px-4 file:py-2 file:text-fg" data-testid="builder-import-file" onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void openFile(file);
          }} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Or paste strategy JSON</span>
          <textarea value={text} onChange={(event) => { revision.current++; setText(event.target.value); setError(null); setLast(null); }} rows={4} spellCheck={false} autoComplete="off" maxLength={IMPORT_LIMIT * 2} placeholder='{"schema":"peridot.strategy/v1", …}' className="mt-1.5 w-full min-w-0 rounded-control border border-line-strong bg-bg p-3 font-mono text-xs outline-none focus:border-fg" data-testid="builder-import-text" />
        </label>
        <Button variant="secondary" size="sm" disabled={text.trim() === ""} onClick={() => check(text)} data-testid="builder-import-submit">
          Check pasted JSON
        </Button>
        {last ? (
          <div className="space-y-2 text-sm" role="status" data-testid="builder-import-ok" data-hash={last}>
            <p className="font-medium">Loaded for planning. No authority was granted.</p>
            {matches.length === 0 ? <p className="text-muted">None of your selected assets supports this template. Return to Assets to change your mix.</p> :
              <div className="flex flex-wrap gap-2">{matches.map((target) => (
                <Button key={target.assetId} size="sm" variant="secondary" disabled={target.selected} onClick={target.apply} data-testid={`builder-apply-import-${target.assetId}`}>{target.selected ? "Assigned to" : "Use for"} {target.label}</Button>
              ))}</div>}
            <details><summary className="cursor-pointer text-xs text-muted">Template hash</summary><p className="mt-1 break-all font-mono text-xs">{last}</p></details>
          </div>
        ) : null}
        {error ? (
          <div className="rounded-control border border-danger bg-danger-soft p-3.5 text-sm" role="alert" data-testid="builder-import-error">
            <p className="font-medium">Not loaded: {error}.</p>
            {hints.length > 0 ? (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-muted">
                {hints.map((hint) => (
                  <li key={hint}>{hint}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        <p className="text-xs text-faint">At most {IMPORT_LIMIT.toLocaleString("en-US")} characters. The file is not uploaded anywhere.</p>
      </div>
    </details>
  );
}
