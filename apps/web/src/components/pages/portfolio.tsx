"use client";
/**
 * Portfolio: every position this app can actually read for the connected wallet. Today that is one position type,
 * Peridot lending (collateral, lent liquidity and debt in an isolated market), held either by a Sentinel account
 * or directly by the wallet. Other position types are added here only when their adapters are deployed.
 */
import Link from "next/link";
import { AssetIcon } from "@/components/marks";
import { WRITE_CHAIN_ID } from "@/lib/chains";
import { marketTitle, tokenAmount } from "@/components/domain/market-bits";
import { ExampleTag, Value } from "@/components/ui/core";
import { useDirectPosition, useMarkets } from "@/hooks/use-data";
import { formatBps } from "@/lib/amount";
import { services } from "@/services";
import type { Market, Position, SentinelAccount, TokenInfo } from "@/services/types";
import { positionLtv } from "./market-detail";
import { V2Portfolio } from "./public-records";
import { VAULT_UI_ON } from "@/lib/strategy-context";

/** A wallet's "idle" fields are its plain token balances, which are not positions. */
const hasAny = (position: Position) => position.collateralSupplied > 0n || position.lent > 0n || position.debt > 0n;

export function Portfolio({ accounts }: { accounts: SentinelAccount[] }) {
  const markets = useMarkets();
  const list = markets.data?.status === "ok" ? markets.data.value : [];
  return (
    <section data-testid="portfolio">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="section-title">Positions</h2>
        {services.account.source === "chain" ? <span className="text-[0.8125rem] text-muted">Peridot lending</span> : <ExampleTag />}
      </div>
      {markets.isPending ? (
        <p className="mt-3 border-y border-line py-4 text-sm text-muted">Reading markets…</p>
      ) : list.length === 0 ? (
        <p className="mt-3 border-y border-line py-4 text-sm text-muted">{markets.data?.status === "unavailable" ? markets.data.reason : "There is no market yet."}</p>
      ) : (
        // A table for its semantics and for the checks that read its rows; drawn as quiet rows, two columns, no grid.
        <table className="mt-3 w-full border-y border-line text-left text-sm">
          <thead className="sr-only">
            <tr>
              <th scope="col">Market and holder</th>
              <th scope="col">Position</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.map((market) => (
              <MarketRows key={market.id} market={market} account={accounts.find((entry) => entry.marketId === market.id) ?? null} />
            ))}
          </tbody>
        </table>
      )}
      <V2Portfolio />
      {/* One line. The checks read "Position types shown: Peridot lending" and "Sentinel v2 account" from it. */}
      <p className="mt-3 text-xs text-faint" data-testid="portfolio-scope" title={`${VAULT_UI_ON ? "The position of a v2 vault account (mock vault) is shown too. Liquidity positions are not read by this app." : "Vault deposits and liquidity positions are not read by this app."} Idle tokens inside a v1 Sentinel account are shown on its account row.`}>
        Position types shown: Peridot lending (v1 Sentinel account or wallet) and Sentinel v2 account balances{VAULT_UI_ON ? ", including the mock vault" : ""}. Liquidity positions are not read.
      </p>
    </section>
  );
}

function MarketRows({ market, account }: { market: Market; account: SentinelAccount | null }) {
  const direct = useDirectPosition(market.id);
  const wallet = direct.data?.status === "ok" && hasAny(direct.data.value) ? direct.data.value : null;
  const name = (
    <Link href={`/markets/${market.id}`} className="font-medium underline-offset-4 hover:underline">
      {marketTitle(market)} <span className="font-normal text-muted">#{market.index}</span>
    </Link>
  );
  if (!account && !wallet) {
    return (
      <tr data-portfolio-row="none" data-market={market.id}>
        <td className="py-3.5 pr-4">{name}</td>
        <td className="py-3.5 text-right text-faint">{direct.isPending ? "Reading…" : "No position"}</td>
      </tr>
    );
  }
  return (
    <>
      {account ? <Row market={market} position={account.position} holder="Sentinel account" name={name} /> : null}
      {wallet ? <Row market={market} position={wallet} holder="Wallet" name={name} /> : null}
    </>
  );
}

function TokenQuantity({ value, token }: { value: bigint; token: TokenInfo }) {
  const address = token.address.status === "ok" ? token.address.value : undefined;
  return <span className="inline-flex items-center gap-1 align-middle">
    <AssetIcon chainId={WRITE_CHAIN_ID} address={address} size={20} />
    {tokenAmount(value, token)}
  </span>;
}

/** One holding: what is held on the first line, what is owed against it on the second. */
function Row({ market, position, holder, name }: { market: Market; position: Position; holder: string; name: React.ReactNode }) {
  const ltv = positionLtv(market, position);
  const held = [position.collateralSupplied > 0n ? <><TokenQuantity value={position.collateralSupplied} token={market.collateral.token} /> <span className="text-xs font-normal text-faint">collateral</span></> : null, position.lent > 0n ? <><TokenQuantity value={position.lent} token={market.debt.token} /> <span className="text-xs font-normal text-faint">lent</span></> : null].filter((part) => part !== null);
  return (
    <tr data-portfolio-row={holder === "Wallet" ? "wallet" : "sentinel"} data-market={market.id}>
      <td className="py-3.5 pr-4 align-top">
        {name}
        <span className="block text-xs text-faint">{holder}</span>
      </td>
      <td className="num py-3.5 text-right align-top">
        <span className="block font-medium">
          {held.length === 0 ? <span className="font-normal text-faint">Nothing supplied</span> : held.map((part, index) => <span key={index}>{index > 0 ? " · " : ""}{part}</span>)}
        </span>
        <span className="block text-xs text-muted">
          {position.debt === 0n ? "No debt" : <>Debt <TokenQuantity value={position.debt} token={market.debt.token} /> · loan-to-value <Value of={ltv} short>{(v) => formatBps(v)}</Value></>}
        </span>
      </td>
    </tr>
  );
}
