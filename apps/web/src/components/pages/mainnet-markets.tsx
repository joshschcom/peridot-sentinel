"use client";
import { useState, type ReactNode } from "react";
import { AssetIcon, ProtocolIcon } from "@/components/marks";
import { VenuePreview } from "@/components/domain/venue-preview";
import { SwitchToTestnetButton } from "@/components/shell/environment-switcher";
import { cx } from "@/components/ui/core";
import { IconArrowRight, IconArrowUpRight, IconChevronDown } from "@/components/ui/icons";
import { Help } from "@/components/ui/tooltip";
import { formatAmount, parseAmount } from "@/lib/amount";
import { explorerAddressUrl } from "@/lib/chains";
import { collateralLimit, liquidationThreshold, maxLtv, observation, projectedLtv, ratePercent, trailingShareChange } from "@/services/chain/market-metrics";

const { aave, spark, from, to } = observation;
const sourceDay = (utc: string) => new Date(utc).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const sourceTime = (utc: string) => utc.slice(0, 19).replace("T", " ") + " UTC";
const blockLabel = (block: number) => block.toLocaleString("en-US");
const units = (amount: bigint, decimals: number, precision = 2) => formatAmount(amount, decimals, { maxFractionDigits: precision });
const sparkChange = trailingShareChange(spark.fromAssetsRaw, spark.toAssetsRaw);
const note = "text-xs leading-relaxed text-muted";

function SourceLink({ address, children }: { address: string; children: ReactNode }) {
  const href = explorerAddressUrl(196, address);
  return href ? <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline underline-offset-4">{children}<IconArrowUpRight size={12} /></a> : <>{children}</>;
}

function Details({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group border-t border-line">
      <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 text-sm font-medium">{label}<IconChevronDown size={16} className="shrink-0 transition-transform group-open:rotate-180" /></summary>
      <div className="space-y-3 pb-3 text-sm text-muted">{children}</div>
    </details>
  );
}

function TestnetAction({ view }: { view: "earn" | "borrow" }) {
  return (
    <SwitchToTestnetButton
      variant={view === "earn" ? "secondary" : "primary"}
      lockedLabel={view === "earn" ? "Explore testnet markets (1952)" : "Borrow on testnet (1952)"}
      testId="mainnet-area-switch-testnet"
    >
      {view === "earn" ? "Explore testnet markets" : "Borrow on testnet"} <IconArrowRight size={15} />
    </SwitchToTestnetButton>
  );
}

function CatalogueProduct({ venue, art }: { venue: "aave" | "spark"; art: ReactNode }) {
  const isSpark = venue === "spark";
  return (
    <article className="min-w-0 overflow-hidden rounded-widget border border-line bg-surface">
      <div className="relative flex min-h-36 items-end overflow-hidden bg-subtle px-5 pt-6 pb-5 sm:min-h-44 sm:px-7">
        <div className="relative z-10 max-w-[56%]">
          <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted"><AssetIcon chainId={observation.chainId} address={isSpark ? spark.asset : aave.asset} symbol="USDC" size={18} />USDC · X Layer</p>
          <h2 className="flex items-center gap-2 text-[1.65rem] leading-tight font-semibold tracking-[-0.045em] sm:text-[2rem]"><ProtocolIcon protocol={venue} size={25} />{isSpark ? "Spark Savings" : "Aave V3"}</h2>
          <p className="mt-1 text-sm text-muted">{isSpark ? "Savings vault" : "Lending reserve"}</p>
        </div>
        <div className="absolute inset-y-0 right-0 flex w-[43%] items-center justify-end overflow-hidden" aria-hidden="true">{art}</div>
      </div>
      <div className="px-5 pt-5 pb-1 sm:px-7 sm:pt-6">
        <p className="flex items-center text-sm text-muted">{isSpark ? "Trailing share-value change" : "Variable supply APR"}
          <Help label={isSpark ? "Share-value change" : "Supply APR"} href={isSpark ? "/docs/financial-products#vault" : "/docs/financial-products#lending"}>
            {isSpark ? "The change in USDC backing the same number of vault shares between the two recorded blocks." : "Aave’s annualised supply rate for native USDC at the recorded block. The rate varies with pool demand."}
          </Help>
        </p>
        <p className="num mt-1 text-[2.4rem] leading-none font-semibold tracking-[-0.055em]">{isSpark ? (sparkChange === null ? "Unavailable" : sparkChange + "%") : ratePercent(aave.liquidityRateRay) + "%"}</p>
        <p className={cx(note, "mt-2 mb-5")}>{isSpark ? `${sourceDay(from.utc)} – ${sourceDay(to.utc)} ${to.utc.slice(0, 4)} · observed return` : `Recorded ${sourceDay(to.utc)} ${to.utc.slice(0, 4)} · annualised`}</p>
        <Details label={isSpark ? "Vault details and receipts" : "Reserve details and source"}>
          {isSpark ? (
            <p>Two reads of <SourceLink address={spark.vault}>Spark spUSDC</SourceLink> valued the same 1,000,000 shares at blocks {blockLabel(from.number)} and {blockLabel(to.number)}. The change covers this period only.</p>
          ) : (
            <p><SourceLink address={aave.pool}>Aave V3 Pool</SourceLink> reported its USDC liquidity rate at block {blockLabel(to.number)} on {sourceTime(to.utc)}. The rate excludes rewards.</p>
          )}
          <VenuePreview venue={venue} />
        </Details>
      </div>
    </article>
  );
}

export function MainnetEarn({ vaultArt, poolArt }: { vaultArt?: ReactNode; poolArt?: ReactNode }) {
  return (
    <div className="space-y-7 sm:space-y-9" data-testid="mainnet-area-earn" data-env="mainnet" data-writes-enabled="false">
      <header><h1 className="title">Earn</h1><p className="mt-2 max-w-xl text-[0.9375rem] text-muted">Explore USDC savings and lending on X Layer.</p></header>
      <div className="grid items-start gap-4 md:grid-cols-2"><CatalogueProduct venue="spark" art={vaultArt} /><CatalogueProduct venue="aave" art={poolArt} /></div>
      <div className="flex flex-col items-start justify-between gap-3 border-t border-line pt-5 sm:flex-row sm:items-center">
        <p className="text-sm text-muted">Public mainnet access is read-only. Try supplying test tokens on testnet.</p>
        <TestnetAction view="earn" />
      </div>
    </div>
  );
}

function Metric({ label, children }: { label: ReactNode; children: ReactNode }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 text-sm"><dt className="text-muted">{label}</dt><dd className="num min-w-0 max-w-full font-medium [overflow-wrap:anywhere]">{children}</dd></div>;
}

export function MainnetBorrow() {
  const [symbol, setSymbol] = useState(aave.collaterals[0]!.symbol);
  const [collateralText, setCollateral] = useState("");
  const [debtText, setDebt] = useState("");
  const collateral = aave.collaterals.find((item) => item.symbol === symbol)!;
  const parsed = parseAmount(collateralText, collateral.decimals);
  const debt = parseAmount(debtText, 6);
  const capacity = parsed.ok ? collateralLimit(parsed.value, collateral) : null;
  const projected = debt.ok && parsed.ok ? projectedLtv(debt.value, parsed.value, collateral) : null;
  const exceeds = capacity !== null && debt.ok && debt.value > capacity;
  const inputStyle = "amount-field min-w-0 flex-1 text-[1.875rem] leading-tight font-semibold tracking-tight";
  return (
    <div className="mx-auto max-w-widget space-y-5" data-testid="mainnet-area-borrow" data-env="mainnet" data-writes-enabled="false">
      <header><h1 className="title">Borrow</h1><p className="mt-2 text-[0.9375rem] text-muted">Estimate a USDC loan against collateral on X Layer.</p></header>
      <section className="rounded-widget border border-line bg-surface p-3 sm:p-4">
        <div className="flex items-baseline justify-between gap-3 px-2 py-3"><h2 className="text-lg font-semibold">Loan preview</h2><span className="inline-flex items-center gap-1.5 text-xs text-muted"><ProtocolIcon protocol="aave" size={18} />Aave V3 · read-only</span></div>
        <div className="space-y-2">
          <div className="rounded-[1.25rem] bg-subtle px-4 py-4">
            <label htmlFor="borrow-pledge" className="text-sm text-muted">Collateral amount</label>
            <div className="mt-2 flex items-center gap-2"><input id="borrow-pledge" inputMode="decimal" maxLength={80} placeholder="0" autoComplete="off" className={inputStyle} value={collateralText} onChange={(e) => setCollateral(e.target.value)} />
              <AssetIcon chainId={observation.chainId} address={collateral.address} symbol={collateral.symbol} size={24} /><select aria-label="Collateral asset" className="h-10 rounded-full border border-line bg-bg px-3 text-sm font-semibold" value={symbol} onChange={(e) => { setSymbol(e.target.value); setCollateral(""); }}>{aave.collaterals.map((asset) => <option key={asset.address} value={asset.symbol}>{asset.symbol}</option>)}</select></div>
            {collateralText && !parsed.ok && <p className="mt-2 text-xs text-warning">Enter a valid {symbol} amount with up to {collateral.decimals} decimals.</p>}
          </div>
          <div className="rounded-[1.25rem] bg-subtle px-4 py-4">
            <label htmlFor="borrow-debt" className="text-sm text-muted">Desired debt</label>
            <div className="mt-2 flex items-center gap-2"><input id="borrow-debt" inputMode="decimal" maxLength={80} placeholder="0" autoComplete="off" className={inputStyle} value={debtText} onChange={(e) => setDebt(e.target.value)} /><span className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-bg px-3 text-sm font-semibold"><AssetIcon chainId={observation.chainId} address={aave.asset} symbol="USDC" size={24} />USDC</span></div>
            {debtText && !debt.ok && <p className="mt-2 text-xs text-warning">Enter a USDC amount with up to 6 decimals.</p>}
          </div>
        </div>
        <dl className="px-2 pt-3">
          <Metric label={<>Collateral-based capacity<Help label="Collateral-based capacity" href="/docs/financial-products#lending">The selected collateral’s value multiplied by its base loan-to-value limit at the recorded block. Your account settings, pool caps and available liquidity can reduce a live loan limit.</Help></>}>
            <output aria-live="polite">{capacity === null ? "Enter collateral" : units(capacity, 6, 6) + " USDC"}</output>
          </Metric>
          <Metric label="Variable borrow APR">{ratePercent(aave.variableBorrowRateRay)}%</Metric>
          {projected !== null && <Metric label="Projected loan-to-value">{units(projected, 2)}%</Metric>}
          <Metric label="Maximum base LTV">{units(maxLtv(collateral.configuration), 2)}%</Metric>
        </dl>
        {exceeds && <p role="status" className="px-2 py-1 text-sm text-warning">Desired debt exceeds this collateral’s estimated limit.</p>}
        <div className="mt-3 border-t border-line px-2 pt-3"><p className={note}>Based on recorded Aave prices and reserve settings from {sourceDay(to.utc)} {to.utc.slice(0, 4)}. Public mainnet borrowing is unavailable.</p></div>
      </section>
      <TestnetAction view="borrow" />
      <Details label="Collateral, risk and reserve evidence">
        <p>Base-mode estimate for new collateral with no existing debt. The liquidation threshold for {symbol} was {units(liquidationThreshold(collateral.configuration), 2)}%. Prices and rates can change.</p>
        <p>The <SourceLink address={aave.priceOracle}>Aave oracle</SourceLink> and <SourceLink address={aave.pool}>Aave V3 Pool</SourceLink> were read at block {blockLabel(to.number)} on {sourceTime(to.utc)}. Sentinel has no public Aave borrow adapter.</p>
        <VenuePreview venue="aave" />
      </Details>
    </div>
  );
}
