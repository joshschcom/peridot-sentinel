"use client";
import Link from "next/link";
import { TokenPair, marketTitle, tokenAmount, usdOf, usdText, utilizationBps } from "@/components/domain/market-bits";
import { PolicyIdentity, PolicyRules, SourceTag, capText } from "@/components/domain/policy-card";
import { Button, ButtonLink, Mono, Value, cx } from "@/components/ui/core";
import { IconArrowRight, IconChevronDown, IconChevronRight, IconLock, IconSpinner } from "@/components/ui/icons";
import { TxFeedback } from "@/components/domain/tx-feedback";
import { useChainTx } from "@/hooks/use-chain-tx";
import { useMarket, useMarkets } from "@/hooks/use-data";
import { useEnvironment } from "@/hooks/use-environment";
import { MainnetAreaNotice } from "@/components/domain/mainnet-pilot";
import { STRATEGY_CONTEXT } from "@/lib/strategy-context";
import { TARGET_KIND, WRITE_CHAIN_ID } from "@/lib/chains";
import { CURATED, STRATEGY_AVAILABILITY_LABEL } from "@/lib/strategy";
import { activatePlan } from "@/services/chain/plans";
import { useWriteGate } from "@/hooks/use-wallet";
import { formatBps } from "@/lib/amount";
import { formatDay, shortAddress } from "@/lib/format";
import { services } from "@/services";
import type { Market } from "@/services/types";

/** The four tile illustrations. They are server components, so the route file renders them and passes them in. */
export type StudioArt = Partial<Record<"strategy" | "market" | "circuit" | "vault", React.ReactNode>>;

/**
 * Studio: the creator workspace (DECISIONS D23; layout per the redesign spec §14). Four creation choices as art
 * tiles, each labelled with what this build can do: strategies (the SDK's templates, functional), lending markets
 * (the create flow, functional), policy circuits (the Circuits library) and managed vaults (roadmap only; not the
 * ERC-4626 adapter of a v2 account, and not a link). The creator's own markets follow as quiet rows.
 */
export function StudioHome({ art = {} }: { art?: StudioArt }) {
  const { isMainnet } = useEnvironment();
  if (isMainnet) {
    return (
      <MainnetAreaNotice
        area="studio"
        extra={<ButtonLink href="/studio/strategies" variant="secondary">Open strategy workshop</ButtonLink>}
        eyebrow="Builders"
        title="Studio"
        description="Create isolated lending markets, publish strategy templates, and inspect reusable policy circuits."
        summary="Studio market creation, policy registration, and strategy publishing are live on X Layer Testnet (1952). Mainnet market deployment and mainnet write transactions are strictly disabled. Reusable TapeOut circuits can be inspected read-only on Mainnet via Circuits."
        whatIsDisabled={[
          "Deploying isolated lending markets on X Layer Mainnet (196).",
          "Registering mainnet policies or seeding mainnet market liquidity.",
          "Managed vault creation (roadmap only — no contract exists on testnet or mainnet).",
        ]}
      />
    );
  }
  return <TestnetStudioHome art={art} />;
}

const PAGE_LABEL = "text-[0.9375rem] font-medium text-muted";
const DOT = { success: "bg-success", warning: "bg-warning", danger: "bg-danger", neutral: "bg-line-strong" } as const;

/** A status as a small dot and a word. `hollow` is the shape of "Planned": never mistaken for a filled, live dot. */
function Status({ tone = "neutral", hollow = false, className, children }: { tone?: keyof typeof DOT; hollow?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-2", className)}>
      <span aria-hidden="true" className={cx("size-1.5 shrink-0 rounded-full", hollow ? "border border-current" : DOT[tone])} />
      <span className="min-w-0">{children}</span>
    </span>
  );
}

function Disclosure({ label, children, className }: { label: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <details className={cx("group", className)}>
      <summary className="flex min-h-12 items-center justify-between gap-3 py-2 text-sm text-muted hover:text-fg">
        <span className="min-w-0">{label}</span>
        <IconChevronDown size={16} className="shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <div className="pb-4 text-sm text-muted">{children}</div>
    </details>
  );
}

function TestnetStudioHome({ art }: { art: StudioArt }) {
  const markets = useMarkets();
  const owned = markets.data?.status === "ok" ? markets.data.value.filter((market) => market.ownedByViewer) : null;
  const strategyStatus = CURATED.length === 0 ? "planned" : STRATEGY_CONTEXT.testnetLive ? "available" : "demonstration";
  const marketsLive = services.market.source === "chain";
  return (
    <div className="space-y-14" data-testid="studio-home">
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className={PAGE_LABEL}>Studio</h1>
          <p className="headline mt-3">Build something of your own.</p>
          <p className="mt-4 text-[0.9375rem] text-muted">Others adopt it with their own keys, in their own account.</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2">
          <Link href="/strategies#import" className="text-sm font-medium underline underline-offset-4">
            Adopt a shared strategy
          </Link>
          <SourceTag source={services.market.source} />
        </div>
      </header>

      <section aria-label="Create" data-testid="studio-workspace">
        <ul className="grid grid-cols-2 gap-x-3 gap-y-9 sm:gap-x-5 lg:grid-cols-4">
          <Tile
            id="strategies"
            href="/studio/strategies"
            testid="studio-create-strategy"
            art={art.strategy}
            title="Create strategy"
            line="A budget, a trigger and a time limit."
            status={
              <Status tone={strategyStatus === "available" ? "success" : "warning"} hollow={strategyStatus === "planned"}>
                <span data-strategy-availability={strategyStatus}>{STRATEGY_AVAILABILITY_LABEL[strategyStatus]}</span>
              </Status>
            }
          />
          <Tile
            id="markets"
            href="/studio/create"
            testid="studio-create-market"
            art={art.market}
            title="Create market"
            line="A lending market under your own limits."
            status={<Status tone={marketsLive ? "success" : "warning"}>{marketsLive ? (TARGET_KIND === "testnet" ? "Available on testnet" : "Available on the local chain") : "Example data"}</Status>}
          />
          <Tile id="circuits" href="/circuits" art={art.circuit} title="Create circuit" line="Start from a policy in the library." status={<Status>Library</Status>} />
          <Tile
            id="vaults"
            planned
            art={art.vault}
            title="Create vault"
            line="Managed vaults: roadmap only."
            status={
              <Status hollow>
                <span data-strategy-availability="planned">{STRATEGY_AVAILABILITY_LABEL.planned}</span>
              </Status>
            }
          />
        </ul>
        {/* The summary line is always visible: the checks read "not the ERC-4626 adapter" from this section. */}
        <Disclosure className="mt-8 border-y border-line" label="Managed vaults are not built, and are not the ERC-4626 adapter of a Sentinel v2 account.">
          <ul className="max-w-3xl space-y-2">
            <li>
              <span className="font-medium text-fg">Vaults.</span> A pooled product run by a creator under a published policy. There is no contract, no deposit and nothing to try. The ERC-4626 adapter only lets an account you own deposit into an existing vault.
            </li>
            <li>
              <span className="font-medium text-fg">Strategies.</span> {CURATED.length} ready-made strateg{CURATED.length === 1 ? "y" : "ies"} to start from, on contracts deployed on X Layer testnet. A shared strategy holds no keys, grants or accounts: each owner reviews and signs for their own account.
            </li>
            <li>
              <span className="font-medium text-fg">Markets.</span> Isolated: one market&apos;s losses never touch another, and the protocol&apos;s own safety checks always stay on. The policy circuit is compiled and registered in the create flow.
            </li>
            <li>
              <span className="font-medium text-fg">Circuits.</span> Market, account and execution policies compile to small stateless NAND circuits. On testnet they run on a development reference processor, not TapeOut. Published ones can be evaluated read-only on X Layer mainnet.
            </li>
          </ul>
        </Disclosure>
      </section>

      <section id="markets" className="scroll-mt-28">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="section-title">Your markets</h2>
          {owned !== null && owned.length > 0 ? (
            <span className="num text-[0.8125rem] text-muted">
              {owned.length} created by this wallet
            </span>
          ) : null}
        </div>
        {markets.isPending ? (
          <p className="mt-3 flex items-center gap-2 border-y border-line py-4 text-sm text-muted" data-loading>
            <IconSpinner size={15} /> Reading markets…
          </p>
        ) : owned === null ? (
          <p className="mt-3 border-y border-line py-4 text-sm text-muted [overflow-wrap:anywhere]">
            <span className="font-medium text-fg">Market data unavailable.</span> {markets.data?.status === "unavailable" ? markets.data.reason : "Markets could not be loaded."}
          </p>
        ) : owned.length === 0 ? (
          <p className="mt-3 border-y border-line py-4 text-sm text-muted">
            Markets you create with your wallet appear here.{" "}
            <Link href="/studio/create" className="font-medium text-fg underline underline-offset-4">
              Create a market
            </Link>
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {owned.map((market) => (
              <li key={market.id}>
                <Link href={`/studio/${market.id}`} className="group flex items-center gap-3.5 py-4">
                  <TokenPair market={market} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium underline-offset-4 group-hover:underline">
                      {marketTitle(market)} <span className="font-normal text-muted">#{market.index}</span>
                    </span>
                    <span className="block text-xs text-faint">
                      {market.active ? `Policy cap ${capText(market.policy)} · created: ${formatDay(market.createdAt)}` : "Draft: needs liquidity and activation"}
                      {market.collateral.token.mock || market.debt.token.mock ? " · Test tokens" : ""}
                    </span>
                  </span>
                  <Status tone={market.active ? "success" : "neutral"} className="shrink-0 text-sm">
                    {market.active ? "Active" : "Inactive"}
                  </Status>
                  <IconChevronRight size={18} className="shrink-0 text-faint" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Disclosure label="How a market goes live" className="border-b border-line">
          <ol className="space-y-2">
            {[
              ["Create", "One transaction. The market starts inactive, with immutable limits."],
              ["Seed liquidity", "Supply the borrowable asset and make sure the price feed is fresh."],
              ["Activate", "You confirm. Borrowing opens under your policy circuit."],
            ].map(([title, body], index) => (
              <li key={title} className="flex gap-3">
                <span className="num w-4 shrink-0 text-faint">{index + 1}</span>
                <span>
                  <span className="font-medium text-fg">{title}.</span> {body}
                </span>
              </li>
            ))}
          </ol>
        </Disclosure>
      </section>
    </div>
  );
}

/**
 * One creation choice: the illustration, a name, one line and a status. An available choice is one link over the
 * whole tile. `planned` is a future product: no link, no arrow, a dashed empty frame and a hollow status dot, so it
 * cannot be taken for something that can be opened.
 */
function Tile({ id, href, testid, art, title, line, status, planned = false }: { id: string; href?: string; testid?: string; art: React.ReactNode; title: string; line: string; status: React.ReactNode; planned?: boolean }) {
  const body = (
    <>
      <div className={cx("overflow-hidden rounded-[1.5rem] border sm:rounded-tile", planned ? "border-dashed border-line-strong" : "border-transparent bg-subtle transition-colors group-hover:bg-raised")}>
        <div className={planned ? "opacity-45" : undefined}>{art}</div>
      </div>
      <div className="mt-4 px-1">
        <h2 className={cx("flex items-center justify-between gap-2 text-base font-semibold tracking-tight sm:text-lg", planned && "text-muted")}>
          {title}
          {planned ? null : <IconArrowRight size={18} className="shrink-0 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-fg" />}
        </h2>
        <p className="mt-1 text-sm text-muted">{line}</p>
        <p className={cx("mt-3 text-[0.8125rem]", planned ? "text-muted" : "")}>{status}</p>
      </div>
    </>
  );
  return (
    <li className="min-w-0" data-workspace={id} data-planned={planned ? "true" : undefined}>
      {href && !planned ? (
        <Link href={href} data-testid={testid} className="group block rounded-[1.5rem]">
          {body}
        </Link>
      ) : (
        <div aria-disabled="true">{body}</div>
      )}
    </li>
  );
}

export function StudioMarket({ id }: { id: string }) {
  const { isMainnet } = useEnvironment();
  if (isMainnet) {
    return (
      <MainnetAreaNotice
        area="studio"
        eyebrow="Builders · Studio"
        title="Market configuration"
        description="Isolated lending market activation and ownership controls."
        summary="This market lives on X Layer Testnet (1952). Mainnet Studio market writes are strictly disabled."
        whatIsDisabled={[
          "Activating markets or replacing policies on X Layer Mainnet (196).",
        ]}
      />
    );
  }
  return <TestnetStudioMarket id={id} />;
}

function TestnetStudioMarket({ id }: { id: string }) {
  const market = useMarket(id);
  const gate = useWriteGate("market");
  const tx = useChainTx();
  if (market.isPending) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted" data-loading>
        <IconSpinner size={15} /> Reading the market…
      </p>
    );
  }
  const m = market.data?.status === "ok" ? market.data.value : null;
  if (!m) {
    return (
      <div className="mx-auto max-w-narrow">
        <h1 className="title">Market not found</h1>
        <p className="mt-2 text-[0.9375rem] text-muted [overflow-wrap:anywhere]">{market.data?.status === "unavailable" ? market.data.reason : "No market with this identifier exists in the current data source."}</p>
        <Link href="/studio" className="mt-5 inline-block font-medium underline underline-offset-4">
          Back to Studio
        </Link>
      </div>
    );
  }
  const liquidity = m.debt.totalSupplied.status === "ok" && m.debt.totalSupplied.value > 0n;
  const feed = m.collateral.price.status === "ok" && m.debt.price.status === "ok" && m.collateral.price.value.fresh && m.debt.price.value.fresh;
  const policyReady = m.policy.compiled.status === "ok";
  const canAct = gate.allowed && m.ownedByViewer;
  const util = utilizationBps(m);
  const supplied = usdText(usdOf(m.debt.totalSupplied, m.debt.token, m.debt.price), true);
  const collateralUsd = usdText(usdOf(m.collateral.totalSupplied, m.collateral.token, m.collateral.price), true);
  const gateNote = !gate.allowed ? gate.message : !m.ownedByViewer ? "Only the market owner can activate." : !liquidity ? "Seed liquidity before activating." : "";

  return (
    <div className="space-y-14">
      <header>
        <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[0.9375rem] font-medium text-muted">
          <Link href="/studio" className="rounded hover:text-fg">
            Studio
          </Link>
          <IconChevronRight size={14} />
          <span className="text-fg">Market #{m.index}</span>
        </nav>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-5">
          <div className="flex min-w-0 items-center gap-4">
            <TokenPair market={m} size={44} />
            <div className="min-w-0">
              <h1 className="title">{marketTitle(m)}</h1>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem] text-muted">
                <Status tone={m.active ? "success" : "neutral"} className="text-fg">
                  {m.active ? "Active" : "Inactive"}
                </Status>
                {m.collateral.token.mock || m.debt.token.mock ? <span>Test tokens</span> : null}
                {m.ownedByViewer ? <span>You are the owner</span> : null}
                <SourceTag source={services.market.source} />
              </p>
            </div>
          </div>
          <ButtonLink href={`/markets/${m.id}`} variant="secondary">
            Open public market page
          </ButtonLink>
        </div>
      </header>

      {!m.active ? (
        <section>
          <h2 className="section-title">Activation checklist</h2>
          <p className="mt-1 text-sm text-muted">Borrowing stays closed until all three are true and you activate.</p>
          <ul className="mt-3 divide-y divide-line border-y border-line">
            <Check done={liquidity} title="Lending liquidity seeded" body={liquidity ? "The market holds borrowable funds." : `Supply ${m.debt.token.symbol} to the lending side first.`} />
            <Check done={feed} title="Price feed valid" body={feed ? "Both assets have a fresh, positive price." : "A price is missing or stale."} />
            <Check done={policyReady} title="Policy circuit set" body={`Market max LTV ${capText(m.policy)}.`} />
          </ul>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button disabled={!canAct || !liquidity || !feed || tx.state.phase === "running"} onClick={() => m.controller.status === "ok" && tx.run(activatePlan(m.controller.value), "Market activated. Borrowing is open under its policy.")} data-testid="activate-market">
              {!canAct ? <IconLock size={16} /> : null} Activate market
            </Button>
            <ButtonLink href={`/markets/${m.id}`} variant="secondary">
              Seed liquidity
            </ButtonLink>
          </div>
          {gateNote ? <p className="mt-3 text-[0.8125rem] text-muted [overflow-wrap:anywhere]">{gateNote}</p> : null}
        </section>
      ) : null}

      {/* Outside the checklist: that section disappears the moment the market becomes active. */}
      {tx.state.phase !== "idle" ? (
        <div className="max-w-narrow">
          <TxFeedback state={tx.state} chainId={WRITE_CHAIN_ID} />
        </div>
      ) : null}

      <section>
        <h2 className="section-title">Market</h2>
        <dl className="mt-3 divide-y divide-line border-y border-line">
          <Row label="Lending supplied" sub={supplied}>
            <Value of={m.debt.totalSupplied}>{(v) => tokenAmount(v, m.debt.token, 0)}</Value>
          </Row>
          <Row label="Borrowed" sub={util.status === "ok" ? `${formatBps(util.value, 1)} utilised` : null}>
            <Value of={m.debt.totalBorrowed}>{(v) => tokenAmount(v, m.debt.token, 0)}</Value>
          </Row>
          <Row label="Collateral supplied" sub={collateralUsd}>
            <Value of={m.collateral.totalSupplied}>{(v) => tokenAmount(v, m.collateral.token, 2)}</Value>
          </Row>
          <Row label="Borrow rate" sub="APR (simple, variable)">
            <Value of={m.debt.borrowAprBps}>{(v) => formatBps(v)}</Value>
          </Row>
        </dl>
      </section>

      <div className="grid gap-14 lg:grid-cols-2 lg:gap-16">
        <section>
          <h2 className="section-title">Market policy</h2>
          <p className="mt-1 text-sm text-muted">Checked by the market on every operation that adds risk.</p>
          <div className="mt-5 space-y-5">
            <PolicyRules record={m.policy} />
            <PolicyIdentity record={m.policy} />
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" disabled={!canAct}>
                {!canAct ? <IconLock size={15} /> : null} Replace policy
              </Button>
              <p className="min-w-0 flex-1 basis-48 text-[0.8125rem] text-muted">Only a registered policy can be attached. Immediate on testnet, timelocked in production.</p>
            </div>
          </div>
        </section>

        <section>
          <h2 className="section-title">Configuration</h2>
          <p className="mt-1 text-sm text-muted">Immutable for this market.</p>
          <dl className="mt-3 divide-y divide-line border-y border-line">
            <Row label="Borrowing limit">{formatBps(m.limits.borrowLtvBps)}</Row>
            <Row label="Liquidation threshold">{formatBps(m.limits.liquidationLtvBps)}</Row>
            <Row label="Collateral supply cap">{tokenAmount(m.limits.collateralSupplyCap, m.collateral.token, 0)}</Row>
            <Row label="Lending supply cap">{tokenAmount(m.limits.debtSupplyCap, m.debt.token, 0)}</Row>
            <Row label="Borrow cap">{tokenAmount(m.limits.borrowCap, m.debt.token, 0)}</Row>
            <Row label="Cash reserve">{tokenAmount(m.limits.minCash, m.debt.token, 0)}</Row>
          </dl>
          <p className="mt-4 text-[0.8125rem] text-muted">Owners cannot move user funds, change limits or the price feed, or touch other markets.</p>
          <Disclosure label="Ownership and contracts" className="mt-2 border-y border-line">
            <dl className="divide-y divide-line">
              <Row label="Owner">
                <Value of={m.owner}>{(v) => <Mono>{shortAddress(v)}</Mono>}</Value>
              </Row>
              <Row label="Controller">
                <Value of={m.controller}>{(v) => <Mono>{shortAddress(v)}</Mono>}</Value>
              </Row>
              <Row label="Collateral pToken">
                <Value of={m.collateral.pToken}>{(v) => <Mono>{shortAddress(v)}</Mono>}</Value>
              </Row>
              <Row label="Debt pToken">
                <Value of={m.debt.pToken}>{(v) => <Mono>{shortAddress(v)}</Mono>}</Value>
              </Row>
              <Row label="Created">{formatDay(m.createdAt)}</Row>
            </dl>
            <p className="mt-3 text-[0.8125rem]">Testnet profile: policy changes take effect immediately. The production profile timelocks them.</p>
          </Disclosure>
        </section>
      </div>
    </div>
  );
}

/** A quiet two-column row: the label on the left, the figure and an optional faint sub-line on the right. */
function Row({ label, sub, children }: { label: string; sub?: string | null; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3.5 text-sm">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="num min-w-0 text-right font-medium text-fg break-words">
        {children}
        {sub ? <span className="block text-xs font-normal text-faint">{sub}</span> : null}
      </dd>
    </div>
  );
}

function Check({ done, title, body }: { done: boolean; title: string; body: string }) {
  return (
    <li className="flex items-baseline justify-between gap-4 py-3.5">
      <div className="min-w-0">
        <div className="text-sm font-medium">{title}</div>
        <p className="text-xs text-faint">{body}</p>
      </div>
      <Status tone={done ? "success" : "neutral"} className="shrink-0 text-sm">
        {done ? "Done" : "Pending"}
      </Status>
    </li>
  );
}

export type { Market };
