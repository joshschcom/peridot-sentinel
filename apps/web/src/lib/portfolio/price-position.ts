import type { PriceRule } from "../../../../../packages/strategy-sdk/price-rules.ts";
import { formatUnits, isAddress, isAddressEqual, parseUnits, zeroAddress, type Address } from "viem";

/** Gemini's owner-scoped, block-pinned accounting result. Invested and reserved-liquid units must be disjoint.
 * Total includes liquid assets and invested underlying exactly once. An unmatched/partial read cannot set availability. */
export interface PositionScope { owner: Address; account: Address; chainId: number; asset: Address }
export interface PricePositionObservation extends PositionScope {
  blockNumber: string;
  blockHash: string;
  observedAt: string;
  source: string;
  coverage: "complete" | "partial";
  totalUnits: string;
  investedUnits: string;
  reservedLiquidUnits: string;
}

export function positionAmounts(scope: PositionScope, raw: PricePositionObservation | null, nowMs: number) {
  if (!raw || raw.coverage !== "complete" || raw.chainId !== scope.chainId || !Number.isSafeInteger(scope.chainId) || scope.chainId <= 0 ||
      (typeof raw.source !== "string" || !raw.source.trim()) || !/^0x[0-9a-f]{64}$/i.test(raw.blockHash) || !/^[1-9]\d{0,30}$/.test(raw.blockNumber)) return null;
  const age = nowMs - Date.parse(raw.observedAt);
  if (!Number.isFinite(age) || age < 0 || age > 5 * 60_000) return null;
  for (const key of ["owner", "account", "asset"] as const) {
    if (!isAddress(scope[key]) || isAddressEqual(scope[key], zeroAddress) || typeof raw[key] !== "string" || !isAddress(raw[key]) || !isAddressEqual(scope[key], raw[key])) return null;
  }
  const values = [raw.totalUnits, raw.investedUnits, raw.reservedLiquidUnits];
  if (!values.every(x => typeof x === "string" && /^(0|[1-9]\d{0,77})$/.test(x) && BigInt(x) < (1n << 256n))) return null;
  const total = BigInt(raw.totalUnits), invested = BigInt(raw.investedUnits), reserved = BigInt(raw.reservedLiquidUnits);
  if (invested + reserved > total) return null;
  return { available: total - invested - reserved, invested, reserved, blockNumber: raw.blockNumber, observedAt: raw.observedAt };
}

/** A linked pair has one selling quantity in the validated rule schema. Keep unit- and percent-based claims separate. */
export function plannedRuleReservations(rules: readonly PriceRule[]) {
  const sums = new Map<string, { percentBps: bigint; quantity: bigint }>();
  for (const rule of rules) {
    const row = sums.get(rule.assetId) ?? { percentBps: 0n, quantity: 0n };
    if (rule.size.unit === "percent") row.percentBps += parseUnits(rule.size.value, 2);
    else row.quantity += parseUnits(rule.size.value, 18);
    sums.set(rule.assetId, row);
  }
  return [...sums].map(([assetId, {percentBps, quantity}]) => ({
    assetId, percent: percentBps === 0n ? null : formatUnits(percentBps, 2),
    quantity: quantity === 0n ? null : formatUnits(quantity, 18),
  }));
}
