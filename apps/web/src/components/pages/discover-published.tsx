"use client";
/**
 * Discover, third tier: strategies published to the public strategy registry (docs/STRATEGY_REGISTRY.md).
 *
 * Anyone can publish, so every item shows WHO published it (the full address) and WHICH version it is (versions are
 * immutable); two people can use the same name. An item is listed as a strategy only after the SDK accepted it: the
 * pinned registry code, the event, the stored bytes, their hash, the canonical encoding, the strategy validator and
 * the index labels. Anything else is listed apart as rejected, with the SDK's reason, without any of its text and
 * without a control. Names, descriptions and instructions are a stranger's words: plain text, never a link, never
 * acted on. Publishing gives the publisher nothing; adoption goes through the same owner review as any template.
 *
 * The history is read in pages of 100 blocks through head − 12. Which blocks were read, which were not read yet and
 * which the RPC did not serve is always stated: an unread range never reads as "nothing published".
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { StrategyBadge, TemplateFacts, TemplateText } from "@/components/domain/strategy-bits";
import { Advanced, Button, ButtonLink, Notice } from "@/components/ui/core";
import { IconAlert, IconArrowRight, IconArrowUpRight, IconChevronDown, IconSpinner } from "@/components/ui/icons";
import { IS_PRIVATE_FORK, explorerAddressUrl, explorerTxUrl } from "@/lib/chains";
import { shortHash } from "@/lib/format";
import { AssetIcon } from "@/components/marks";
import { CURATED, STRATEGY_AVAILABILITY_LABEL, type Strategy, templateAvailability, templateFacts } from "@/lib/strategy";
import { REGISTRY_PIN, STRATEGY_CONTEXT } from "@/lib/strategy-context";
import { type CoverageRange, type RegistryPinFile, blocksIn, publicationHref, rejectionMeaning } from "@/lib/strategy-registry";
import { type PublishedStrategy, type RejectedPublication, scanRegistry } from "@/services/chain/registry";

/** Pages read when the page opens: the first three (the registry's first 300 blocks) and the latest three. More only when the reader asks. */
const EARLY_PAGES = 3;
const HEAD_PAGES = 3;
const MORE_PAGES = 5;
const group = (value: bigint | number) => value.toLocaleString("en-US");
/** A fork holds the public registry's history up to the fork point plus whatever was published on the fork itself. */
export const PUBLISHED_HEADING = IS_PRIVATE_FORK ? "Published on this private fork" : "Published on testnet";
const WHERE = IS_PRIVATE_FORK ? "this private fork of X Layer testnet (not the public chain)" : "X Layer testnet";

/* ---------- shared by both tiers of Discover: the category, a quiet disclosure and the detail view ---------- */

/**
 * The catalogue category and illustration of a strategy, from its profile: what the operation is, nothing more.
 * Yield and vault categories exist only as planned items, so no profile maps to them.
 */
export function strategyCategory(template: Strategy): { label: string; art: "protection" | "liquidity" | "strategies" } {
  if (template.profile === "debt-protection-v1") return { label: "Protection", art: "protection" };
  if (template.profile === "restricted-swap-v2") return { label: "Trading", art: "liquidity" };
  return { label: "Strategy", art: "strategies" };
}

/** The permission facts that stay visible on every listing: the suggested budget and how long the grant lasts. */
export function suggestedLimits(template: Strategy): string {
  const facts = templateFacts(template);
  const pick = (label: string) => facts.find((fact) => fact.label === label)?.value ?? "";
  return `${pick("Budget")} · ${pick("Grant lifetime")}`;
}

/** A row that opens: the quiet disclosure of this page (a rule, a label and a chevron). Named group: an Advanced box inside keeps its own chevron. */
export function Fold({ label, children, className = "" }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <details className={`group/fold border-t border-line ${className}`}>
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-medium text-muted hover:text-fg">
        <span>{label}</span>
        <IconChevronDown size={16} className="shrink-0 transition-transform group-open/fold:rotate-180" />
      </summary>
      <div className="space-y-4 pt-1 pb-4 text-sm">{children}</div>
    </details>
  );
}

function BriefBlock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[0.8125rem] text-muted">{label}</div>
      <div className="mt-0.5 space-y-1 text-sm break-words">{children}</div>
    </div>
  );
}

/**
 * The detail view of a strategy, the same for a curated and a published one: its objective, what it touches, what the
 * operator may actually do, what can go wrong and what the owner signs. Every value is a fact of the validated
 * template (templateFacts); the risks are this build's standing disclosures. A published strategy's free text is
 * marked as the publisher's words.
 */
export function StrategyBrief({ template, source, proof }: { template: Strategy; source: "curated" | "published"; proof?: ReactNode }) {
  const facts = templateFacts(template);
  const pick = (label: string) => facts.find((fact) => fact.label === label)?.value ?? "";
  const published = source === "published";
  const rule = pick("Trigger") || pick("Price protection");
  return (
    <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <TemplateText label="Objective" text={template.objective} untrusted={published} source="published" />
      </div>
      <BriefBlock label="Assets and protocols">
        <p className="num">{pick("Assets")}</p>
        <p>{pick("Account type")}</p>
        <p className="text-muted">{pick("Network")}</p>
      </BriefBlock>
      <BriefBlock label="What it does">
        <p>{pick("Operation")}</p>
        {rule ? <p className="num">{rule}</p> : null}
        <p className="text-muted">{pick("Execution mode")}</p>
      </BriefBlock>
      <BriefBlock label="Risks">
        <p>Experimental software, not audited.</p>
        <p>Test tokens, mock prices{template.profile === "restricted-swap-v2" ? ", mock swap venue" : ""}.</p>
        {published ? <p className="text-muted">A listing says which text an address published. It is not a recommendation.</p> : null}
      </BriefBlock>
      <BriefBlock label="Permissions you sign">
        <p className="num">{pick("Budget")}</p>
        <p className="num">{pick("Grant lifetime")}</p>
        <p className="text-muted">Budget and time limit are {published ? "the publisher's " : ""}suggestions: set your own before you sign. Only the owner can withdraw.</p>
      </BriefBlock>
      {proof ? <div className="sm:col-span-2">{proof}</div> : null}
      <div className="sm:col-span-2">
        <TemplateText label="Instructions for the agent" text={template.agentInstructions} untrusted={published} source="published" />
        {published ? <p className="mt-1.5 text-xs text-faint">Instructions are a note from the publisher for whoever runs an operator. This app does not act on them, does not send them anywhere and no contract reads them.</p> : null}
      </div>
    </div>
  );
}

type PublicationArtwork = Partial<Record<string, ReactNode>>;

export function PublishedBand({ art }: { art: PublicationArtwork }) {
  return REGISTRY_PIN ? <Band pin={REGISTRY_PIN} art={art} /> : null;
}

function Band({ pin, art }: { pin: RegistryPinFile; art: PublicationArtwork }) {
  // "Read more" grows the recent end backwards: what was published lately is what a reader is most likely looking for.
  const [head, setHead] = useState(HEAD_PAGES);
  const scan = useQuery({ queryKey: ["registry-scan", pin.address, head], queryFn: () => scanRegistry(pin, { early: EARLY_PAGES, head }), staleTime: 60_000, retry: 0, placeholderData: keepPreviousData });
  const data = scan.data;
  const state = !data ? (scan.isError ? "unreachable" : "loading") : data.state;
  const verified = data?.state === "verified" ? data : null;
  return (
    <section aria-labelledby="discover-published" className="space-y-5" data-testid="discover-published" data-state={state} data-accepted={verified ? verified.accepted.length : ""} data-rejected={verified ? verified.rejected.length : ""} data-confirmed={verified ? verified.confirmed.toString() : ""} data-registry={pin.address}>
      <div>
        <h2 id="discover-published" className="section-title">
          {PUBLISHED_HEADING}
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-muted" data-testid="published-intro">
          Posted by anyone to the public strategy registry on {WHERE}. Names and texts are the publisher&apos;s own words. A listing is not a recommendation.
        </p>
      </div>

      {state === "loading" ? (
        <p className="flex items-center gap-2 text-sm text-muted" data-testid="published-loading" data-loading>
          <IconSpinner size={15} /> Checking the registry and reading its history…
        </p>
      ) : null}

      {data && data.state !== "verified" ? (
        <Notice tone="warning" icon={<IconAlert size={18} />} title={data.state === "mismatch" ? "Published strategies are not shown: the registry could not be verified" : "Published strategies are not shown: the registry could not be read"} data-testid="published-unverified" data-why={data.state}>
          {data.state === "mismatch" ? `The contract at the registry address is not the one this app was built for (${data.reason}). ` : `The network did not answer the registry check (${data.reason}). `}
          Nothing from it is listed and nothing from it can be adopted. The curated strategies above do not depend on it.
        </Notice>
      ) : null}
      {!data && scan.isError ? (
        <Notice tone="warning" icon={<IconAlert size={18} />} title="Published strategies are not shown: the registry could not be read" data-testid="published-unverified" data-why="unreachable">
          Nothing from it is listed and nothing from it can be adopted. The curated strategies above do not depend on it.
        </Notice>
      ) : null}

      {verified ? (
        <>
          {verified.accepted.length === 0 ? <p className="text-sm text-muted" data-testid="published-none">No accepted publication in the blocks read so far (see below for what was read).</p> : null}
          <ul className="divide-y divide-line border-y border-line empty:hidden" data-testid="published-list">
            {verified.accepted.map((item) => (
              <PublishedCard key={`${item.transactionHash}:${item.logIndex}`} item={item} art={art[strategyCategory(item.template).art]} />
            ))}
          </ul>
          {verified.rejected.length > 0 ? <RejectedList items={verified.rejected} /> : null}
          <Coverage pin={pin} ranges={verified.ranges} pages={verified.pages} pagesRead={verified.pagesRead} confirmed={verified.confirmed} busy={scan.isFetching} onMore={() => setHead((value) => value + MORE_PAGES)} onRetry={() => void scan.refetch()} />
        </>
      ) : null}
    </section>
  );
}

function PublishedCard({ item, art }: { item: PublishedStrategy; art: ReactNode }) {
  const [open, setOpen] = useState(false);
  const template = item.template;
  const availability = templateAvailability(template, STRATEGY_CONTEXT);
  const curated = CURATED.find((entry) => entry.hash.toLowerCase() === item.hash.toLowerCase());
  const txUrl = explorerTxUrl(1952, item.transactionHash);
  const creatorUrl = explorerAddressUrl(1952, item.creator);
  const key = { creator: item.creator, seriesId: item.seriesId, version: item.version, block: item.publishedBlock };
  return (
    <li className="py-4" data-testid="published-card" data-creator={item.creator} data-series={item.seriesId} data-version={item.version} data-hash={item.hash} data-block={item.publishedBlock.toString()} data-profile={template.profile} data-availability={availability.status} data-can-sign={String(availability.canSign)}>
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-8">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-base font-semibold tracking-tight break-words" data-testid="published-name">{template.allowedAssets.map(asset => <AssetIcon key={asset.address} chainId={template.chainId} address={asset.address} symbol={asset.symbol} size={20} />)}{template.name}</h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[0.8125rem] text-muted">
            <span className="num" data-testid="published-version">Version {item.version} · cannot be changed</span>
            <span aria-hidden="true">·</span>
            <span>
              by <CreatorAddress address={item.creator} />
            </span>
            {creatorUrl ? (
              <a href={creatorUrl} target="_blank" rel="noreferrer" aria-label="Publisher on the block explorer" title="Publisher on the block explorer" className="inline-flex size-6 items-center justify-center rounded-full hover:text-fg">
                <IconArrowUpRight size={13} />
              </a>
            ) : null}
            {/* Read by the checks before Details is opened; the sentence itself is shown in Details. */}
            {curated ? <span className="sr-only" data-testid="published-same-as-curated">Identical to the curated “{curated.template.name}” strategy (same content hash).</span> : null}
          </p>
          {availability.reason ? <p className="mt-1.5 text-[0.8125rem] text-warning">{availability.reason}</p> : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
          <StrategyBadge status={availability.status} />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => setOpen((value) => !value)} aria-expanded={open} data-testid="published-inspect">
              {open ? "Hide details" : "Details"}
            </Button>
            {availability.canReview ? (
              <ButtonLink size="sm" variant="secondary" href={publicationHref(key)} data-testid="published-adopt">
                {availability.canSign ? "Adopt" : "Review the transaction"} <IconArrowRight size={15} />
              </ButtonLink>
            ) : (
              <span className="inline-flex min-h-9 items-center text-sm text-muted" data-testid="published-adopt-off">
                {STRATEGY_AVAILABILITY_LABEL[availability.status]}: adoption is not offered in this build
              </span>
            )}
          </div>
        </div>
      </div>
      {open ? (
        <div className="mt-6 space-y-7 pb-3" data-testid="published-details">
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)]">
            <div className="mx-auto w-full max-w-lg">{art}</div>
            <div className="min-w-0 space-y-5">
              <TemplateText label="Description" text={template.description} untrusted source="published" />
              <StrategyBrief template={template} source="published" />
              <p className="text-sm text-muted">{template.profile === "debt-protection-v1"
                ? "This repayment strategy can reduce borrowing costs. It has no passive income to annualize."
                : "This swap strategy depends on trade prices. Its execution budget provides no passive yield estimate."}</p>
              <ButtonLink variant="secondary" href={`/studio/strategies?published=${key.creator}:${key.seriesId}:${key.version}&at=${key.block}`}>Fork in Studio</ButtonLink>
            </div>
          </div>
          <div className="space-y-1 text-sm">
            <div className="text-[0.8125rem] text-muted">Publication</div>
            <p>
              Published by <span className="font-mono text-[0.8125rem] break-all">{item.creator}</span>
            </p>
            <p>Version {item.version} of its series. A published version cannot be changed.</p>
            {curated ? <p>Its text is identical to the curated “{curated.template.name}” strategy above (same content hash).</p> : null}
          </div>
          <Fold label="Provenance and technical details">
            <dl className="space-y-2 text-[0.8125rem]">
              <div>
                <dt className="text-muted">Published in block</dt>
                <dd className="num">
                  {group(item.publishedBlock)}
                  {" · "}
                  {txUrl ? (
                    <a href={txUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-fg underline underline-offset-4">
                      {shortHash(item.transactionHash)} <IconArrowUpRight size={12} />
                    </a>
                  ) : (
                    <span className="font-mono">{shortHash(item.transactionHash)}</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Series (chosen by the publisher)</dt>
                <dd className="font-mono break-all">{item.seriesId}</dd>
              </div>
              <div>
                <dt className="text-muted">Content hash, recomputed from the stored bytes</dt>
                <dd className="font-mono break-all" data-testid="published-hash">{item.hash}</dd>
              </div>
              <div>
                <dt className="text-muted">Publication transaction</dt>
                <dd className="font-mono break-all">{item.transactionHash}</dd>
              </div>
            </dl>
            <TemplateFacts template={template} />
            <Advanced label="Canonical JSON, as stored in the registry">
              <pre className="max-h-64 overflow-auto font-mono text-xs break-all whitespace-pre-wrap">{item.canonical}</pre>
            </Advanced>
          </Fold>
        </div>
      ) : null}
    </li>
  );
}

/**
 * The publisher's address, whole in the document and short on screen: the element's text is all 42 characters (it can
 * be selected and copied, and the checks read it), and CSS clips the middle to an ellipsis, as 0x8C17…5D67 (the clipped part keeps its first character, so it starts at the sixth).
 */
function CreatorAddress({ address }: { address: string }) {
  return (
    <span className="font-mono text-fg" title={address} data-testid="published-creator">
      {address.slice(0, 5)}
      <span className="inline-block max-w-[2.1ch] truncate align-bottom">{address.slice(5, -4)}</span>
      {address.slice(-4)}
    </span>
  );
}

/** Rejected publications: who, which version, where, and why. Nothing of their content, and nothing to press. */
function RejectedList({ items }: { items: RejectedPublication[] }) {
  return (
    <div data-testid="published-rejected-list">
      <h3 className="flex flex-wrap items-baseline gap-2 text-[0.9375rem] font-semibold tracking-tight">
        Rejected publications
        <span className="num text-sm font-normal text-muted">{items.length}</span>
      </h3>
      <p className="mt-1 max-w-2xl text-sm text-muted">These posts did not pass the checks, so they are not strategies here: their text is not shown and they cannot be adopted.</p>
      <ul className="mt-3 divide-y divide-line border-y border-line text-sm">
        {items.map((item) => {
          const txUrl = explorerTxUrl(1952, item.transactionHash);
          return (
            <li key={`${item.transactionHash}:${item.logIndex}`} className="space-y-1.5 py-3.5" data-testid="published-rejected" data-creator={item.creator} data-series={item.seriesId} data-version={item.version} data-block={item.publishedBlock.toString()} data-reason={item.reason}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-2 font-medium">
                  <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-danger" />
                  Rejected · cannot be adopted
                </span>
                <span className="num text-muted">Version {item.version} · block {group(item.publishedBlock)}</span>
              </div>
              <p data-testid="published-rejected-reason">
                {rejectionMeaning(item.reason)} <span className="text-muted">Check result: “{item.reason}”.</span>
              </p>
              <p className="text-[0.8125rem] text-muted">
                Posted by <span className="font-mono break-all text-fg">{item.creator}</span>, series <span className="font-mono break-all">{shortHash(item.seriesId)}</span>, transaction{" "}
                {txUrl ? (
                  <a href={txUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono underline underline-offset-4">
                    {shortHash(item.transactionHash)} <IconArrowUpRight size={12} />
                  </a>
                ) : (
                  <span className="font-mono">{shortHash(item.transactionHash)}</span>
                )}
                .
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const STATUS_TEXT: Record<CoverageRange["status"], string> = { read: "Read", "not-read": "Not read yet", unavailable: "Could not be read" };
/** Read is a quiet filled dot, not read yet a hollow one, a range the network did not serve an amber one. */
const STATUS_DOT: Record<CoverageRange["status"], string> = { read: "bg-line-strong", "not-read": "border border-line-strong", unavailable: "bg-warning" };

function Coverage({ pin, ranges, pages, pagesRead, confirmed, busy, onMore, onRetry }: { pin: RegistryPinFile; ranges: CoverageRange[]; pages: number; pagesRead: number; confirmed: bigint; busy: boolean; onMore: () => void; onRetry: () => void }) {
  const notRead = ranges.filter((range) => range.status === "not-read");
  const failed = ranges.filter((range) => range.status === "unavailable");
  const complete = notRead.length === 0 && failed.length === 0;
  return (
    <div className="group/coverage text-sm" data-testid="published-coverage" data-complete={String(complete)} data-pages={pages} data-pages-read={pagesRead}>
      <p className="text-muted">
        {complete ? "Showing every listing in the registry's history." : "Showing listings from the blocks read so far. A listing published in blocks that were not read does not appear."}
        {failed.length > 0 ? <span className="text-warning"> Some blocks could not be read.</span> : null}
        {notRead.length > 0 ? (
          <span className="whitespace-nowrap">
            {" · "}
            <button type="button" disabled={busy} onClick={onMore} className="font-medium text-fg underline underline-offset-4 disabled:opacity-45" data-testid="published-scan-more">
              {busy ? "Reading…" : "Read more"}
            </button>
          </span>
        ) : null}
        {failed.length > 0 ? (
          <span className="whitespace-nowrap">
            {" · "}
            <button type="button" disabled={busy} onClick={onRetry} className="font-medium text-fg underline underline-offset-4 disabled:opacity-45" data-testid="published-scan-retry">
              {busy ? "Reading…" : "Try the unread ranges again"}
            </button>
          </span>
        ) : null}
      </p>
      <Fold label="How this list is read" className="mt-3">
        <p className="text-muted">
          The history is read from the registry&apos;s deployment block <span className="num text-fg">{group(pin.deploymentBlock)}</span> through block <span className="num text-fg">{group(confirmed)}</span>, which is the latest block minus {pin.confirmations} confirmations, 100 blocks at a time.
          {notRead.length > 0 ? ` Reading on goes back from the latest block, ${MORE_PAGES} pages at a time. A link to a publication always works, whatever was read here.` : ""}
        </p>
        <p className="text-muted">Each listing shows the address that published it and its version, which can never be changed. Publishing gives the publisher no access to anything: if you adopt one, you choose the operator, set the limits and sign for your own account.</p>
        <dl className="space-y-2 text-[0.8125rem]">
          <div>
            <dt className="text-muted">Registry contract</dt>
            <dd className="font-mono break-all">{pin.address}</dd>
          </div>
          <div>
            <dt className="text-muted">Runtime code hash this app requires</dt>
            <dd className="font-mono break-all">{pin.runtimeCodeHash}</dd>
          </div>
        </dl>
        <p className="text-xs text-faint">The address and code hash are fixed in this build from the reviewed deployment. No publication can change them. The registry has no owner and no upgrade.</p>
        <p>{complete ? "Every block of the registry's history was read:" : `${group(pagesRead)} of ${group(pages)} pages of the registry's history were read:`}</p>
      </Fold>
      {/* The ranges are a sibling of the disclosure, not inside it: while it is closed they stay rendered but clipped (read by assistive technology and by the checks' innerText), and opening it shows them. */}
      <ul className="num sr-only space-y-1 text-[0.8125rem] group-has-[details[open]]/coverage:not-sr-only group-has-[details[open]]/coverage:-mt-2 group-has-[details[open]]/coverage:pb-4">
        {ranges.map((range) => (
          <li key={`${range.from}`} className={`flex items-baseline gap-2 ${range.status === "read" ? "text-muted" : range.status === "unavailable" ? "text-warning" : "text-fg"}`} data-coverage={range.status} data-from={range.from.toString()} data-to={range.to.toString()}>
            <span aria-hidden="true" className={`size-1.5 shrink-0 -translate-y-px rounded-full ${STATUS_DOT[range.status]}`} />
            <span className="min-w-0">
              {STATUS_TEXT[range.status]}: blocks {group(range.from)} to {group(range.to)} ({group(blocksIn(range))} blocks){range.reason ? <span className="[overflow-wrap:anywhere]">. The network answered: {range.reason}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      <div className="border-b border-line" />
    </div>
  );
}
