"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { PORTFOLIO_CAPABILITIES, priceRuleDestinations, priceRuleTransferNote, priceLevelUsd, priceRuleOverlaps, validatePriceRules, type PriceRule, type PriceThreshold } from "@peridot/strategy-sdk/portfolio";
import { AssetIcon } from "@/components/marks";
import { Button } from "@/components/ui/core";
import { Help } from "@/components/ui/tooltip";
import type { PortfolioDraft } from "@/lib/portfolio/plan";
import { PriceRulePositions } from "./price-rule-positions";
import { INPUT } from "./bits";

const assets = PORTFOLIO_CAPABILITIES.assets;
const asset = (id: string) => assets.find(item => item.id === id);
const kindNames = { "take-profit": "Take profit", "stop-loss": "Stop loss", oco: "Linked take-profit and stop-loss (OCO)" };
const destinationNames = { hold: "Hold proceeds", "spark-savings": "Spark savings", "aave-lending": "Aave lending" };
const referenceNames = { manual: "Custom reference", "entry-price": "Entry price", "average-cost": "Average purchase cost" };
const recurrenceNames = { once: "One time", "daily-review": "Daily review", "weekly-review": "Weekly review" };
const freshTrigger = (): PriceThreshold => ({ unit: "percent", value: "" });
const help = "/docs/yield-and-price-rules#price-rules";

function defaultDestination(assetId: string): PriceRule["destination"] {
  const destinations = priceRuleDestinations(assetId);
  const preferred = destinations.find(asset => asset.id === "xlayer-196:usdc" || asset.id === "xlayer-1952:musdc");
  return { assetId: preferred?.id ?? destinations[0]?.id ?? "", strategy: "hold" };
}

function newRule(assetId: string): PriceRule {
  return {
    id: crypto.randomUUID(), assetId, kind: "take-profit", referenceMethod: "manual", referencePriceUsd: "",
    takeProfit: freshTrigger(), size: { unit: "percent", value: "" }, destination: defaultDestination(assetId),
    maxExecutionLossBps: 50, response: "notify", expiresOn: null, recurrence: "once",
  };
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block min-w-0 text-sm"><span className="mb-1 block font-medium">{label}</span>{children}</label>;
}
function Decimal({value, change}: {value:string; change:(value:string)=>void}) {
  return <input className={INPUT} type="text" inputMode="decimal" maxLength={43} value={value} onChange={event => change(event.target.value)}/>;
}
function Select<T extends string>({value, choices, change}: {value:T; choices:Record<T,string>; change:(value:T)=>void}) {
  return <select className={INPUT} value={value} onChange={event => change(event.target.value as T)}>
    {Object.entries<string>(choices).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
  </select>;
}
function TriggerFields({title, trigger, onChange}: {title:string; trigger:PriceThreshold; onChange:(value:PriceThreshold)=>void}) {
  return <fieldset className="min-w-0 rounded-control border border-line p-3"><legend className="px-1 text-sm font-semibold">{title}</legend>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={title + " trigger type"}><Select value={trigger.unit} choices={{usd:"Price in USD",percent:"Move from reference (%)"}} change={unit => onChange({unit,value:""})}/></Field>
      <Field label={trigger.unit === "usd" ? title + " price (USD)" : title === "Take profit" ? "Increase from reference (%)" : "Decline from reference (%)"}><Decimal value={trigger.value} change={value=>onChange({...trigger,value})}/></Field>
    </div>
  </fieldset>;
}

function RuleDiagram({rule}: {rule:PriceRule}) {
  const symbol = asset(rule.assetId)?.symbol ?? rule.assetId;
  const transferNote = priceRuleTransferNote(rule.assetId, rule.destination.assetId);
  const thresholdLabel = (t:PriceThreshold, side:"take-profit"|"stop-loss") =>
    "$" + priceLevelUsd(rule.referencePriceUsd,t,side) + (t.unit === "percent" ? " (" + (side==="take-profit" ? "+" : "−") + t.value + "%)" : "");
  return <figure aria-label={symbol + " planned price triggers"} className="my-3 min-w-0 rounded-control border border-line bg-subtle p-3 text-sm">
    <div className="space-y-2 border-l-2 border-line-strong pl-3 [overflow-wrap:anywhere]">
      {rule.takeProfit && <p className="flex flex-wrap justify-between gap-x-2"><strong>↑ Take profit</strong><span className="num">{thresholdLabel(rule.takeProfit, "take-profit")}</span></p>}
      <p className="flex flex-wrap justify-between gap-x-2 border-y border-dashed border-line py-1 text-muted">{referenceNames[rule.referenceMethod]}<span className="num">${rule.referencePriceUsd}</span></p>
      {rule.stopLoss && <p className="flex flex-wrap justify-between gap-x-2"><strong>↓ Stop loss</strong><span className="num">{thresholdLabel(rule.stopLoss, "stop-loss")}</span></p>}
    </div>
    <figcaption className="mt-3 border-t border-line pt-2">{rule.kind === "oco" ? "Either trigger uses one shared reservation" : "Planned reservation"} · <strong>{rule.size.value}{rule.size.unit === "percent" ? "% of " + symbol : " " + symbol}</strong>
      {rule.size.unit === "quantity" && " of " + rule.size.plannedPositionUnits + " planned " + symbol}
      <span className="mt-1 block">→ {asset(rule.destination.assetId)?.symbol} · {destinationNames[rule.destination.strategy]}</span>
      {transferNote && <span className="mt-1 block text-xs text-muted">{transferNote}</span>}
    </figcaption>
  </figure>;
}

export function PriceRuleList({rules, actions}: {rules?:PriceRule[]; actions?:(rule:PriceRule)=>ReactNode}) {
  if (!rules?.length) return null;
  return <div className="space-y-3"><ul className="space-y-3" aria-label="Planned asset price rules">{rules.map(rule => <li key={rule.id} className="min-w-0 rounded-control border border-line p-3">
    <div className="flex flex-wrap items-center gap-2"><AssetIcon assetId={rule.assetId} size={22}/><strong>{asset(rule.assetId)?.symbol}</strong><span className="text-sm">{kindNames[rule.kind]}</span></div>
    <RuleDiagram rule={rule}/>
    <p className="text-xs text-muted">Planning only · {rule.response === "notify" ? "Notify" : "Request owner approval"} · Max execution loss {rule.maxExecutionLossBps / 100}% · {recurrenceNames[rule.recurrence]} · {rule.expiresOn ? "Expires " + rule.expiresOn + " UTC" : "No expiry"}</p>
    {actions?.(rule)}
  </li>)}</ul><PriceRulePositions rules={rules}/></div>;
}

type EditorProps = { initialAssetId?: string; overlaps?: Record<string,string[]>; assetIds: string[]; rules: PriceRule[]; onChange: (rules: PriceRule[]) => void };
export function PriceRuleEditor({assetIds,rules,onChange,overlaps={},initialAssetId}:EditorProps) {
  const [form,setForm] = useState<PriceRule | null>(null);
  const [error,setError] = useState("");
  const patch = (change:Partial<PriceRule>) => setForm(now => now ? {...now,...change} : null);
  const edit = (value:PriceRule | null) => { setError(""); setForm(value); };
  const firstSource = initialAssetId && assetIds.includes(initialAssetId) ? initialAssetId : assetIds[0];
  const existing = !!form && rules.some(r=>r.id===form.id);
  const sourceAsset = form && asset(form.assetId);
  const destinations = form ? priceRuleDestinations(form.assetId) : [];
  const transferNote = form && priceRuleTransferNote(form.assetId, form.destination.assetId);
  const save = () => {
    if (!form) return;
    try {
      const updated = existing ? rules.map(rule=>rule.id===form.id ? form : rule) : [...rules,form];
      onChange(validatePriceRules(updated,assetIds));
      edit(null);
    } catch (e) { setError(e instanceof Error ? e.message : "The rule could not be saved."); }
  };
  return <div className="min-w-0 space-y-4" data-testid="price-rule-editor">
    <p className="text-sm text-muted">Record when you would review a sale and where the proceeds would go. Price changes can skip a trigger. Monitoring, notifications and trades are unavailable for these rules.
      <Help label="Price rules" topic="price-rules" href={help}>An OCO pair links two alternatives to one reservation. Either trigger would cancel the other. Triggers cannot guarantee an exit price.</Help></p>
    <PriceRuleList rules={rules} actions={rule => <div>{overlaps[rule.assetId] && <p className="mt-2 text-sm text-muted">Check liquid quantity. This source is also assigned to {overlaps[rule.assetId]!.join(", ")}.</p>}<div className="mt-2 flex gap-2">
      <Button size="sm" variant="secondary" disabled={!!form} onClick={()=>edit(rule)}>Edit rule</Button>
      <Button size="sm" variant="ghost" disabled={!!form} onClick={()=>onChange(rules.filter(row=>row.id!==rule.id))}>Remove rule</Button>
    </div></div>}/>
    {!form && (firstSource ? <Button variant="secondary" disabled={rules.length>=20} onClick={()=>edit(newRule(firstSource))}>{initialAssetId === firstSource ? "Add " + asset(firstSource)?.symbol + " price rule" : "Add price rule"}</Button> : <p className="text-sm">Add a source asset to your plan first.</p>)}
    {form && <div className="min-w-0 space-y-4 border-t border-line pt-4">
      <h4 className="font-semibold">{existing ? "Edit price rule" : "New price rule"}</h4>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Source asset"><select className={INPUT} value={form.assetId} onChange={e=>patch({assetId:e.target.value,size:{unit:"percent",value:""},destination:defaultDestination(e.target.value)})}>{assetIds.map(id=><option key={id} value={id}>{asset(id)?.symbol} · {asset(id)?.network}</option>)}</select></Field>
        <Field label="Rule type"><Select value={form.kind} choices={kindNames} change={kind=> {
          const {takeProfit,stopLoss,...other} = form;
          setForm({...other,kind,...(kind!=="stop-loss" ? {takeProfit:takeProfit??freshTrigger()} : {}),...(kind!=="take-profit" ? {stopLoss:stopLoss??freshTrigger()} : {})});
        }}/></Field>
        <Field label="Reference method"><Select value={form.referenceMethod} choices={referenceNames} change={referenceMethod=>patch({referenceMethod})}/></Field>
        <Field label="Your reference price (USD)"><Decimal value={form.referencePriceUsd} change={referencePriceUsd=>patch({referencePriceUsd})}/></Field>
      </div>
      {overlaps[form.assetId] && <p role="status" className="rounded-control border border-line p-3 text-sm">This source is also assigned to {overlaps[form.assetId]!.join(", ")}. The quantity available after those commitments is unverified.</p>}
      {form.takeProfit && <TriggerFields title="Take profit" trigger={form.takeProfit} onChange={takeProfit=>patch({takeProfit})}/>}
      {form.stopLoss && <TriggerFields title="Stop loss" trigger={form.stopLoss} onChange={stopLoss=>patch({stopLoss})}/>}
      {form.kind === "oco" && <p className="text-sm text-muted">One cancels the other (OCO). Both triggers share the same size and proceeds plan.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Reservation unit"><Select value={form.size.unit} choices={{percent:"Percent of position",quantity:"Token quantity"}} change={unit=>patch({size:unit==="percent" ? {unit,value:""} : {unit,value:"",plannedPositionUnits:""}})}/></Field>
        <Field label={form.size.unit==="percent" ? "Position to reserve (%)" : "Quantity to reserve (" + sourceAsset?.symbol + ")"}><Decimal value={form.size.value} change={value=>patch({size:{...form.size,value}})}/></Field>
        {form.size.unit==="quantity" && <Field label={"Your planned total position (" + sourceAsset?.symbol + ")"}><Decimal value={form.size.plannedPositionUnits} change={value=>form.size.unit==="quantity" && patch({size:{...form.size,plannedPositionUnits:value}})}/></Field>}
        <Field label="Proceeds asset"><select className={INPUT} value={form.destination.assetId} onChange={e=>patch({destination:{assetId:e.target.value,strategy:"hold"}})}>
          {destinations.map(a=><option key={a.id} value={a.id}>{a.symbol} · {a.network}</option>)}</select></Field>
        <Field label="Proceeds strategy"><select className={INPUT} value={form.destination.strategy} onChange={e=>patch({destination:{...form.destination,strategy:e.target.value as PriceRule["destination"]["strategy"]}})}>
          {Object.entries(destinationNames).filter(([id])=>id==="hold" || form.destination.assetId==="xlayer-196:usdc").map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></Field>
        <Field label="Maximum execution loss (basis points)"><input className={INPUT} type="number" min={1} max={500} step={1} value={Number.isFinite(form.maxExecutionLossBps) ? form.maxExecutionLossBps : ""} onChange={e=>patch({maxExecutionLossBps:e.target.valueAsNumber})}/></Field>
        <Field label="Planned response"><Select value={form.response} choices={{notify:"Notify me", "request-approval":"Ask for my approval"}} change={response=>patch({response})}/></Field>
        <Field label="Recurrence"><Select value={form.recurrence} choices={recurrenceNames} change={recurrence=>patch({recurrence})}/></Field>
        <Field label="Expiry date (UTC, optional)"><input className={INPUT} type="date" value={form.expiresOn??""} onChange={e=>patch({expiresOn:e.target.value||null})}/></Field>
      </div>
      {transferNote && <p className="rounded-control border border-line p-3 text-sm" role="status">{transferNote}</p>}
      <p className="text-sm text-muted">100 basis points equals 1%. A future review would reject an execution loss above your limit. The reservation covers the lifetime of this rule. Repeated reviews use the same allowance. Other strategies and actual wallet balances require a separate check.</p>
      {error && <p role="alert" className="text-sm font-medium text-warning">{error}</p>}
      <div className="flex flex-wrap gap-2"><Button onClick={save}>Save planned rule</Button><Button variant="ghost" onClick={()=>edit(null)}>Cancel</Button></div>
    </div>}
    <p className="text-xs text-muted">Trailing stops, buy limits and bounded execution are planned.</p>
  </div>;
}

export function DraftPriceRules({draft,onChange,initialAssetId}: {draft:PortfolioDraft; initialAssetId?:string; onChange:(rules:PriceRule[])=>void}) {
  const overlaps = priceRuleOverlaps(
    draft.allocations.map(row=>({assetId:row.assetId,strategyCategory:row.strategy.choice==="hold" ? "hold" : row.strategy.category})),
    draft.operationPreferences??[],draft.alpha?.allowedAssetIds??[],draft.automation.rebalancingEnabled,
  );
  const sourceIds = draft.allocations.map(row=>row.assetId).filter(id => {
    const source = asset(id);
    return source && (draft.environment !== "mainnet" || (source.chainId !== 1952 && source.assetClass !== "testnet-mock"));
  });
  return <div className="min-w-0 space-y-3">
    <PriceRuleEditor key={draft.id} initialAssetId={initialAssetId} assetIds={sourceIds} rules={draft.priceRules??[]} overlaps={overlaps} onChange={onChange}/>
    <Link href={help} className="inline-block text-xs text-muted underline underline-offset-2">Price rule examples and risks</Link>
  </div>;
}
