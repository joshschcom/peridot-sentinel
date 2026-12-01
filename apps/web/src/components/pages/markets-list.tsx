"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { MainnetAreaNotice } from "@/components/domain/mainnet-pilot";
import { MarketLine, SourceLine, TokenPair, marketTitle, tokenAmount } from "@/components/domain/market-bits";
import { capText } from "@/components/domain/policy-card";
import { Value, cx } from "@/components/ui/core";
import { IconChevronRight, IconSpinner } from "@/components/ui/icons";
import { useMarkets } from "@/hooks/use-data";
import { useEnvironment } from "@/hooks/use-environment";
import { formatBps } from "@/lib/amount";
import { services } from "@/services";

type Filter = "all" | "active" | "inactive";

/**
 * One list, two views. "Earn" leads with what a lender gets (supply rate, liquidity), "Borrow" with what a borrower
 * faces (borrow rate, policy cap, liquidity). The choice travels to the market page, which opens on the matching action.
 */
const VIEW = {
  earn: { title: "Earn", description: "Lend test tokens at a variable rate." },
  borrow: { title: "Borrow", description: "Borrow test tokens against collateral." },
} as const;

export function MarketsList({ art }: { art?: React.ReactNode }) {
  const view = useSearchParams().get("view") === "borrow" ? "borrow" : "earn";
  const { isMainnet } = useEnvironment();
  if (isMainnet) {
    return (
      <MainnetAreaNotice
        area={view}
        eyebrow="Finance"
        title={VIEW[view].title}
        description={view === "earn" ? "Explore Spark vault shares and Aave reserve liquidity on X Layer." : "Inspect Aave reserve liquidity on X Layer."}
        summary="Sentinel offers public lending and borrowing on testnet with test tokens and a mock price feed. Mainnet venue data is available to read."
        whatIsDisabled={[
          "Supplying real assets or earning interest on X Layer Mainnet (196).",
          "Borrowing against collateral or opening mainnet Sentinel lending accounts.",
          "Third-party deposits (not invited; experimental unaudited software).",
        ]}
      />
    );
  }
  return <TestnetMarketsList view={view} art={art} />;
}

function TestnetMarketsList({ view, art }: { view: "earn" | "borrow"; art?: React.ReactNode }) {
  const markets = useMarkets();
  const [filter, setFilter] = useState<Filter>("all");
  const list = markets.data?.status === "ok" ? markets.data.value : [];
  const shown = list.filter((market) => filter === "all" || (filter === "active") === market.active);

  return (
    <div className="space-y-8" data-view={view}>
      <header className="relative">
        <h1 className="title">{VIEW[view].title}</h1>
        <p className="mt-2 text-[0.9375rem] text-muted">{VIEW[view].description}</p>
        {/* Decoration for the Earn head only; it hangs off the baseline so the heading sits where every page's does. */}
        {art && view === "earn" ? <div className="absolute right-0 bottom-0 hidden w-24 md:block">{art}</div> : null}
      </header>

      <div>
        <div className="flex items-center justify-between gap-4">
          <div role="group" aria-label="Filter markets" className="flex rounded-full bg-subtle p-0.5 text-[0.8125rem] font-medium">
            {(["all", "active", "inactive"] as const).map((option) => (
              <button key={option} type="button" aria-pressed={filter === option} onClick={() => setFilter(option)} className={cx("h-8 rounded-full px-3.5 capitalize", filter === option ? "bg-bg text-fg ring-1 ring-line" : "text-muted hover:text-fg")}>
                {option}
              </button>
            ))}
          </div>
          <span className="text-[0.8125rem] text-muted">
            <SourceLine source={services.market.source} />
          </span>
        </div>

        {markets.isPending ? (
          <p className="mt-4 flex items-center gap-2 border-y border-line py-4 text-sm text-muted" data-loading>
            <IconSpinner size={15} /> Reading markets…
          </p>
        ) : markets.data?.status !== "ok" ? (
          <div className="mt-4 border-y border-line py-5 text-sm">
            <p className="font-medium">Market data unavailable</p>
            <p className="mt-1 text-muted [overflow-wrap:anywhere]">{markets.data?.status === "unavailable" ? markets.data.reason : "Markets could not be loaded."}</p>
          </div>
        ) : shown.length === 0 ? (
          <p className="mt-4 border-y border-line py-4 text-sm text-muted">No markets match this filter.</p>
        ) : (
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {shown.map((market) => (
              <li key={market.id}>
                <Link href={`/markets/${market.id}?view=${view}`} className="group flex flex-col gap-3.5 py-4 sm:flex-row sm:items-center sm:gap-6">
                  <div className="flex min-w-0 flex-1 items-center gap-3.5">
                    <TokenPair market={market} />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium underline-offset-4 group-hover:underline">{marketTitle(market)}</div>
                      <MarketLine market={market} className="mt-0.5" />
                    </div>
                    <IconChevronRight size={18} className="shrink-0 text-faint sm:hidden" />
                  </div>
                  <dl className="num grid grid-cols-3 gap-x-4 text-sm sm:w-[26rem] sm:shrink-0 sm:text-right">
                    {view === "earn" ? (
                      <>
                        <Cell label="Supply rate" lead>
                          <Value of={market.debt.supplyAprBps} short>{(v) => `${formatBps(v)} APR`}</Value>
                        </Cell>
                        <Cell label="Liquidity">
                          <Value of={market.debt.cash} short>{(v) => tokenAmount(v, market.debt.token, 0)}</Value>
                        </Cell>
                        <Cell label="Supplied">
                          <Value of={market.debt.totalSupplied} short>{(v) => tokenAmount(v, market.debt.token, 0)}</Value>
                        </Cell>
                      </>
                    ) : (
                      <>
                        <Cell label="Borrow rate" lead>
                          <Value of={market.debt.borrowAprBps} short>{(v) => `${formatBps(v)} APR`}</Value>
                        </Cell>
                        <Cell label="Policy cap">{capText(market.policy)}</Cell>
                        <Cell label="Liquidity">
                          <Value of={market.debt.cash} short>{(v) => tokenAmount(v, market.debt.token, 0)}</Value>
                        </Cell>
                      </>
                    )}
                  </dl>
                  <IconChevronRight size={18} className="hidden shrink-0 text-faint sm:block" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-faint">Rates are variable and come from each market&apos;s interest model. Not a forecast or a promise of return.</p>
      </div>
    </div>
  );
}

/** The figure first, its name under it: reads as a row, and the checks still find the figure by its label. */
function Cell({ label, lead = false, children }: { label: string; lead?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col-reverse">
      <dt className="text-xs text-faint">{label}</dt>
      <dd className={cx("truncate", lead ? "font-semibold" : "font-medium")}>{children}</dd>
    </div>
  );
}
