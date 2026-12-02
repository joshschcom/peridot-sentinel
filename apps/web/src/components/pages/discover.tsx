"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { AssetIcon } from "@/components/marks";
import { ProductAssetMarks, ProductProtocolMarks } from "@/components/domain/product-protocol-marks";
import { ButtonLink } from "@/components/ui/core";
import { IconArrowRight } from "@/components/ui/icons";
import { useEnvironment } from "@/hooks/use-environment";
import { CONSUMER_STRATEGIES, UPCOMING_STRATEGIES, productStatus, type ConsumerStrategy } from "@/lib/consumer-strategies";
import { CURATED, templateAvailability } from "@/lib/strategy";
import { STRATEGY_CONTEXT } from "@/lib/strategy-context";
import { PublishedBand } from "./discover-published";

type ArtSet = Partial<Record<string,ReactNode>>;
interface DiscoverProps {art:ArtSet;publishedArt:ArtSet}
export function Discover(props:DiscoverProps) {
  return <Suspense fallback={<Catalogue {...props} fromBuilder={false}/>}><Location {...props}/></Suspense>;
}
function Location(props:DiscoverProps) {
  const fromBuilder=useSearchParams().get("from")==="builder";
  return <Catalogue {...props} fromBuilder={fromBuilder}/>;
}
function ProductCard({product,art,fromBuilder}:{product:ConsumerStrategy;art:ReactNode;fromBuilder:boolean}) {
  const next=product.destination==="upcoming";
  const detail=`/discover/${product.slug}${fromBuilder?"?from=builder":""}`;
  return <li className="min-w-0" data-testid="consumer-card" data-product={product.slug}>
    <Link href={detail} className="group flex h-full flex-col overflow-hidden rounded-widget border border-line bg-surface transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-4" data-testid="consumer-inspect">
      <div className={`relative overflow-hidden bg-subtle ${next?"h-28 sm:h-32":"h-40 sm:h-44 lg:h-48"}`}>
        <div className="absolute inset-0 flex items-center justify-center [&>div]:h-full [&>div]:w-full [&_img]:h-full [&_img]:object-contain">{art}</div>
        {!next && <span className="absolute top-3 left-3 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium">{productStatus(product)}</span>}
      </div>
      <div className={`flex grow flex-col ${next?"p-4":"p-5"}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-xs text-muted"><ProductProtocolMarks product={product} />{product.category}</p>
          {!next && <span className="inline-flex items-center gap-1"><ProductAssetMarks product={product} /></span>}
        </div>
        <div className="mt-1 flex items-start justify-between gap-3"><h3 className="text-[1.4rem] leading-tight font-semibold tracking-tight">{product.name}</h3><IconArrowRight size={17} className="mt-1 shrink-0 text-muted transition-transform group-hover:translate-x-0.5"/></div>
        <p className="mt-2 text-sm leading-relaxed text-muted">{product.description}</p>
      </div>
    </Link>
  </li>;
}
function Catalogue({art,publishedArt,fromBuilder}:DiscoverProps & {fromBuilder:boolean}) {
  const {isMainnet}=useEnvironment();
  return <div className="space-y-12" data-testid="discover">
    <header className="flex flex-wrap items-end justify-between gap-5">
      <div className="min-w-0"><h1 className="headline">Discover strategies.</h1><p className="lede mt-3 max-w-2xl">Choose how you want to save, invest or protect your portfolio.</p></div>
      <ButtonLink variant="secondary" href={fromBuilder ? "/portfolio/create?step=2" : "/discover/opportunities"}>{fromBuilder ? "Back to my draft" : "Market opportunities"} <IconArrowRight size={15}/></ButtonLink>
    </header>
    <section aria-labelledby="discover-products" data-testid="discover-available">
      <h2 id="discover-products" className="section-title">Explore strategies</h2>
      <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{CONSUMER_STRATEGIES.map(product=><ProductCard key={product.slug} product={product} art={art[product.slug]} fromBuilder={fromBuilder}/>)}</ul>
    </section>
    <section aria-labelledby="discover-upcoming" data-testid="discover-planned" className="border-t border-line pt-7">
      <h2 id="discover-upcoming" className="section-title">Coming soon</h2>
      <p className="mt-2 text-sm text-muted">Explore the ideas in development. Availability and release dates are still open.</p>
      <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{UPCOMING_STRATEGIES.map(product=><ProductCard key={product.slug} product={product} art={art[product.slug]} fromBuilder={fromBuilder}/>)}</ul>
    </section>
    {!isMainnet && <details className="border-t border-line pt-7">
      <summary className="section-title cursor-pointer">Testnet templates and permissions</summary>
      <p className="mt-2 text-sm text-muted">Inspect the exact permissions, contracts and recorded executions behind the original templates.</p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">{CURATED.map(({template,hash})=>{
        const access=templateAvailability(template,STRATEGY_CONTEXT);
        return <li key={hash} data-testid="discover-card" data-profile={template.profile} data-availability={access.status} data-can-sign={String(!isMainnet && access.canSign)} className="rounded-card border border-line p-4">
          <h3 className="flex flex-wrap items-center gap-2 font-semibold">{template.allowedAssets.map(asset=><AssetIcon key={asset.address} chainId={template.chainId} address={asset.address} symbol={asset.symbol} size={20}/>)}{template.name}</h3>
          <p className="mt-1 text-sm text-muted">{template.description}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <ButtonLink size="sm" variant="secondary" data-testid="discover-inspect" href={`/discover/${template.profile}${fromBuilder?"?from=builder":""}`}>Inspect template</ButtonLink>
            {!isMainnet && !fromBuilder && access.canReview && <ButtonLink size="sm" variant="ghost" data-testid="discover-adopt" href={`/strategies?template=${template.profile}#create`}>{access.canSign ? "Adopt" : "Review the transaction"}</ButtonLink>}
          </div>
        </li>;
      })}</ul>
      <Link className="mt-3 inline-flex min-h-11 items-center text-sm underline underline-offset-4" href="/studio/strategies#import">Import a shared strategy</Link>
    </details>}
    {!isMainnet && <PublishedBand art={publishedArt}/>}
  </div>;
}
