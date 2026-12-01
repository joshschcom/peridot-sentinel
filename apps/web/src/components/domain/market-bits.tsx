import { Badge, ExampleTag } from "@/components/ui/core";
import { formatAmount, formatUsd, usdValueE18 } from "@/lib/amount";
import { TARGET_KIND } from "@/lib/chains";
import { type Maybe, mapMaybe, all2 } from "@/lib/maybe";
import type { Market, PriceInfo, TokenInfo } from "@/services/types";

export function marketTitle(market: Market): string {
  return `${market.collateral.token.symbol} / ${market.debt.token.symbol}`;
}

export function MarketBadges({ market }: { market: Market }) {
  return (
    <>
      <Badge tone="outline">Market #{market.index}</Badge>
      {market.active ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Inactive</Badge>}
      {market.collateral.token.mock || market.debt.token.mock ? <Badge tone="warning">Test tokens</Badge> : null}
    </>
  );
}

/** The same facts as the badges, as one quiet line: the state as a dot, then the market number and the token label. */
export function MarketLine({ market, source, number = true, className = "" }: { market: Market; source?: "fixture" | "chain"; number?: boolean; className?: string }) {
  const parts = [number ? `Market #${market.index}` : null, market.collateral.token.mock || market.debt.token.mock ? "Test tokens" : null, source === "chain" ? sourceText() : null].filter((part) => part !== null);
  return (
    <span className={`flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[0.8125rem] text-muted ${className}`}>
      <span className="inline-flex items-center gap-1.5">
        <span className={`size-1.5 shrink-0 rounded-full ${market.active ? "bg-success" : "bg-line-strong"}`} aria-hidden="true" />
        {market.active ? "Active" : "Inactive"}
      </span>
      {parts.map((part) => (
        <span key={part} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true">·</span>
          {part}
        </span>
      ))}
      {source === "fixture" ? <ExampleTag /> : null}
    </span>
  );
}

const sourceText = () => (TARGET_KIND === "local" ? "Local chain" : "Testnet · live");

/** Where the figures come from, in words: example data keeps its dashed tag, a chain read is plain text. */
export function SourceLine({ source }: { source: "fixture" | "chain" }) {
  return source === "fixture" ? <ExampleTag /> : <span>{sourceText()}</span>;
}

/** The asset of a transaction widget: a monogram and the symbol, as on Trade. */
export function TokenChip({ token }: { token: TokenInfo }) {
  return (
    <span className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-line bg-bg pr-3.5 pl-1.5 text-[0.9375rem] font-semibold">
      <span className="grid size-7 place-items-center rounded-full bg-inverse text-[0.6875rem] font-semibold text-on-inverse" aria-hidden="true">
        {token.symbol.replace(/^[tm](?=[A-Z])/, "").slice(0, 1).toUpperCase()}
      </span>
      {token.symbol}
    </span>
  );
}

export function TokenPair({ market, size = 36 }: { market: Market; size?: number }) {
  return (
    <span className="flex shrink-0 items-center" aria-hidden="true">
      <TokenGlyph token={market.collateral.token} size={size} />
      <TokenGlyph token={market.debt.token} size={size} className="-ml-2.5" />
    </span>
  );
}

/** Neutral monogram: no third-party token logos are used. */
export function TokenGlyph({ token, size = 36, className = "" }: { token: TokenInfo; size?: number; className?: string }) {
  return (
    <span className={`grid place-items-center rounded-full border border-line-strong bg-surface text-sm font-semibold ${className}`} style={{ width: size, height: size }}>
      {token.symbol.replace(/^[tm](?=[A-Z])/, "").slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Number in full weight, symbol quieter and allowed to wrap: keeps large figures readable in narrow stat cells. */
export function Amount({ value, token, maxFractionDigits }: { value: bigint; token: TokenInfo; maxFractionDigits?: number }) {
  return (
    <>
      {formatAmount(value, token.decimals, maxFractionDigits === undefined ? {} : { maxFractionDigits })} <span className="text-[0.7em] font-medium text-muted">{token.symbol}</span>
    </>
  );
}

export function tokenAmount(value: bigint, token: TokenInfo, maxFractionDigits?: number): string {
  return `${formatAmount(value, token.decimals, maxFractionDigits === undefined ? {} : { maxFractionDigits })} ${token.symbol}`;
}

export function usdOf(amount: Maybe<bigint>, token: TokenInfo, price: Maybe<PriceInfo>): Maybe<bigint> {
  return mapMaybe(all2(amount, price), ([value, info]) => usdValueE18(value, token.decimals, info.usdE18));
}

export function usdText(value: Maybe<bigint>, compact = false): string | null {
  return value.status === "ok" ? formatUsd(value.value, { compact }) : null;
}

export function utilizationBps(market: Market): Maybe<number> {
  return mapMaybe(all2(market.debt.totalBorrowed, market.debt.totalSupplied), ([borrowed, supplied]) => (supplied === 0n ? 0 : Number((borrowed * 10_000n) / supplied)));
}
