"use client";
/**
 * Trade: one centred swap widget (run 10, spec §12).
 *
 * Testnet (1952): the widget quotes the Sentinel v2 swap path. It asks the pinned swap adapter what it expects for an
 * exact input, shows the demo account's idle balance, the policy and grant limits that apply, and the minimum the
 * execution policy accepts. Route, slippage, minimum output, fee, price freshness and the limits sit in one disclosure
 * row. The page compares the chain with the published v2 manifest first and shows no figure until that check passes.
 * The receipts and the full deployment and account records live on /evidence.
 *
 * What is not offered: a swap from the owner's wallet. On testnet a swap is executed by an operator inside a grant, so
 * the widget's action leads to the strategy that creates one. The indicative OKX mainnet price is a separate,
 * labelled reference under the widget and never feeds the estimate.
 *
 * The venue on testnet is an inventory-backed MOCK. It is never called Uniswap here.
 */
import { Help } from "@/components/ui/tooltip";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { Button, EmptyState, Mono, Skeleton, buttonClass, cx } from "@/components/ui/core";
import { IconAlert, IconArrowDown, IconArrowRight, IconCheck, IconChevronDown } from "@/components/ui/icons";
import { AssetNetworkBadge, ProtocolIcon } from "@/components/marks";
import { VenuePreview } from "@/components/domain/venue-preview";
import { MainnetPilotNotice } from "@/components/domain/mainnet-pilot";
import { SwitchToTestnetButton } from "@/components/shell/environment-switcher";
import { useEnvironment } from "@/hooks/use-environment";
import { formatAmount, parseAmount } from "@/lib/amount";
import { boundedRead } from "@/lib/portfolio/read-deadline";
import { TARGET_KIND } from "@/lib/chains";
import { V2_OWNER_TARGET, V2_OWNER_TARGET_REASON } from "@/services/chain/v2-owner";
import { V2OwnerFlows } from "./v2-owner";
import { readIndicativeQuote, OKX_SOURCE } from "@/services/okx";
import { OKX_SWITCHES } from "@/lib/okx-switches";
import { INDICATIVE_QUOTE, STALE_AFTER_MS, statusWords } from "@/lib/okx-portfolio";
import { useNow, useOkxScenario } from "./other-networks";
import { OKX_QUOTE_ON, OkxQuote } from "./okx-quote";
import { EXPANSION, type ExpansionManifest, V2_OP_LABEL, V2_SCOPE_LABEL, type V2Demo } from "@/lib/expansion";
import { KNOWN_ERROR_NAMES, extractRaw } from "@/lib/errors";
import { shortAddress } from "@/lib/format";
import { readV2Account, readVenueQuote, verifyV2Deployment } from "@/services/chain/expansion";
import { FORCE_FIXTURE } from "@/services/runtime";
import type { Address } from "@/services/types";

const num = (value: bigint | number) => Number(value).toLocaleString("en-US");
const utc = (seconds: bigint) => `${new Date(Number(seconds) * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
const bps = (value: number) => `${(value / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
/** v2 reads exist for the public testnet only. */
export const V2_READS_ON = TARGET_KIND === "testnet" && !FORCE_FIXTURE;

export function Trade({ poolArt }: { poolArt?: ReactNode } = {}) {
  const { isMainnet } = useEnvironment();
  if (isMainnet) return <MainnetTrade poolArt={poolArt} />;
  if (TARGET_KIND === "local") return <LocalTrade />;
  return <TestnetTrade />;
}

/* ---------- shared widget pieces ---------- */

function TradeHeader({ scope }: { scope: ReactNode }) {
  return (
    <header className="flex items-baseline justify-between gap-4 px-1">
      <h1 className="title">Trade</h1>
      <p className="text-right text-[0.8125rem] text-muted" data-testid="trade-scope">
        {scope}
      </p>
    </header>
  );
}

function TokenChip({ symbol, chainId, address }: { symbol: string; chainId: number; address: string }) {
  return (
    <span className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-line bg-bg pr-3.5 pl-1.5 text-[0.9375rem] font-semibold">
      <AssetNetworkBadge chainId={chainId} address={address} symbol={symbol} size={28} />
      {symbol}
    </span>
  );
}

function Panel({ label, aside, children, ...rest }: { label: string; aside?: ReactNode; children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  return (
    <div className="rounded-[1.25rem] bg-subtle px-4 pt-3.5 pb-4" {...rest}>
      <div className="flex items-center justify-between gap-3 text-[0.8125rem] text-muted">
        <span>{label}</span>
        {aside ? <span className="num min-w-0 truncate">{aside}</span> : null}
      </div>
      {children}
    </div>
  );
}

/** The mark between the two panels. A swap here has one direction, so it is a sign, not a control. */
function Direction() {
  return (
    <div className="relative z-10 -my-3.5 flex justify-center" aria-hidden="true">
      <span className="grid size-9 place-items-center rounded-full border-4 border-surface bg-subtle text-muted">
        <IconArrowDown size={16} />
      </span>
    </div>
  );
}

function DetailRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="num min-w-0 text-right break-words">{children}</dd>
    </div>
  );
}

/* ---------- local development chain ---------- */

/** The local development chain has its own v2 deployment with owner writes: a different page body, labelled local. */
function LocalTrade() {
  return (
    <div className="space-y-8" data-testid="trade" data-v2={V2_OWNER_TARGET ? "local" : "absent"}>
      <div className="mx-auto max-w-widget">
        <TradeHeader scope="Local chain · mock venue and vault" />
      </div>
      {V2_OWNER_TARGET ? <V2OwnerFlows target={V2_OWNER_TARGET} /> : <EmptyState title="Sentinel v2 is not in this build">{V2_OWNER_TARGET_REASON ?? "This build has no local Sentinel v2 manifest."}</EmptyState>}
    </div>
  );
}

/* ---------- mainnet (196): indicative price only ---------- */

function MainnetTrade({ poolArt }: { poolArt?: ReactNode }) {
  return (
    <div className="mx-auto max-w-widget space-y-4" data-testid="mainnet-trade" data-env="mainnet" data-writes-enabled="false">
      <TradeHeader scope="X Layer Mainnet · read-only" />
      <MainnetQuoteForm />
      <div className="divide-y divide-line border-y border-line">
        <details className="group">
          <summary className="flex items-center justify-between gap-3 py-4 text-sm font-medium">Uniswap V3 pool reference <IconChevronDown size={16} className="transition-transform group-open:rotate-180" /></summary>
          <div className="pb-4">{poolArt && <div className="mx-auto mb-2 w-32">{poolArt}</div>}<VenuePreview venue="uniswap" /></div>
        </details>
        <details className="group">
          <summary className="flex items-center justify-between gap-3 py-4 text-sm font-medium">Pilot access and receipts <IconChevronDown size={16} className="transition-transform group-open:rotate-180" /></summary>
          <div className="pb-4"><MainnetPilotNotice focus="swap" /></div>
        </details>
      </div>
      <SwitchToTestnetButton variant="secondary" className="w-full" lockedLabel="Try a swap on Testnet (1952)" testId="mainnet-trade-switch-testnet">
        Try a swap on Testnet <IconArrowRight size={16} />
      </SwitchToTestnetButton>
    </div>
  );
}

function MainnetQuoteForm() {
  const [from, setFrom] = useState<"WOKB" | "USDC">("WOKB");
  const [text, setText] = useState("1");
  const to = from === "WOKB" ? "USDC" : "WOKB";
  const parsed = parseAmount(text, from === "WOKB" ? 18 : 6);
  const amount = parsed.ok && parsed.value > 0n ? parsed.value.toString() : null;
  const scenario = useOkxScenario();
  const example = OKX_SOURCE === "example";
  const enabled = OKX_SWITCHES.quote && !!amount && (!example || (from === "WOKB" && amount === "1000000000000000000"));
  const quote = useQuery({
    queryKey: ["mainnet-rate", from, amount, scenario],
    queryFn: ({ signal }) => readIndicativeQuote(scenario, signal, { from, amountIn: amount! }),
    enabled: false, gcTime: 0, retry: false,
  });
  const result = enabled && !quote.isFetching ? quote.data : undefined;
  const now = useNow(result?.status === "ok");
  const resultText = result?.status === "ok" ? result.amountOut.replace(` ${to}`, "") : "—";
  const status = result?.status === "ok"
    ? `Observed ${result.observedAt.slice(0, 19).replace("T", " ")} UTC${now - Date.parse(result.observedAt) > STALE_AFTER_MS ? " · stale" : ""}`
    : result ? statusWords(result.status, result.reason, "quotes").label
      : quote.isFetching ? "Reading the quote…" : "Request a quote to see the estimate.";
  return (
    <form className="rounded-widget border border-line bg-surface p-2.5 sm:p-3" aria-label="Indicative swap quote" data-testid="mainnet-quote-form"
      onSubmit={(event) => { event.preventDefault(); if (enabled && !quote.isFetching) void quote.refetch(); }}>
      <div className="flex items-center justify-between px-3 py-3.5">
        <h2 className="text-lg font-semibold tracking-tight">Swap preview</h2>
        <span className="inline-flex items-center gap-1.5 text-xs text-muted"><ProtocolIcon protocol="onchainos" size={18} label="" />OKX Onchain OS{example ? " · example" : ""}</span>
      </div>
      <Panel label="You pay">
        <div className="mt-2 flex items-center gap-3">
          <input inputMode="decimal" aria-label={`Amount of ${from} to quote`} autoComplete="off" maxLength={80} value={text} onChange={(event) => setText(event.target.value)} className="amount-field min-w-0 flex-1 text-[2rem] leading-tight font-semibold tracking-tight sm:text-[2.4rem]" />
          <TokenChip symbol={from} chainId={INDICATIVE_QUOTE.chainId} address={from === "WOKB" ? INDICATIVE_QUOTE.tokenIn : INDICATIVE_QUOTE.tokenOut} />
        </div>
      </Panel>
      <div className="relative z-10 -my-3 flex justify-center">
        <button type="button" aria-label="Reverse token pair" onClick={() => setFrom(to)} className="grid size-9 place-items-center rounded-full border-4 border-surface bg-inverse text-on-inverse"><IconArrowDown size={14} /></button>
      </div>
      <Panel label="Estimated receive">
        <div className="mt-2 flex items-center gap-3">
          <output className="num min-w-0 flex-1 break-all text-[1.875rem] leading-tight font-semibold tracking-tight" aria-live="polite">{resultText}</output>
          <TokenChip symbol={to} chainId={INDICATIVE_QUOTE.chainId} address={from === "WOKB" ? INDICATIVE_QUOTE.tokenOut : INDICATIVE_QUOTE.tokenIn} />
        </div>
        <p className="mt-2 text-xs text-muted" role="status">{status}</p>
      </Panel>
      <div className="px-1 pt-3 pb-1">
        <Button type="submit" size="lg" className="w-full" disabled={!enabled || quote.isFetching}>
          {quote.isFetching ? "Reading quote…" : result ? "Refresh quote" : "Get quote"}
        </Button>
        <p className="px-2 pt-2.5 text-center text-xs text-muted">{!OKX_SWITCHES.quote ? "OKX quotes are disabled in this build." : !amount ? "Enter a positive token amount within the token’s precision." : example && !enabled ? "This example supports 1 WOKB to USDC." : "Indicative price only. No transaction or wallet connection."}</p>
      </div>
    </form>
  );
}

/* ---------- testnet (1952): the quote widget ---------- */

function TestnetTrade() {
  const manifest = EXPANSION.manifest.status === "ok" ? EXPANSION.manifest.value : null;
  // Two independent switches set by the contracts team: the base v2 deployment's and the vault's.
  const ownerWrites = V2_OWNER_TARGET !== null && V2_OWNER_TARGET.writes && V2_READS_ON;
  const vaultOn = V2_OWNER_TARGET !== null && V2_OWNER_TARGET.vault !== null && V2_READS_ON;
  const demo = EXPANSION.demo.status === "ok" ? EXPANSION.demo.value : null;
  return (
    <div className="space-y-24" data-testid="trade" data-v2={manifest ? "deployed" : "absent"}>
      <div className="mx-auto max-w-widget space-y-4">
        <TradeHeader scope="X Layer Testnet · mock tokens" />
        {!manifest ? (
          <EmptyState title="Sentinel v2 is not in this build">{EXPANSION.manifest.status === "unavailable" ? EXPANSION.manifest.reason : null}</EmptyState>
        ) : !V2_READS_ON ? (
          <WidgetMessage title="Live reads are off">{TARGET_KIND === "local" ? "This build targets the local development chain. Sentinel v2 lives on X Layer testnet, so it is not read here." : "This build runs on example data and makes no chain reads."}</WidgetMessage>
        ) : (
          <SwapWidget manifest={manifest} demo={demo} />
        )}

        {/* The mock status stays next to the action, in one line; what exactly is mocked is one tap away. */}
        <details className="group px-1 text-xs text-faint" data-testid="trade-label">
          <summary className="flex items-start justify-between gap-3">
            <span className="font-medium text-muted">Testnet mock swap</span>
            <IconChevronDown size={14} className="mt-0.5 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <p className="mt-1.5" data-testid="trade-scope-detail">
            {V2_SCOPE_LABEL}. The Uniswap V3 founder pilot has a verified mainnet swap. <Link className="font-medium underline" href="/evidence#mainnet-proof">View the evidence</Link>.
          </p>
        </details>

        <OkxQuote />

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1 text-[0.8125rem]">
          <Link href="/evidence#swap" className="inline-flex items-center gap-1 font-medium underline underline-offset-4" data-testid="trade-evidence-link">
            Receipts and verification <IconArrowRight size={14} />
          </Link>
          <details className="group min-w-0 basis-full" data-testid="trade-not-yet" data-owner-writes={String(ownerWrites)} data-vault={String(vaultOn)}>
            <summary className="inline-flex items-center gap-1 text-muted hover:text-fg">
              Not in this app yet <IconChevronDown size={14} className="transition-transform group-open:rotate-180" />
            </summary>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-muted">
              {ownerWrites ? <li>Swapping from your own wallet here. An operator swaps inside a grant; the owner flows below create the account and the grant.</li> : <li>Creating a v2 account, granting an operator or swapping from your own wallet here. The contracts are deployed, and the deployment&apos;s own switch for this app is off on testnet, so it offers none. The exact grant transaction of the swap strategy can be reviewed on Strategies.</li>}
              {vaultOn ? null : <li>The ERC-4626 vault account. It is deployed on testnet with a mock vault, and is switched off for this app there.</li>}
              {OKX_QUOTE_ON ? <li>An OKX quote for the swap itself. The indicative mainnet price is information only; every figure of the testnet swap comes from the testnet venue&apos;s mock price source.</li> : <li>Quotes from OKX Onchain OS. None is shown anywhere in this app until the provider answers; the figures on this page come from the testnet venue&apos;s mock price source.</li>}
            </ul>
          </details>
        </div>
      </div>

      {(ownerWrites || vaultOn) && V2_OWNER_TARGET ? (
        <section className="space-y-4 border-t border-line pt-10" aria-label="Your Sentinel v2 accounts" data-testid="trade-owner">
          <h2 className="text-sm font-medium text-muted">Your Sentinel v2 accounts</h2>
          <V2OwnerFlows target={V2_OWNER_TARGET} />
        </section>
      ) : null}
    </div>
  );
}

function WidgetMessage({ title, tone = "neutral", children, ...rest }: { title: string; tone?: "neutral" | "danger"; children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  return (
    <div className={cx("rounded-widget border bg-surface p-6 text-sm", tone === "danger" ? "border-danger" : "border-line")} {...rest}>
      <p className="flex items-center gap-2 font-medium">
        {tone === "danger" ? <IconAlert size={17} className="shrink-0 text-danger" /> : null}
        {title}
      </p>
      <div className="mt-1.5 text-muted">{children}</div>
    </div>
  );
}

/**
 * The widget proper. Deployment validation runs first and stays in the DOM as `v2-deployment`: nothing below it is
 * rendered, and no figure is shown, unless the chain matches the published manifest.
 */
function SwapWidget({ manifest, demo }: { manifest: ExpansionManifest; demo: V2Demo | null }) {
  const owner = demo?.owner ?? null;
  const check = useQuery({ queryKey: ["v2-deployment", manifest.contracts.factory, owner], queryFn: ({signal}) => boundedRead(() => verifyV2Deployment(manifest, owner as Address), 15000, signal), enabled: owner !== null, staleTime: 120_000, retry: false, networkMode: "always" });
  const verified = check.data?.ok === true;
  const state = owner === null ? "no-record" : check.isPending ? "loading" : check.isError ? "error" : verified ? "ok" : "mismatch";
  if (owner === null) {
    return (
      <WidgetMessage title="No quote in this build" data-testid="v2-deployment" data-state={state}>
        The recorded receipts that name the reference account&apos;s owner are not in this build, so the deployment cannot be checked. No v2 data is shown.
      </WidgetMessage>
    );
  }
  if (check.isPending) {
    return (
      <div className="rounded-widget border border-line bg-surface p-2" data-testid="v2-deployment" data-state={state}>
        <Skeleton className="h-[21rem] rounded-[1.25rem]" data-loading />
      </div>
    );
  }
  if (check.isError || !check.data) {
    return (
      <WidgetMessage title="Testnet quote temporarily unavailable" data-testid="v2-deployment" data-state={state}>
        The testnet connection could not be verified. Reconnect and try again.
        <div className="mt-4">
          <Button size="sm" variant="secondary" onClick={() => void check.refetch()}>
            Try again
          </Button>
        </div>
      </WidgetMessage>
    );
  }
  if (!verified) {
    return (
      <WidgetMessage tone="danger" title="Testnet deployment could not be verified" data-testid="v2-deployment" data-state={state}>
        <details><summary className="cursor-pointer">Verification details</summary><ul className="mt-2 list-disc pl-5">
          {check.data.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul></details>
      </WidgetMessage>
    );
  }
  return (
    <section className="rounded-widget border border-line bg-surface p-2" aria-label="Swap" data-testid="v2-deployment" data-state={state} data-block={check.data.block.number.toString()}>
      <VerifiedSwap manifest={manifest} verifiedAt={check.data.block.number} contracts={check.data.contracts} />
    </section>
  );
}

function VerifiedSwap({ manifest, verifiedAt, contracts }: { manifest: ExpansionManifest; verifiedAt: bigint; contracts: number }) {
  const { wokb, usdc } = manifest.tokens;
  const accountAddress = manifest.contracts.account;
  const account = useQuery({ queryKey: ["v2-account", accountAddress], queryFn: () => readV2Account(manifest, accountAddress), staleTime: 30_000, retry: 1 });
  const held = account.data;

  const [text, setText] = useState("");
  const parsed = parseAmount(text, wokb.decimals);
  const amountIn = parsed.ok && parsed.value > 0n ? parsed.value : null;
  const quote = useQuery({ queryKey: ["v2-quote", manifest.contracts.swap, amountIn?.toString()], queryFn: ({signal}) => boundedRead(() => readVenueQuote(manifest, wokb.address, amountIn!), 15000, signal), enabled: amountIn !== null, staleTime: 15_000, retry: false, networkMode: "always" });
  const data = quote.isError ? undefined : quote.data;
  // Loss allowed by a minimum output, exactly as the account computes it: ceil((expected - minOut) * 10000 / expected).
  const minOutAt = (lossBps: number) => (data ? data.expectedOut - (data.expectedOut * BigInt(lossBps)) / 10_000n : 0n);
  // A revert of the view with one of the adapter's own errors is named; anything else stays the RPC's first line.
  const revertName = quote.isError ? extractRaw(quote.error).name : undefined;
  const refusal = revertName && KNOWN_ERROR_NAMES.includes(revertName) ? revertName : null;
  const quoteState = text.trim() === "" ? "idle" : amountIn === null ? "bad-input" : quote.isPending ? "loading" : quote.isError ? "error" : "ok";
  const usd = (raw: bigint) => formatAmount(raw, usdc.decimals, { maxFractionDigits: 6 });

  // Swap grants on the input token that are still usable: the limits an operator's swap would have to fit.
  const grants = (held?.swapGrants ?? []).filter((grant) => grant.inputAsset.toLowerCase() === wokb.address.toLowerCase());
  const usable = grants.filter((grant) => !grant.expired && grant.remaining > 0n);
  const fits = amountIn !== null && usable.some((grant) => amountIn <= grant.maxPerCall && amountIn <= grant.remaining);
  const first = usable[0];
  const policy: { tone: "success" | "neutral" | "warning"; text: string } =
    account.isPending || !held
      ? { tone: "neutral", text: `Policy: at most ${bps(manifest.swap.policyMaxLossBps)} below the expected output` }
      : !first
        ? { tone: "neutral", text: "No operator is authorised to swap on the reference account right now" }
        : amountIn === null
          ? { tone: "neutral", text: `Policy: at most ${bps(manifest.swap.policyMaxLossBps)} below the expected output` }
          : fits
            ? { tone: "success", text: `Inside the operator's limits · at most ${bps(manifest.swap.policyMaxLossBps)} loss` }
            : { tone: "warning", text: `Above an operator limit: ${formatAmount(first.maxPerCall, wokb.decimals)} ${wokb.symbol} per swap, ${formatAmount(first.remaining, wokb.decimals)} left` };
  const token = (address: string) => (address.toLowerCase() === wokb.address.toLowerCase() ? wokb : usdc);

  return (
    <div data-testid="v2-account" data-state={account.isPending ? "loading" : account.isError ? "error" : "ok"} data-block={held ? held.block.number.toString() : ""} data-usdc={held ? held.idleUsdc.toString() : ""} data-wokb={held ? held.idleWokb.toString() : ""} data-operators={held ? held.operators.length : ""}>
      <Panel label="You pay" aside={account.isPending ? "Reading balance…" : held ? <span data-testid="v2-idle">Reference balance {formatAmount(held.idleWokb, wokb.decimals)} {wokb.symbol}</span> : "Balance unavailable"}>
        <div className="mt-2 flex items-center gap-3">
          <input inputMode="decimal" autoComplete="off" spellCheck={false} aria-label={`Amount of ${wokb.symbol} to swap`} placeholder="0" value={text} onChange={(event) => setText(event.target.value)} className="amount-field h-12 w-full min-w-0 text-[2.25rem] leading-none font-semibold tracking-[-0.04em]" data-testid="v2-quote-amount" />
          <TokenChip symbol={wokb.symbol} chainId={manifest.chainId} address={wokb.address} />
        </div>
      </Panel>
      <Direction />
      <Panel label="You receive" aside={held ? `Reference balance ${usd(held.idleUsdc)} ${usdc.symbol}` : undefined} data-testid="v2-quote" data-state={quoteState} data-expected={data ? data.expectedOut.toString() : ""} data-block={data ? data.block.number.toString() : ""}>
        <div className="mt-2 flex items-center gap-3">
          <div className="num h-12 w-full min-w-0 truncate text-[2.25rem] leading-[3rem] font-semibold tracking-[-0.04em]">
            {quoteState === "ok" && data ? <span data-testid="v2-quote-expected">{usd(data.expectedOut)}</span> : quoteState === "loading" ? <Skeleton className="mt-2 h-8 w-40" data-loading /> : <span className="text-faint">—</span>}
          </div>
          <TokenChip symbol={usdc.symbol} chainId={manifest.chainId} address={usdc.address} />
        </div>
        <p className="mt-1 text-xs text-faint">{quoteState === "idle" ? "Enter an amount for a mock testnet estimate · not an OKX quote." : "Estimate at the mock price · not an OKX quote"}</p>
        {quoteState === "bad-input" ? <p className="mt-2 text-[0.8125rem] text-warning">Enter a positive amount with at most {wokb.decimals} decimals. Nothing was read.</p> : null}
        {quoteState === "error" ? (
          <div className="mt-2 space-y-2 text-[0.8125rem]" data-testid="v2-quote-error" data-error={refusal ?? ""}>
            <p role="status" className="flex items-center gap-2 text-muted"><IconAlert size={16} />{refusal === "QuoteExpired" ? "The testnet price has expired. A fresh price is needed before a swap." : "A quote is unavailable for this amount."}</p>
            <Button size="sm" variant="secondary" disabled={quote.isFetching} onClick={() => void quote.refetch()}>{quote.isFetching ? "Checking…" : "Retry quote"}</Button>
            {refusal && <details><summary className="cursor-pointer text-muted">Quote details</summary><p className="mt-2">The testnet swap adapter returned {refusal}.</p></details>}
          </div>
        ) : null}
      </Panel>

      <div className="px-3 pt-3">
        <p className="flex items-center gap-2 text-[0.8125rem]" data-testid="trade-policy" data-tone={policy.tone}>
          <span className={cx("size-1.5 shrink-0 rounded-full", policy.tone === "success" ? "bg-success" : policy.tone === "warning" ? "bg-warning" : "bg-line-strong")} aria-hidden="true" />
          <span className={policy.tone === "neutral" ? "text-muted" : ""}>{policy.text}</span>
        </p>

        <details className="group mt-1" data-testid="trade-details">
          <summary className="flex min-h-10 items-center justify-between gap-3 text-[0.8125rem] text-muted hover:text-fg">
            <span className="num">{quoteState === "ok" && data && amountIn !== null ? `Minimum received ${usd(minOutAt(manifest.swap.policyMaxLossBps))} ${usdc.symbol}` : "Route, limits and fees"}</span>
            <IconChevronDown size={16} className="shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <dl className="border-t border-line pt-2 pb-1 text-[0.8125rem]">
            <DetailRow label="Route">
              {wokb.symbol} → {usdc.symbol} · one pinned venue (mock)
            </DetailRow>
            <DetailRow label={<>Max slippage<Help label="Slippage" href="/docs/financial-products#swap">The difference between your expected price and the price you receive when the swap executes.</Help></>}>{bps(manifest.swap.policyMaxLossBps)} · set by the execution policy</DetailRow>
            {quoteState === "ok" && data ? (
              <>
                <DetailRow label="Minimum received">
                  {usd(minOutAt(manifest.swap.policyMaxLossBps))} {usdc.symbol}
                </DetailRow>
                <DetailRow label={`Hard floor (${bps(manifest.swap.hardMaxLossBps)})`}>
                  {usd(data.floorOut)} {usdc.symbol}
                </DetailRow>
              </>
            ) : null}
            <DetailRow label="Venue fee">{bps(manifest.swap.feePpm / 100)}</DetailRow>
            <DetailRow label="Network fee">Paid by the operator that sends the swap</DetailRow>
            {quoteState === "ok" && data ? (
              <>
                <DetailRow label="Price set at">{utc(data.priceTime)}</DetailRow>
                <DetailRow label="Read at block">{num(data.block.number)}</DetailRow>
              </>
            ) : null}
            <DetailRow label="Deployment">
              <span className="inline-flex items-center gap-1">
                <IconCheck size={14} className="text-success" /> {contracts} contracts verified at block {num(verifiedAt)}
              </span>
            </DetailRow>
            {held ? (
              <div className="mt-2 border-t border-line pt-2">
                <dt className="text-muted">
                  Operators on the reference account <Mono>{shortAddress(accountAddress)}</Mono> ({held.operators.length})
                </dt>
                <dd className="mt-1">
                  {held.operators.length === 0 ? (
                    <span className="text-muted">The account lists no operator.</span>
                  ) : (
                    <ul className="space-y-1.5">
                      {held.operators.map((operator) => {
                        const own = held.swapGrants.filter((grant) => grant.operator.toLowerCase() === operator.toLowerCase());
                        return (
                          <li key={operator} data-v2-operator={operator}>
                            <Mono>{shortAddress(operator)}</Mono>
                            {own.length === 0 ? (
                              <span className="text-muted"> · no swap grant</span>
                            ) : (
                              own.map((grant) => (
                                <span key={grant.inputAsset} className="num block text-muted" data-v2-grant={grant.inputAsset} data-remaining={grant.remaining.toString()}>
                                  {V2_OP_LABEL[grant.op]} of {token(grant.inputAsset).symbol}: up to {formatAmount(grant.maxPerCall, token(grant.inputAsset).decimals)} per call, {formatAmount(grant.remaining, token(grant.inputAsset).decimals)} left in total, {grant.expired ? "expired" : "expires"} {utc(grant.expiry)}.
                                </span>
                              ))
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </dd>
              </div>
            ) : account.isError ? (
              <DetailRow label="Reference account">Could not be read. Nothing is shown in its place.</DetailRow>
            ) : null}
          </dl>
        </details>
      </div>

      {/* One action. A swap is executed by an operator inside a grant, so the way to make one is a strategy. */}
      <div className="p-1 pt-2">
        {quoteState !== "ok" ? (
          <span className={buttonClass("primary", "lg", "pointer-events-none w-full opacity-45")} aria-disabled="true" data-testid="trade-cta" data-state="disabled">
            {amountIn === null ? "Enter an amount" : "Quote required"}
          </span>
        ) : (
          <Link href="/strategies?template=restricted-swap-v2#create" className={buttonClass("primary", "lg", "w-full")} data-testid="trade-cta" data-state="ready">
            Swap with a strategy <IconArrowRight size={18} />
          </Link>
        )}
        <p className="px-3 pt-2.5 pb-1.5 text-center text-xs text-faint">An operator you authorise executes the swap inside these limits. This page signs nothing.</p>
      </div>
    </div>
  );
}
