"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ProtocolIcon } from "@/components/marks";
import { useNow } from "@/components/pages/other-networks";
import { Help } from "@/components/ui/tooltip";
import { parseAmount } from "@/lib/amount";
import { CAPABILITIES } from "@/lib/portfolio/capabilities";
import { formatMoney, parseMoney, percentText, type DisplayCurrency, type EnvironmentKey, type PortfolioDraft } from "@/lib/portfolio/plan";
import { formatYieldRate, getPortfolioYieldEstimate, draftYieldAllocations, readCurrentAaveYield, readCurrentSparkYield, type YieldAllocation, type YieldCosts } from "@/lib/portfolio/yield-observations";

const rateLabels = {
  "supply-apr":"Supply APR", "vault-apy":"Vault APY at the observed savings rate",
  "trailing-return":"Observed period return", none:"Protocol income",
} as const;
const guide = "/docs/yield-and-price-rules#yield-estimates";
const costFields: readonly {key:keyof YieldCosts; label:string}[] = [
  {key:"protocolFeesRay",label:"Additional protocol fees"}, {key:"managementFeesRay",label:"Management fees"},
  {key:"gasRay",label:"Network fees"}, {key:"borrowingRay",label:"Borrowing costs"},
];
export interface YieldEstimateProps {
  environment: EnvironmentKey;
  allocations: readonly YieldAllocation[];
  currency: DisplayCurrency;
  amount?: string;
  reserveBps?: number;
  scope?: string;
}

type PlanProps = {draft: PortfolioDraft; scope?: string};

export function DraftYieldEstimate({draft,scope}: PlanProps) {
  return <YieldEstimate key={draft.id} environment={draft.environment} currency={draft.displayCurrency}
    amount={draft.targetAmount} reserveBps={draft.reserveBps} allocations={draftYieldAllocations(draft)} scope={scope}/>;
}

export function YieldEstimate(props: YieldEstimateProps) {
  return <EstimatePanel key={props.environment+"-"+(props.scope??"")} {...props}/>;
}

function EstimatePanel({environment,currency,amount,allocations,reserveBps,scope}: YieldEstimateProps) {
  const [entries,setEntries] = useState<Partial<Record<keyof YieldCosts,string>>>({});
  const costs: Partial<YieldCosts> = {};
  for (const {key} of costFields) {
    const parsed = parseAmount(entries[key]??"",25);
    costs[key] = parsed.ok ? parsed.value : null;
  }
  const principal = parseMoney(amount ?? "");
  const input = {environment, allocations, reserveBps, principalCents:principal, costs};
  const reference = getPortfolioYieldEstimate(input);
  const needsAave = environment === "mainnet" && reference.rows.some(row => row.protocol === "Aave V3");
  const needsSpark = environment === "mainnet" && reference.rows.some(row => row.protocol === "Spark");
  const now = useNow(needsAave || needsSpark);
  const aave = useQuery({queryKey:["yield","196","aave-v3-usdc"], queryFn:()=>readCurrentAaveYield(),
    enabled:needsAave, staleTime:60_000, refetchInterval:needsAave ? 120_000 : false, retry:false});
  const spark = useQuery({queryKey:["yield","196","spark-spusdc"], queryFn:()=>readCurrentSparkYield(),
    enabled:needsSpark, staleTime:60_000, refetchInterval:needsSpark ? 120_000 : false, retry:false});
  const estimate = getPortfolioYieldEstimate(input, now, needsAave ? aave.data : undefined, needsSpark ? spark.data : undefined);
  const partial = estimate.grossApyRay === null && estimate.coveredWeightBps > 0;
  const uncovered = 10_000 - estimate.coveredWeightBps;
  const amountAvailable = principal !== null && principal > 0n;
  return <section className="min-w-0 scroll-mt-40 space-y-3 rounded-card border border-line bg-surface p-4 sm:p-5" aria-label="Yield estimate" data-testid="yield-estimate" data-environment={environment} data-coverage-bps={estimate.coveredWeightBps}>
    <header>
      <h3 className="text-base font-semibold">Yield estimate<Help label="Yield estimate" href={guide}>Estimates use comparable rates for the selected investments. Fees, prices and rates can change.</Help></h3>
      {scope && <p className="mt-0.5 text-xs text-muted">{scope}</p>}
    </header>
    <dl className="grid grid-cols-2 gap-3 border-y border-line py-3">
      <Metric label="Estimated gross APY" value={formatYieldRate(estimate.grossApyRay)}/>
      <Metric label="Estimated net annual yield" value={formatYieldRate(estimate.netAnnualRateRay)}/>
    </dl>
    <div>
      <div className="flex items-center justify-between gap-2 text-sm"><span>Rate coverage</span><strong className="num">{percentText(estimate.coveredWeightBps)}% of plan</strong></div>
      {estimate.grossApyRay !== null && estimate.netAnnualRateRay === null && <p className="mt-1 text-xs leading-5 text-muted">Open provider rates and costs to enter your net yield assumptions.</p>}
      {uncovered > 0 && <p className="mt-1 text-xs leading-5 text-muted">{partial ? `Covered allocations contribute ${formatYieldRate(estimate.coveredContributionAprRay)} to the plan’s gross APR. ` : ""}A complete estimate needs comparable rates for the remaining {percentText(uncovered)}%.</p>}
    </div>
    {amountAvailable ? <dl className="grid grid-cols-2 gap-3" aria-label="Estimated gross income">
      <Metric label="Est. gross per month" value={income(estimate.grossMonthlyCents,currency)}/>
      <Metric label="Est. gross per year" value={income(estimate.grossAnnualCents,currency)}/>
    </dl> : <p className="text-xs leading-5 text-muted">Add a planned amount to estimate monthly and annual income in {currency}.</p>}
    <details className="border-t border-line">
      <summary className="cursor-pointer pt-3 text-sm font-medium">Provider rates and costs</summary>
      <div className="mt-3 space-y-4">
        <p className="text-sm">Weighted gross APR · {formatYieldRate(estimate.weightedGrossAprRay)}</p>
        <ul className="divide-y divide-line border-y border-line" aria-label="Yield contributions">{estimate.rows.map((row,index)=>{
          const asset = CAPABILITIES[environment].assets.find(a=>a.id===row.assetId);
          const nominalApr = row.aprRay ?? (row.rateType === "supply-apr" || row.rateType === "none" ? row.rateRay : null);
          const validWeight = Number.isInteger(row.weightBps) && row.weightBps >= 0 && row.weightBps <= 10_000;
          const contribution = nominalApr !== null && row.freshness === "fresh" && validWeight
            ? nominalApr * BigInt(row.weightBps) / 10_000n : null;
          return <li key={row.assetId+"-"+index} className="space-y-1 py-2.5 text-sm" data-yield-asset={row.assetId}>
            <div className="flex flex-wrap items-center justify-between gap-1">
              <strong className="flex min-w-0 items-center gap-1.5">{row.protocol && <ProtocolIcon protocol={row.protocol==="Aave V3"?"aave":"spark"} label="" size={16}/>}
                {asset?.symbol ?? row.label}{row.protocol ? " · "+row.protocol : ""}</strong>
              <span className="num text-xs">{percentText(row.weightBps)}% allocation</span>
            </div>
            <p>{rateLabels[row.rateType]} · {formatYieldRate(row.rateRay)}{row.freshness==="stale" && " · stale"}</p>
            {row.rateType==="vault-apy" && nominalApr!==null && <p className="text-xs text-muted">Nominal APR · {formatYieldRate(nominalApr)}</p>}
            {row.borrowAprRay!=null && <p className="text-xs text-muted">Variable borrow APR · {formatYieldRate(row.borrowAprRay)} · applies to outstanding debt</p>}
            {contribution !== null && <p className="text-xs text-muted">Weighted contribution to plan APR · {formatYieldRate(contribution)}</p>}
            <p className="break-words text-xs leading-5 text-muted">{row.source}{row.observedAt && <> · <time dateTime={row.observedAt}>{row.periodStart && utc(row.periodStart)+" – "}{utc(row.observedAt)} UTC</time></>}{row.blockNumber != null && <> · block {row.blockNumber}</>}</p>
            {row.trailingReturn && <p className="mt-1 text-xs leading-5 text-muted">Historical share return · {formatYieldRate(row.trailingReturn.rateRay)}
              {" · "}<time dateTime={row.trailingReturn.periodStart}>{utc(row.trailingReturn.periodStart)}</time> – <time dateTime={row.trailingReturn.observedAt}>{utc(row.trailingReturn.observedAt)}</time> UTC
              {" · "}block {row.trailingReturn.blockNumber}</p>}
          </li>;
        })}</ul>
        {(needsAave || needsSpark) && <div className="space-y-1">
          <div className="flex flex-wrap gap-x-4">
            {needsAave && <RefreshRate label="Aave" busy={aave.isFetching} refresh={()=>void aave.refetch()}/>}
            {needsSpark && <RefreshRate label="Spark" busy={spark.isFetching} refresh={()=>void spark.refetch()}/>}
          </div>
          {needsAave && aave.isError && <p className="text-xs text-muted" role="status">The latest Aave read is unavailable.</p>}
          {needsSpark && spark.isError && <p className="text-xs text-muted" role="status">The latest Spark read is unavailable.</p>}
        </div>}
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Annual cost assumptions</legend>
          <p className="text-xs leading-5 text-muted">Enter annual costs as a percentage of starting capital. Entries apply to this view. Leave unknown costs blank.</p>
          <div className="grid grid-cols-2 gap-3">{costFields.map(({key,label})=>{
            const value=entries[key]??"";
            const invalid=value.trim()!=="" && costs[key]===null;
            return <label key={key} className="min-w-0 text-xs text-muted">{label} (%)
              <input inputMode="decimal" autoComplete="off" maxLength={30} value={value} placeholder="Unknown" aria-invalid={invalid}
                onChange={event=>{const next=event.target.value; setEntries(previous=>({...previous,[key]:next}));}}
                className="mt-1 h-10 w-full rounded-control border border-line bg-surface px-2.5 text-sm text-fg aria-invalid:border-danger"/>
              {invalid && <span className="mt-1 block">Enter a nonnegative percentage.</span>}</label>;
          })}</div>
        </fieldset>
        {amountAvailable && <dl className="grid grid-cols-2 gap-3" aria-label="Estimated net income">
          <Metric label="Est. net per month" value={income(estimate.netMonthlyCents,currency)}/>
          <Metric label="Est. net per year" value={income(estimate.netAnnualCents,currency)}/>
        </dl>}
        <p className="text-xs leading-5 text-muted">{estimate.assumption}</p>
        {estimate.issues.length>0 && <ul className="space-y-1 text-xs leading-5 text-muted">{estimate.issues.map(issue=><li key={issue}>{issue}</li>)}</ul>}
      </div>
    </details>
  </section>;
}

function RefreshRate({label,busy,refresh}:{label:string;busy:boolean;refresh:()=>void}) {
  return <button type="button" className="min-h-11 text-sm font-medium underline underline-offset-4" disabled={busy} onClick={refresh}>
    {busy ? "Reading "+label+" rate…" : "Refresh "+label+" rate"}
  </button>;
}
function Metric({label,value}:{label:string;value:string}) {
  return <div><dt className="text-xs leading-5 text-muted">{label}</dt><dd className="num break-words text-base font-semibold">{value}</dd></div>;
}
function income(cents:bigint|null, currency:DisplayCurrency) {
  return cents===null ? "Unavailable" : formatMoney(cents,currency);
}
function utc(iso:string) { return iso.slice(0,16).replace("T"," "); }
