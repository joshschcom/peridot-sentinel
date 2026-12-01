"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { ButtonLink } from "@/components/ui/core";
import { IconArrowRight } from "@/components/ui/icons";
import { VenuePreview } from "@/components/domain/venue-preview";
import { useEnvironment } from "@/hooks/use-environment";
import { consumerStrategy, productAction, productStatus, type ConsumerStrategy } from "@/lib/consumer-strategies";
import { CURATED } from "@/lib/strategy";
import { observation, ratePercent, trailingShareChange } from "@/services/chain/market-metrics";

type DetailProps={slug:string;art:ReactNode};
export function ConsumerStrategyDetail(props:DetailProps) {
  return <Suspense fallback={<ProductView {...props} fromBuilder={false}/>}><Location {...props}/></Suspense>;
}
function Location(props:DetailProps) {
  const fromBuilder=useSearchParams().get("from")==="builder";
  return <ProductView {...props} fromBuilder={fromBuilder}/>;
}
function productAccess(product:ConsumerStrategy,isMainnet:boolean) {
  if(product.destination==="upcoming") return "This product is in development.";
  if(product.destination==="research") return "Choose a network in the research feed. Coverage and timestamps are shown with each observation.";
  if(product.destination==="workshop") return "Create or import a local version. Publishing and permission grants require separate testnet reviews.";
  if(product.slug==="debt-protection") return isMainnet ? "This template applies to X Layer testnet lending accounts. Open the plan to review compatibility." : "A compatible testnet lending account, idle debt tokens and a separately reviewed grant are required.";
  if(product.network==="mainnet") return "Public X Layer mainnet access is read-only. You can inspect the venue and save a plan.";
  return "Set your targets in the Builder. Saving these preferences grants no permission to trade.";
}
function ProtocolHistory({venue}:{venue:"spark"|"aave"}) {
  const {spark,aave,from,to}=observation;
  const change=trailingShareChange(spark.fromAssetsRaw,spark.toAssetsRaw);
  const isSpark=venue==="spark";
  return <div className="space-y-4">
    <div className="border-l-2 border-line-strong pl-4">
      <h3 className="font-medium">{isSpark ? "Spark share value" : "Aave variable supply APR"}</h3>
      <p className="num mt-1 text-[1.8rem] leading-tight font-semibold">{isSpark ? change===null ? "Unavailable" : change+"%" : ratePercent(aave.liquidityRateRay)+"%"}</p>
      <p className="mt-1 text-sm text-muted">{isSpark ? `Recorded change from ${from.utc.slice(0,10)} through ${to.utc.slice(0,10)}, across blocks ${from.number.toLocaleString("en-US")}–${to.number.toLocaleString("en-US")}. This is a period return.` : `Annualized rate recorded at block ${to.number.toLocaleString("en-US")} on ${to.utc.slice(0,10)}. The rate changes with reserve demand.`}</p>
    </div>
    <VenuePreview venue={venue}/>
  </div>;
}
function ProductView({slug,art,fromBuilder}:DetailProps & {fromBuilder:boolean}) {
  const {isMainnet}=useEnvironment();
  const product=consumerStrategy(slug);
  if(!product) return null;
  const action=productAction(product);
  const profile=product.profile ? CURATED.find(entry=>entry.template.profile===product.profile) : undefined;
  const network=product.destination==="upcoming" ? "To be announced" : product.network==="mainnet" ? "X Layer Mainnet · 196" : product.network==="testnet" ? "X Layer Testnet · 1952" : product.destination==="research" ? "Network-specific feeds" : "Portfolio planning";
  const spark=slug==="everyday-savings" || slug==="smart-yield";
  const aave=slug==="passive-income" || slug==="smart-yield";
  return <article className="min-w-0" data-testid="discover-details" data-product={slug}>
    <nav aria-label="Strategy navigation" className="mb-5 flex flex-wrap items-center justify-between gap-2 text-sm"><Link href={fromBuilder?"/discover?from=builder":"/discover"} className="inline-flex min-h-11 items-center gap-2 text-muted hover:text-fg"><IconArrowRight size={16} className="rotate-180"/> All strategies</Link>{fromBuilder && <Link className="inline-flex min-h-11 items-center font-medium" href="/portfolio/create?step=2">Back to my draft</Link>}</nav>
    <header className="grid items-center gap-6 md:grid-cols-2 md:gap-10">
      <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-widget bg-subtle [&>div]:h-full [&>div]:w-full [&_img]:h-full [&_img]:object-contain">{art}</div>
      <div><p className="text-sm font-medium text-muted">{product.category} · {productStatus(product)}</p>
        <h1 className="headline mt-3">{product.name}</h1>
        <p className="lede mt-4">{product.description}</p>
        <p className="mt-5 text-sm text-muted">{productAccess(product,isMainnet)}</p>
        {action && <div className="mt-5 flex flex-wrap gap-2"><ButtonLink href={action.href} data-testid="product-action">{action.label} <IconArrowRight size={16}/></ButtonLink>
          {profile && <ButtonLink variant="secondary" href={`/discover/${profile.template.profile}${fromBuilder?"?from=builder":""}`}>Inspect testnet template</ButtonLink>}
        </div>}
      </div>
    </header>
    <dl className="my-9 grid gap-5 border-y border-line py-6 sm:grid-cols-3">
      {[[ "Assets",product.assets ],["Network",network],["Management",product.manager]].map(([label,value])=><div key={label}><dt className="text-sm text-muted">{label}</dt><dd className="mt-1 font-medium">{value}</dd></div>)}
    </dl>
    <div className="grid gap-7 md:grid-cols-2"><section><h2 className="section-title">How it works</h2><p className="mt-3 leading-relaxed text-muted">{product.mechanics}</p></section>
      <section><h2 className="section-title">What to watch</h2><p className="mt-3 leading-relaxed text-muted">{product.risk}</p></section></div>
    <section className="my-7 rounded-card bg-subtle p-5"><h2 className="font-semibold">Costs and fees</h2><p className="mt-2 text-sm leading-relaxed text-muted">{product.fees}</p></section>
    {(spark || aave) && <section className="space-y-5 border-t border-line pt-6"><h2 className="section-title">Recorded market observations</h2><div className={spark && aave?"grid gap-6 lg:grid-cols-2":"max-w-2xl"}>{spark && <ProtocolHistory venue="spark"/>}{aave && <ProtocolHistory venue="aave"/>}</div></section>}
  </article>;
}
