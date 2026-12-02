"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ActionPanel, type ActionTab } from "@/components/domain/action-panel";
import { MainnetAreaNotice } from "@/components/domain/mainnet-pilot";
import { LtvMeter } from "@/components/domain/ltv-meter";
import { Amount, MarketLine, TokenPair, marketTitle, tokenAmount, usdOf, usdText, utilizationBps } from "@/components/domain/market-bits";
import { PolicyIdentity, PolicyRules, capText } from "@/components/domain/policy-card";
import { Button, EmptyState, Notice, Value, cx } from "@/components/ui/core";
import { IconAlert, IconChevronDown, IconChevronRight, IconSpinner } from "@/components/ui/icons";
import { Sheet } from "@/components/ui/sheet";
import { useAccount, useDirectPosition, useMarket } from "@/hooks/use-data";
import { useEnvironment } from "@/hooks/use-environment";
import { formatBps, ltvBps, usdValueE18 } from "@/lib/amount";
import { formatTime } from "@/lib/format";
import { type Maybe, ok, unavailable } from "@/lib/maybe";
import { services } from "@/services";
import type { ActingPath, Market, Position, SentinelAccount } from "@/services/types";

export function positionLtv(market: Market, position: Position): Maybe<number> {
  if (position.debt === 0n) return ok(0);
  const c = market.collateral.price;
  const d = market.debt.price;
  if (c.status !== "ok" || d.status !== "ok") return unavailable("Price unavailable");
  const pledged = position.collateralEntered ? position.collateralSupplied : 0n;
  const value = ltvBps(usdValueE18(position.debt, market.debt.token.decimals, d.value.usdE18), usdValueE18(pledged, market.collateral.token.decimals, c.value.usdE18));
  return value === null ? unavailable("No eligible collateral") : ok(Number(value));
}

export function MarketDetail({ id }: { id: string }) {
  const { isMainnet } = useEnvironment();
  if (isMainnet) {
    return (
      <MainnetAreaNotice
        area="earn"
        eyebrow="Finance · Market"
        title="Market details"
        description="Isolated lending market positions and policy enforcement."
        summary="This market exists on X Layer Testnet (1952) using test tokens and mock prices. Testnet market figures are hidden in Mainnet (196) view, and mainnet lending writes are disabled."
        whatIsDisabled={[
          "Supplying collateral, lending, borrowing, or withdrawing on X Layer Mainnet (196).",
        ]}
      />
    );
  }
  return <TestnetMarketDetail id={id} />;
}

function TestnetMarketDetail({ id }: { id: string }) {
  const market = useMarket(id);
  const account = useAccount(id);
  const direct = useDirectPosition(id);
  const [sheet, setSheet] = useState<ActionTab | null>(null);
  const [view, setView] = useState<ActingPath | null>(null);
  // Arriving from Borrow opens the panel on Borrow; from Earn (or directly) on Supply.
  const marketsView = useSearchParams().get("view") === "borrow" ? "borrow" : "earn";

  if (market.isPending) {
    return (
      <p className="mx-auto flex max-w-widget items-center gap-2 text-sm text-muted" data-loading>
        <IconSpinner size={15} /> Reading the market…
      </p>
    );
  }
  if (market.isError || market.data.status !== "ok") {
    return <EmptyState title="Market data unavailable">{market.data?.status === "unavailable" ? market.data.reason : "The market could not be loaded."}</EmptyState>;
  }
  const m = market.data.value;
  if (!m) {
    return (
      <EmptyState title="Market not found" action={<Link href="/markets" className="font-medium underline underline-offset-4">Back to markets</Link>}>
        No market with this identifier exists in the current data source.
      </EmptyState>
    );
  }

  const source = services.market.source;
  const sentinel: SentinelAccount | null = account.data?.status === "ok" ? account.data.value : null;
  const directPosition: Position | null = direct.data?.status === "ok" ? direct.data.value : null;
  const path: ActingPath = view ?? (sentinel ? "sentinel" : "direct");
  const position = path === "sentinel" ? (sentinel?.position ?? null) : directPosition;
  const ltv = position ? positionLtv(m, position) : unavailable<number>("No position");
  const util = utilizationBps(m);
  // The limits that govern loan-to-value for this holder, lowest first on the meter.
  const markers = [
    ...(path === "sentinel" && sentinel?.policy.identified ? [{ bps: sentinel.policy.spec.params.maxLtvBps, label: "Your cap" }] : []),
    ...(m.policy.identified ? [{ bps: m.policy.spec.params.maxLtvBps, label: "Market policy cap" }] : []),
    { bps: m.limits.borrowLtvBps, label: "Borrowing limit", tone: "warning" as const },
    { bps: m.limits.liquidationLtvBps, label: "Liquidation", tone: "danger" as const },
  ];
  // The widget's meter carries the same limits under shorter names, so its legend stays on one line.
  const SHORT: Record<string, string> = { "Market policy cap": "Market cap", "Borrowing limit": "Limit" };
  const panel = (tab: ActionTab) => <ActionPanel key={tab} market={m} account={sentinel} direct={directPosition} initialTab={tab} path={path} onPathChange={setView} ltv={ltv} markers={markers.map((marker) => ({ ...marker, label: SHORT[marker.label] ?? marker.label }))} />;

  return (
    <>
      <div className="mx-auto max-w-widget space-y-12">
      <div className="space-y-4">
        <header>
          <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[0.8125rem] text-muted">
            <Link href={`/markets?view=${marketsView}`} className="rounded underline-offset-4 hover:text-fg hover:underline">
              {marketsView === "borrow" ? "Borrow" : "Earn"}
            </Link>
            <IconChevronRight size={13} />
            <span>Market #{m.index}</span>
          </nav>
          <h1 className="title mt-2 flex items-center gap-3"><TokenPair market={m} size={36}/>{marketTitle(m)}</h1>
          <MarketLine market={m} source={source} number={false} className="mt-2" />
        </header>

        {!m.active ? (
          <Notice tone="warning" icon={<IconAlert size={18} />} title="This market is not active yet">
            It has been created but not activated. Activation needs seeded {m.debt.token.symbol} liquidity, a valid price feed and the owner's confirmation. Borrowing is closed until then.
          </Notice>
        ) : null}

        {/* The transaction widget. On phones it opens as a sheet from the bar at the bottom. */}
        <aside className="hidden lg:block">
          <div className="rounded-widget border border-line bg-surface p-2">{panel(marketsView === "borrow" ? "borrow" : "supply")}</div>
        </aside>

        <dl className="grid grid-cols-2 gap-x-8 gap-y-6 pt-4 lg:pt-6">
          <Fact label="Supply rate" value={<Value of={m.debt.supplyAprBps}>{(v) => formatBps(v)}</Value>} sub="APR (simple, variable)" />
          <Fact label="Borrow rate" value={<Value of={m.debt.borrowAprBps}>{(v) => formatBps(v)}</Value>} sub="APR (simple, variable)" />
          <Fact label="Supplied" value={<Value of={m.debt.totalSupplied}>{(v) => <Amount value={v} token={m.debt.token} maxFractionDigits={0} />}</Value>} sub={usdText(usdOf(m.debt.totalSupplied, m.debt.token, m.debt.price), true)} />
          <Fact label="Borrowed" value={<Value of={m.debt.totalBorrowed}>{(v) => <Amount value={v} token={m.debt.token} maxFractionDigits={0} />}</Value>} sub={util.status === "ok" ? `${formatBps(util.value, 1)} utilised` : null} />
        </dl>
      </div>

      <section>
        <div className="flex min-h-9 items-center justify-between gap-4">
          <h2 className="section-title">Your position</h2>
          {/* From `lg` up the widget's own choice sits right above; on phones this is the only one in view. */}
          <div className="flex rounded-full bg-subtle p-0.5 text-[0.8125rem] font-medium lg:hidden">
            {(["sentinel", "direct"] as const).map((option) => (
              <button key={option} type="button" aria-pressed={path === option} onClick={() => setView(option)} className={cx("h-8 rounded-full px-3", path === option ? "bg-bg ring-1 ring-line" : "text-muted")}>
                {option === "sentinel" ? "Sentinel" : "Wallet"}
              </button>
            ))}
          </div>
          <span className="hidden text-[0.8125rem] text-muted lg:block">{path === "sentinel" ? "Sentinel account" : "Wallet"}</span>
        </div>
        {position ? (
          <>
            <dl className="num mt-3 divide-y divide-line border-y border-line text-sm">
              <Line label="Collateral" sub={usdText(usdOf(ok(position.collateralSupplied), m.collateral.token, m.collateral.price))}>
                {tokenAmount(position.collateralSupplied, m.collateral.token)}
              </Line>
              <Line label="Debt" sub={usdText(usdOf(ok(position.debt), m.debt.token, m.debt.price))}>
                {tokenAmount(position.debt, m.debt.token)}
              </Line>
              <Line label="Loan-to-value" sub="Estimate, can change at execution">
                <Value of={ltv}>{(v) => formatBps(v)}</Value>
              </Line>
              <Line label={path === "sentinel" ? "Idle in account" : "In wallet"} sub={tokenAmount(position.idleCollateral, m.collateral.token)}>
                {tokenAmount(position.idleDebtAsset, m.debt.token)}
              </Line>
            </dl>
            <LtvMeter className="mt-5 lg:hidden" value={ltv} markers={markers} />
            <p className="mt-4 text-[0.8125rem] text-muted">
              Above <span className="num text-fg">{formatBps(m.limits.liquidationLtvBps)}</span> loan-to-value anyone can liquidate the position.
            </p>
          </>
        ) : (
          <p className="mt-3 border-y border-line py-4 text-sm text-muted">{path === "sentinel" ? "You have no Sentinel account for this market." : "No position data for this wallet."}</p>
        )}
      </section>

      <section id="policy" className="scroll-mt-28">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="section-title">Market policy</h2>
          <span className="num text-[0.8125rem] text-muted">{capText(m.policy)} cap</span>
        </div>
        <p className="mt-1 text-[0.8125rem] text-muted">Set by the market owner. Applies to every account and wallet, direct contract calls included.</p>
        <div className="mt-4">
          <PolicyRules record={m.policy} />
        </div>
        <Link href="/circuits" className="mt-4 inline-block text-[0.8125rem] font-medium underline underline-offset-4">
          How policy circuits are evaluated
        </Link>
      </section>

      <div className="divide-y divide-line border-y border-line">
        <Disclosure label="Limits and reserve" note={`${formatBps(m.limits.borrowLtvBps)} borrowing limit`}>
          <dl className="num text-sm">
            <Detail label="Borrowing limit (LTV)">{formatBps(m.limits.borrowLtvBps)}</Detail>
            <Detail label="Liquidation threshold">{formatBps(m.limits.liquidationLtvBps)}</Detail>
            <Detail label="Collateral supply cap">{tokenAmount(m.limits.collateralSupplyCap, m.collateral.token, 0)}</Detail>
            <Detail label="Lending supply cap">{tokenAmount(m.limits.debtSupplyCap, m.debt.token, 0)}</Detail>
            <Detail label="Borrow cap">{tokenAmount(m.limits.borrowCap, m.debt.token, 0)}</Detail>
            <Detail label="Cash reserve">{tokenAmount(m.limits.minCash, m.debt.token, 0)}</Detail>
            <Detail label="Available to borrow now">
              <Value of={m.debt.cash}>{(cash) => tokenAmount(cash > m.limits.minCash ? cash - m.limits.minCash : 0n, m.debt.token, 0)}</Value>
            </Detail>
          </dl>
          <p className="mt-2 text-xs text-faint">Protocol limits. Immutable for this market.</p>
        </Disclosure>
        <Disclosure label="Price feed" note={<span className="text-warning">Mock feed</span>}>
          <dl className="num text-sm">
            {[m.collateral, m.debt].map((leg) => (
              <Detail key={leg.token.symbol} label={leg.token.symbol}>
                <Value of={leg.price}>
                  {(price) => (
                    <span className="inline-flex flex-wrap items-center justify-end gap-x-2.5">
                      {usdText(ok(price.usdE18))}
                      <span className="inline-flex items-center gap-1.5 text-[0.8125rem] text-muted">
                        <span className={cx("size-1.5 rounded-full", price.fresh ? "bg-success" : "bg-danger")} aria-hidden="true" />
                        {price.fresh ? "Fresh" : "Stale"}
                      </span>
                    </span>
                  )}
                </Value>
              </Detail>
            ))}
            <Detail label="Source">
              <Value of={m.collateral.price}>{(price) => price.feed}</Value>
            </Detail>
            <Detail label="Last update">
              <Value of={m.collateral.price}>{(price) => formatTime(price.updatedAt)}</Value>
            </Detail>
          </dl>
          <p className="mt-2 text-xs text-faint">Prices are set by the test deployer and are not market prices. Stale or missing prices block new risk, never repayment.</p>
        </Disclosure>
        <Disclosure label="Circuit identity" note="Hashes and processor">
          <PolicyIdentity record={m.policy} open />
        </Disclosure>
      </div>
      </div>

      {/* Mobile action bar + sheet */}
      <div className="fixed inset-x-0 bottom-16 z-20 border-t border-line bg-bg px-4 py-3 lg:hidden" style={{ marginBottom: "env(safe-area-inset-bottom, 0px)" }}>
        <div className="mx-auto flex max-w-widget gap-2">
          <Button className="flex-1 px-0" variant={marketsView === "borrow" ? "secondary" : "primary"} onClick={() => setSheet("supply")}>
            Supply
          </Button>
          <Button className="flex-1 px-0" variant={marketsView === "borrow" ? "primary" : "secondary"} onClick={() => setSheet("borrow")}>
            Borrow
          </Button>
          <Button className="flex-1 px-0" variant="secondary" onClick={() => setSheet("repay")}>
            Repay
          </Button>
        </div>
      </div>
      <div className="h-16 lg:hidden" aria-hidden="true" />
      <Sheet open={sheet !== null} onClose={() => setSheet(null)} title={marketTitle(m)} wide>
        {sheet ? panel(sheet) : null}
      </Sheet>
    </>
  );
}

function Fact({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.8125rem] text-muted">{label}</dt>
      <dd className="num mt-1 text-xl font-semibold tracking-tight">{value}</dd>
      {sub ? <dd className="num mt-0.5 text-xs text-faint">{sub}</dd> : null}
    </div>
  );
}

/** A quiet two-column row: the name on the left, the figure and a faint second line on the right. */
function Line({ label, sub, children }: { label: string; sub?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3.5">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-right">
        <span className="block font-medium">{children}</span>
        {sub ? <span className="block text-xs text-faint">{sub}</span> : null}
      </dd>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-right break-words">{children}</dd>
    </div>
  );
}

function Disclosure({ label, note, children }: { label: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <details className="group">
      <summary className="flex min-h-12 items-center justify-between gap-3 text-sm">
        <span className="font-medium">{label}</span>
        <span className="flex min-w-0 items-center gap-2 text-[0.8125rem] text-muted">
          {note ? <span className="truncate">{note}</span> : null}
          <IconChevronDown size={16} className="shrink-0 transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  );
}
