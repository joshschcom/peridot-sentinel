"use client";

import Link from "next/link";
import { AssetIcon, NetworkIcon } from "@/components/marks";
import { useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { TemplateFacts, TemplateIdentity } from "@/components/domain/strategy-bits";
import { Advanced, ButtonLink } from "@/components/ui/core";
import { IconArrowRight, IconArrowUpRight } from "@/components/ui/icons";
import { useEnvironment } from "@/hooks/use-environment";
import { formatAmount, formatBps } from "@/lib/amount";
import { explorerTxUrl } from "@/lib/chains";
import { EVIDENCE } from "@/lib/evidence";
import { EXPANSION } from "@/lib/expansion";
import { shortHash } from "@/lib/format";
import { CURATED, type Strategy, type StrategyProfile, budgetAsset, formatDuration, modeLabel, templateAvailability } from "@/lib/strategy";
import { STRATEGY_CONTEXT } from "@/lib/strategy-context";
import { Fold, strategyCategory } from "./discover-published";

function ExecutionReceipt({ template }: { template: Strategy }) {
  const repay = EVIDENCE.testnetAutoRepay;
  const swap = EXPANSION.demo.status === "ok" ? EXPANSION.demo.value.operatorSwap : null;
  let receipt: { hash: string; block: string; outcome: string } | undefined;
  if (template.profile === "debt-protection-v1" && repay.status === "ok") {
    const { hash, block, amountRaw, decimals, ltvBeforeBps, ltvAfterBps } = repay.value;
    receipt = { hash, block, outcome: `The operator repaid ${formatAmount(amountRaw, decimals)} mUSD from the demonstration account. Loan-to-value went from ${formatBps(ltvBeforeBps)} to ${formatBps(ltvAfterBps)}.` };
  }
  if (template.profile === "restricted-swap-v2" && swap) {
    const [input, output] = template.allowedAssets;
    if (swap.tokenIn.toLowerCase() === input.address.toLowerCase() && swap.tokenOut.toLowerCase() === output.address.toLowerCase()) {
      receipt = { hash: swap.hash, block: String(swap.block), outcome: `The demonstration account exchanged ${formatAmount(swap.amountIn, input.decimals)} ${input.symbol} for ${formatAmount(swap.amountOut, output.decimals)} ${output.symbol} through the testnet mock venue.` };
    }
  }
  if (!receipt) return <p className="text-sm text-muted">A recorded execution for this operation is unavailable in this build.</p>;
  const url = explorerTxUrl(1952, receipt.hash);
  return (
    <div data-testid="discover-recorded">
      <p className="max-w-2xl text-sm leading-relaxed">{receipt.outcome} The demonstration used its own allowance.</p>
      <p className="mt-2 text-sm text-muted">
        Block {/^\d+$/.test(receipt.block) ? BigInt(receipt.block).toLocaleString("en-US") : receipt.block}
        {" · "}
        {url ? <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-fg underline underline-offset-4">{shortHash(receipt.hash)} <IconArrowUpRight size={13} /></a> : <span className="font-mono">{shortHash(receipt.hash)}</span>}
      </p>
    </div>
  );
}

interface DetailProps { profile: StrategyProfile; art: ReactNode }

export function StrategyDetail(props: DetailProps) {
  return <Suspense fallback={<DetailView {...props} fromBuilder={false} />}><DetailLocation {...props} /></Suspense>;
}

function DetailLocation(props: DetailProps) {
  const fromBuilder = useSearchParams().get("from") === "builder";
  return <DetailView {...props} fromBuilder={fromBuilder} />;
}

function DetailView({ profile, art, fromBuilder }: DetailProps & { fromBuilder: boolean }) {
  const { isMainnet } = useEnvironment();
  const entry = CURATED.find((item) => item.template.profile === profile);
  if (!entry) return null;
  const { template } = entry;
  const debt = template.profile === "debt-protection-v1";
  const availability = templateAvailability(template, STRATEGY_CONTEXT);
  const canReview = !isMainnet && availability.canReview;
  const catalog = fromBuilder ? "/discover?from=builder" : "/discover";
  const draft = "/portfolio/create?step=2";
  const asset = budgetAsset(template);
  const amount = (raw: string) => `${formatAmount(BigInt(raw), asset.decimals)} ${asset.symbol}`;
  const permissionMetrics = [
    { label: "Total allowance", value: amount(template.budget.cumulativeRaw) },
    { label: debt ? "Loan-to-value trigger" : "Per-swap limit", value: template.profile === "debt-protection-v1" ? formatBps(template.risk.triggerLtvBps) : amount(template.budget.perCallRaw) },
    { label: "Grant duration", value: formatDuration(template.expirySeconds) },
  ];
  return (
    <article data-testid="discover-details" className="min-w-0">
      <nav aria-label="Strategy navigation" className="mb-6 flex flex-wrap items-center justify-between gap-4 text-sm">
        <Link href={catalog} data-testid="detail-back" className="inline-flex min-h-11 items-center gap-2 text-muted hover:text-fg"><IconArrowRight size={16} className="rotate-180" /> All strategies</Link>
        {fromBuilder && <Link href={draft} className="inline-flex min-h-11 items-center gap-2 font-medium hover:underline">Back to my draft <IconArrowRight size={16} /></Link>}
      </nav>
      <header className="grid items-center gap-7 md:grid-cols-[1.05fr_1fr] lg:gap-12">
        <div>{art}</div>
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted">{strategyCategory(template).label} · {modeLabel(template)}</p>
          <h1 className="mt-3 text-[clamp(2.5rem,5vw,4.75rem)] font-semibold tracking-[-0.06em] leading-[0.99]">{template.name}</h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted">{template.objective}</p>
          <p className="mt-5 flex items-center gap-1.5 text-sm font-medium"><NetworkIcon chainId={template.chainId} size={18}/>X Layer Testnet <span className="text-faint">· 1952</span></p>
          <div className="mt-6 flex flex-wrap gap-2">
            {fromBuilder || !canReview ? (
              <ButtonLink href={`${draft}&template=${profile}`} data-testid="detail-use-in-plan">Use in my plan <IconArrowRight size={16} /></ButtonLink>
            ) : (
              <>
                <ButtonLink href={`/strategies?template=${profile}#create`} data-testid="detail-adopt">{availability.canSign ? "Review and adopt" : "Review the transaction"} <IconArrowRight size={16} /></ButtonLink>
                <ButtonLink href={`${draft}&template=${profile}`} variant="secondary" data-testid="detail-use-in-plan">Use in my plan</ButtonLink>
              </>
            )}
          </div>
          {isMainnet && <p className="mt-3 text-sm text-muted">Planning is available on mainnet. This strategy executes on testnet.</p>}
          {!isMainnet && availability.reason && <p className="mt-3 text-sm text-muted">{availability.reason}</p>}
        </div>
      </header>
      <section className="mt-12 border-y border-line py-6 sm:mt-16 sm:py-8" aria-labelledby="grant-limits">
        <h2 id="grant-limits" className="text-sm font-medium text-muted">Suggested permission limits</h2>
        <dl className="mt-5 grid gap-5 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-line">
          {permissionMetrics.map(({ label, value }) => (
            <div key={label} className="min-w-0 sm:px-6 sm:first:pl-0 lg:px-9">
              <dt className="text-sm text-muted">{label}</dt>
              <dd className="num mt-1 flex items-center gap-2 text-[clamp(1.35rem,3vw,2.4rem)] font-medium tracking-tight">{(label==="Total allowance" || label==="Per-swap limit") && <AssetIcon chainId={template.chainId} address={asset.address} symbol={asset.symbol} size={24}/>} {value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <div className="my-9 grid gap-8 sm:my-12 sm:grid-cols-2 sm:gap-10">
        <section>
          <h2 className="section-title">What the agent can do</h2>
          <p className="mt-3 text-sm leading-relaxed">{template.description}</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">You set the budget and expiry before signing. Only the owner can withdraw.</p>
        </section>
        <section>
          <h2 className="section-title">Risks to consider</h2>
          <p className="mt-3 text-sm leading-relaxed">{debt ? "Repayment requires idle mUSD. If the account runs out of funds or the grant expires, debt can remain above your trigger." : "A swap can revert when the price moves beyond the circuit’s limit or the mock venue has insufficient inventory."}</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">This testnet uses mock prices and tokens. The contracts are experimental and unaudited.</p>
        </section>
      </div>
      <section className="mb-7 rounded-card bg-subtle px-5 py-5 sm:px-7" aria-labelledby="recorded-execution">
        <h2 className="mb-2 text-base font-semibold" id="recorded-execution">Recorded testnet execution</h2>
        <ExecutionReceipt template={template} />
      </section>
      <div className="mb-5"><ButtonLink variant="secondary" href={`/studio/strategies?template=${profile}`}>Fork in Studio</ButtonLink></div>
      <Fold label="Technical details and template source" className="border-b">
        <TemplateFacts template={template} />
        <p className="text-sm"><span className="text-muted">Instructions for the operator · </span>{template.agentInstructions}</p>
        <TemplateIdentity strategy={entry} />
        <Advanced label="Canonical JSON"><pre className="max-h-64 overflow-auto font-mono text-xs break-all whitespace-pre-wrap">{entry.canonical}</pre></Advanced>
      </Fold>
    </article>
  );
}
