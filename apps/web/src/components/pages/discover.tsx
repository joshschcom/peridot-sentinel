"use client";
/**
 * Discover (DECISIONS D23): the curated strategy templates, then what anyone has published to the public strategy
 * registry (discover-published.tsx), then what is planned. Every curated card is one of the SDK's own templates, bound
 * to contracts deployed on X Layer testnet. There is no performance, yield, TVL, user count or creator earning on this
 * page, because none exists: the assets are test tokens and nobody has earned anything.
 * A label is derived from what this build lets a user do with the template (src/lib/strategy.ts), never typed in.
 */
import { type ReactNode, useState } from "react";
import { Disclosures } from "@/components/domain/disclosures";
import { MainnetAreaNotice } from "@/components/domain/mainnet-pilot";
import { StrategyBadge, TemplateFacts, TemplateIdentity } from "@/components/domain/strategy-bits";
import { useEnvironment } from "@/hooks/use-environment";
import { PLANNED_STRATEGIES, STRATEGY_CONTEXT } from "@/lib/strategy-context";
import { Advanced, Button, ButtonLink } from "@/components/ui/core";
import { IconArrowRight, IconArrowUpRight } from "@/components/ui/icons";
import { explorerTxUrl } from "@/lib/chains";
import { EVIDENCE } from "@/lib/evidence";
import { EXPANSION } from "@/lib/expansion";
import { shortHash } from "@/lib/format";
import { Fold, PublishedBand, StrategyBrief, strategyCategory, suggestedLimits } from "./discover-published";
import { CURATED, type CheckedStrategy, STRATEGY_AVAILABILITY_LABEL, modeLabel, templateAvailability } from "@/lib/strategy";

/** Illustrations rendered by the server route (the Art component reads the filesystem), keyed by subject. */
type ArtSet = Partial<Record<string, ReactNode>>;

/** Which subject stands for a planned category. Its picture is dimmed on the tile. */
const PLANNED_ART: Record<string, string> = { "Vault strategies": "vaults", "Liquidity positions": "strategies", "Peridot-hosted AI": "automation" };

/** One sentence per planned tile: the first of the catalogue's own description. */
const firstSentence = (text: string) => (text.includes(". ") ? text.slice(0, text.indexOf(". ") + 1) : text);

export function Discover({ art = {}, plannedArt = {} }: { art?: ArtSet; plannedArt?: ArtSet }) {
  const { isMainnet } = useEnvironment();
  if (isMainnet) {
    return (
      <MainnetAreaNotice
        area="discover"
        eyebrow="Personal"
        title="Discover"
        description="Browse curated and community-published Sentinel strategy templates."
        summary="Curated strategy templates and the on-chain Strategy Registry are deployed and verified on X Layer Testnet (1952). No mainnet strategy registry is deployed, and mainnet strategy adoption is strictly disabled."
        whatIsDisabled={[
          "Publishing strategies to an on-chain X Layer Mainnet (196) registry.",
          "Adopting or signing strategy templates against mainnet accounts.",
          "Managed vaults and third-party mainnet pools (planned roadmap only).",
        ]}
      />
    );
  }
  // The heading over the cards is derived like every label on them: it says "available" only when each can be signed here.
  const allAvailable = CURATED.length > 0 && CURATED.every((entry) => templateAvailability(entry.template, STRATEGY_CONTEXT).status === "available");
  return (
    <div className="space-y-14" data-testid="discover">
      <header className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[0.9375rem] font-medium text-muted">Discover</h1>
          <p className="headline mt-4">Find your strategy.</p>
          <p className="lede mt-4 max-w-3xl">Read exactly what each one may do, then adopt it with your own limits.</p>
        </div>
        <ButtonLink href="/strategies#import" variant="secondary" className="shrink-0 self-start sm:self-auto">
          Import a shared strategy
        </ButtonLink>
      </header>

      <section aria-labelledby="discover-available" data-testid="discover-available" data-all-available={String(allAvailable)}>
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-8">
          <h2 id="discover-available" className="section-title">
            {allAvailable ? "Available on testnet" : "Strategies in this build"}
          </h2>
          <p className="text-sm text-muted" data-testid="discover-no-metrics">
            Performance figures are not shown, because none exist yet.
          </p>
        </div>
        {CURATED.length === 0 ? <p className="mt-3 text-sm text-muted">The curated strategies are not available in this build.</p> : null}
        <ul className="mt-6 grid items-start gap-x-6 gap-y-12 lg:grid-cols-2">
          {CURATED.map((entry) => (
            <TemplateCard key={entry.hash} entry={entry} art={art[strategyCategory(entry.template).art] ?? art.strategies} />
          ))}
        </ul>
        <Disclosures className="mt-10" />
      </section>

      {/* Third tier: what anyone has posted to the public registry. Rendered only when this build reads it. */}
      <PublishedBand />

      {/* Future categories: a separate band of muted tiles (the Studio tile, dimmed), with no link or button anywhere in it. */}
      <section aria-labelledby="discover-planned" data-testid="discover-planned">
        <h2 id="discover-planned" className="section-title text-muted">
          Planned
        </h2>
        <p className="mt-1 text-sm text-muted">Not available yet. Nothing in this section can be adopted.</p>
        <ul className="mt-6 grid grid-cols-2 gap-x-3 gap-y-9 sm:gap-x-5 md:grid-cols-3">
          {PLANNED_STRATEGIES.map((item) => (
            <li key={item.name} className="min-w-0" data-planned={item.name}>
              <div className="overflow-hidden rounded-[1.5rem] bg-subtle sm:rounded-tile">
                <div className="opacity-45">{plannedArt[PLANNED_ART[item.name] ?? "strategies"] ?? null}</div>
              </div>
              <h3 className="mt-4 text-base font-semibold tracking-tight text-muted sm:text-lg">{item.name}</h3>
              <p className="mt-1 text-sm text-muted">{firstSentence(item.body)}</p>
              <p className="mt-3 inline-flex items-center gap-2 text-[0.8125rem] text-muted">
                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full border border-current" />
                <span data-strategy-availability="planned">{STRATEGY_AVAILABILITY_LABEL.planned}</span>
              </p>
            </li>
          ))}
        </ul>
      </section>

      <Fold label="What the labels mean" className="border-b">
        <dl className="grid gap-5 sm:grid-cols-3">
          <div>
            <dt><StrategyBadge status="available" /></dt>
            <dd className="mt-2 text-muted">Review exactly what you approve and sign it with your own wallet, on X Layer testnet.</dd>
          </div>
          <div>
            <dt><StrategyBadge status="demonstration" /></dt>
            <dd className="mt-2 text-muted">Genuine and already run on testnet, but this build does not let you sign it. Where possible you can still review it.</dd>
          </div>
          <div>
            <dt><StrategyBadge status="planned" /></dt>
            <dd className="mt-2 text-muted">On the roadmap. Nothing to adopt yet, and no date is promised.</dd>
          </div>
        </dl>
      </Fold>
    </div>
  );
}

/** A recorded public testnet transaction of this kind of operation. Evidence about the mechanism, on a demonstration account. */
function recorded(entry: CheckedStrategy): { text: string; hash: string; url: string | null } | null {
  if (entry.template.profile === "debt-protection-v1") {
    const repay = EVIDENCE.testnetAutoRepay;
    return repay.status === "ok" ? { text: "A repay-only operator has executed this kind of repayment on testnet, on a demonstration account", hash: repay.value.hash, url: explorerTxUrl(repay.value.chainId, repay.value.hash) } : null;
  }
  const swap = EXPANSION.demo.status === "ok" ? EXPANSION.demo.value.operatorSwap : null;
  return swap ? { text: "An operator has executed this kind of swap on testnet through the mock venue, on a demonstration account", hash: swap.hash, url: explorerTxUrl(1952, swap.hash) } : null;
}

/** One product of the catalogue: the illustration, what it is, and one way in. The detail view opens in place. */
function TemplateCard({ entry, art }: { entry: CheckedStrategy; art: ReactNode }) {
  const [open, setOpen] = useState(false);
  const template = entry.template;
  const availability = templateAvailability(template, STRATEGY_CONTEXT);
  const proof = recorded(entry);
  return (
    <li className="min-w-0" data-testid="discover-card" data-profile={template.profile} data-availability={availability.status} data-can-sign={String(availability.canSign)}>
      {/* The tile opens the same detail view as the Details button below, which is the keyboard control. */}
      <div className="relative cursor-pointer" onClick={() => setOpen((value) => !value)}>
        {art}
        <div className="absolute top-4 left-4 sm:top-5 sm:left-5">
          <StrategyBadge status={availability.status} />
        </div>
      </div>
      <div className="mt-5">
        <p className="text-[0.8125rem] text-muted">
          Curated · {strategyCategory(template).label} · {modeLabel(template)}
        </p>
        <h3 className="mt-1.5 text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{template.name}</h3>
        <p className="mt-2 text-[0.9375rem] text-muted lg:min-h-12">{template.description}</p>
        <p className="num mt-3 text-[0.8125rem] text-muted">Suggested limits: {suggestedLimits(template)}</p>
        <p className="mt-1 text-xs text-faint">Test tokens, mock prices{template.profile === "restricted-swap-v2" ? ", mock swap venue" : ""}. Set your own budget and time limit before you sign.</p>
        {availability.reason ? <p className="mt-2 text-[0.8125rem] text-warning" data-testid="discover-reason">{availability.reason}</p> : null}
        {open ? (
          <div className="mt-6 space-y-5 border-t border-line pt-5" data-testid="discover-details">
            <StrategyBrief
              template={template}
              source="curated"
              proof={
                proof ? (
                  <p className="text-[0.8125rem] text-muted" data-testid="discover-recorded">
                    {proof.text}:{" "}
                    {proof.url ? (
                      <a href={proof.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-fg underline underline-offset-4">
                        {shortHash(proof.hash)} <IconArrowUpRight size={12} />
                      </a>
                    ) : (
                      <span className="font-mono">{shortHash(proof.hash)}</span>
                    )}
                    . Shown as proof that it works, not as a result to expect.
                  </p>
                ) : null
              }
            />
            <Fold label="Technical details and export" className="border-b">
              <TemplateFacts template={template} />
              <TemplateIdentity strategy={entry} />
              <Advanced label="Canonical JSON">
                <pre className="max-h-64 overflow-auto font-mono text-xs break-all whitespace-pre-wrap">{entry.canonical}</pre>
              </Advanced>
            </Fold>
          </div>
        ) : null}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {availability.canReview ? (
            <ButtonLink href={`/strategies?template=${template.profile}#create`} data-testid="discover-adopt">
              {availability.canSign ? "Adopt" : "Review the transaction"} <IconArrowRight size={16} />
            </ButtonLink>
          ) : (
            <span className="inline-flex min-h-11 items-center text-sm text-muted" data-testid="discover-adopt-off">
              {STRATEGY_AVAILABILITY_LABEL[availability.status]}: adoption is not offered in this build
            </span>
          )}
          <Button variant="secondary" onClick={() => setOpen((value) => !value)} aria-expanded={open} data-testid="discover-inspect">
            {open ? "Hide details" : "Details"}
          </Button>
        </div>
      </div>
    </li>
  );
}
