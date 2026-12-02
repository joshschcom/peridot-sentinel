"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { AssetIcon, ProtocolIcon } from "@/components/marks";
import { ProductAssetMarks, ProductProtocolMarks } from "@/components/domain/product-protocol-marks";
import { ButtonLink } from "@/components/ui/core";
import { IconArrowRight } from "@/components/ui/icons";
import { useEnvironment } from "@/hooks/use-environment";
import { catalogueGroups, UPCOMING_STRATEGIES, productStatus, type ConsumerStrategy } from "@/lib/consumer-strategies";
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
  const {env,isMainnet}=useEnvironment();
  const groups=catalogueGroups(env);
  const cards=(products:readonly ConsumerStrategy[]) => <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{products.map(product=><ProductCard key={product.slug} product={product} art={art[product.slug]} fromBuilder={fromBuilder}/>)}</ul>;
  const templates=CURATED.map(entry=>({...entry,access:templateAvailability(entry.template,STRATEGY_CONTEXT)}));
  const active=templates.filter(({access})=>access.canSign);
  return <div className="space-y-12" data-testid="discover">
    <header className="flex flex-wrap items-end justify-between gap-5">
      <div className="min-w-0"><h1 className="headline">Discover strategies.</h1><p className="lede mt-3 max-w-2xl">Choose how you want to save, invest or protect your portfolio.</p></div>
      <ButtonLink variant="secondary" href={fromBuilder ? "/portfolio/create?step=2" : "/discover/opportunities"}>{fromBuilder ? "Back to my draft" : "Market opportunities"} <IconArrowRight size={15}/></ButtonLink>
    </header>
    <div data-testid="discover-available" className="space-y-9">
      {isMainnet ? <section aria-labelledby="discover-products">
        <h2 id="discover-products" className="section-title">Explore mainnet venues</h2>
        <p className="mt-2 text-sm text-muted">Compare savings and lending, inspect a swap, or plan a USDC allocation. Public access is read-only.</p>
        {cards(groups.venues)}
        <Link href="/trade?env=mainnet" className="mt-4 flex min-h-14 items-center justify-between gap-3 rounded-card border border-line px-4 py-3 hover:border-line-strong">
          <span className="flex items-center gap-3"><ProtocolIcon protocol="uniswap" size={26} label=""/><span><strong className="block text-sm">Uniswap V3</strong><span className="text-sm text-muted">Inspect the WOKB / USDC pool on Trade</span></span></span><IconArrowRight size={17}/>
        </Link>
      </section> : active.length>0 && <section aria-labelledby="discover-products">
        <h2 id="discover-products" className="section-title">Available on testnet</h2>
        <p className="mt-2 text-sm text-muted">Review a strategy and its limits before granting it access to test funds.</p>
        <ul className="mt-4 grid gap-4 sm:grid-cols-2">{active.map(({template})=><li key={template.profile}>
          <Link className="group flex h-full flex-col overflow-hidden rounded-widget border border-line bg-surface hover:border-line-strong sm:flex-row sm:items-center" href={`/discover/${template.profile}${fromBuilder?"?from=builder":""}`}>
            <div className="flex h-36 shrink-0 items-center justify-center bg-subtle sm:h-44 sm:w-2/5 [&>div]:h-full [&>div]:w-full [&_img]:h-full [&_img]:object-contain">{publishedArt[template.profile==="debt-protection-v1"?"protection":"liquidity"]}</div>
            <div className="min-w-0 p-4 sm:p-5"><span className="text-xs text-muted">Owner-reviewed permission</span><h3 className="mt-1 text-lg font-semibold">{template.name}</h3>
            <p className="mt-1 text-sm text-muted">{template.profile==="debt-protection-v1"?"Repay eligible debt within a capped allowance.":"Limit a test swap to one pair and a maximum amount."}</p></div>
          </Link>
        </li>)}</ul>
      </section>}
      <section><h2 className="section-title">Portfolio plans</h2>
        <p className="mt-2 text-sm text-muted">Save allocations and rules in your draft. Financial permissions have their own review.</p>
        {cards(groups.plans)}
      </section>
      <section><h2 className="section-title">Market research</h2>{cards(groups.research)}</section>
      <details className="border-t border-line pt-5">
        <summary className="cursor-pointer text-base font-semibold">{isMainnet?"Explore testnet plans":"Explore mainnet savings and lending"}</summary>
        {cards(groups.otherNetwork)}
      </details>
    </div>
    {!isMainnet && <details className="border-t border-line pt-7">
      <summary className="section-title cursor-pointer">Testnet templates and permissions</summary>
      <p className="mt-2 text-sm text-muted">Inspect the exact permissions, contracts and recorded executions behind the original templates.</p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">{templates.map(({template,hash,access})=>{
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
    <details aria-labelledby="discover-upcoming" data-testid="discover-planned" className="border-t border-line pt-5">
      <summary id="discover-upcoming" className="cursor-pointer text-base font-semibold">Coming soon · {UPCOMING_STRATEGIES.length} strategies</summary>
      <p className="mt-2 text-sm text-muted">These ideas are in development.</p>
      {cards(UPCOMING_STRATEGIES)}
    </details>
  </div>;
}
