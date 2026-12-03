"use client";
import { formatUnits } from "viem";
import type { PriceRule } from "../../../../../packages/strategy-sdk/price-rules";
import { CAPABILITIES } from "@/lib/portfolio/capabilities";
import { plannedRuleReservations, positionAmounts, type PositionScope, type PricePositionObservation } from "@/lib/portfolio/price-position";

interface ObservedPositions {
  ownerScope: Omit<PositionScope, "asset">;
  reads: ReadonlyMap<string, PricePositionObservation>;
  nowMs: number;
}

export function PriceRulePositions({ rules, observations }: {rules?: PriceRule[]; observations?: ObservedPositions}) {
  if (!rules?.length) return null;
  return <details className="border-y border-line text-sm" data-testid="price-rule-positions">
    <summary className="min-h-11 cursor-pointer py-3 font-medium">Planned and available quantities</summary>
    <p className="text-xs leading-5 text-muted">Each linked exit pair uses one planned reservation. Available units require a complete account read covering lending, vaults, liquidity positions and other reservations.</p>
    <ul className="divide-y divide-line">{plannedRuleReservations(rules).map(row => {
      const asset = CAPABILITIES.testnet.assets.find(a => a.id === row.assetId);
      const symbol = asset?.symbol ?? row.assetId;
      const amounts = asset?.address && observations && asset.chainId === observations.ownerScope.chainId
        ? positionAmounts({ ...observations.ownerScope, asset: asset.address }, observations.reads.get(row.assetId) ?? null, observations.nowMs) : null;
      const units = (amount: bigint | undefined) => amount === undefined || !asset ? "Unverified" : formatUnits(amount, asset.decimals) + " " + symbol;
      return <li key={row.assetId} className="py-3"><p className="font-medium">{symbol} · planned to sell {[
        row.percent && row.percent + "% of the position", row.quantity && row.quantity + " " + symbol,
      ].filter(Boolean).join(" plus ")}</p>
        <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
          <div><dt className="text-muted">Available</dt><dd>{units(amounts?.available)}</dd></div>
          <div><dt className="text-muted">Reserved</dt><dd>{units(amounts?.reserved)}</dd></div>
          <div><dt className="text-muted">Invested</dt><dd>{units(amounts?.invested)}</dd></div>
        </dl>{amounts && <p className="mt-1 text-xs text-muted">Block {amounts.blockNumber} · {amounts.observedAt}</p>}
      </li>;
    })}</ul>
  </details>;
}
