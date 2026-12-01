import { parseAmount, usdValueE18 } from "../amount.ts";
import type { OkxPortfolioView } from "../okx-portfolio.ts";
import type { Market, SentinelAccount } from "../../services/types.ts";

export interface HoldingValue { id: string; label: string; usd: bigint }
export interface TargetWeight { id: string; label: string; bps: number }
export interface AllocationSnapshot {
  holdings: HoldingValue[];
  debtUsd: bigint | null;
  scope: string;
  /** Only X Layer owner addresses currently have a locally addressable target set. */
  chain: 196 | 1952;
  observedAt: string | null;
  stale: boolean;
}
export interface AnalyticsRow extends HoldingValue { weightBps: number; targetBps: number | null; driftBps: number | null }

export function tokenId(chain: number,address: string) {
  return `${chain}:${address.toLowerCase()}`;
}

export function walletSnapshot(view: OkxPortfolioView | null, now: number): AllocationSnapshot | null {
  const net = view?.networks.find(network => network.chainIndex === "196");
  if (!net || !["ok","empty"].includes(net.status) || !net.observedAt) return null;
  const time = Date.parse(net.observedAt);
  if (!Number.isFinite(time) || time > now) return null;
  if (net.tokens.length === 0 && net.walletUsd !== null) {
    const reported = parseAmount(net.walletUsd,18);
    if (!reported.ok || reported.value !== 0n) return null;
  }
  const holdings: HoldingValue[] = [];
  const ids = new Set<string>();
  for (const token of net.tokens) {
    const balance = parseAmount(token.balance,18);
    if (!balance.ok) return null;
    if (balance.value === 0n) continue;
    const price = token.priceUsd === null ? null : parseAmount(token.priceUsd,18);
    if (!price?.ok || price.value === 0n || (!token.isNative && !token.tokenAddress)) return null;
    const id = tokenId(196,token.isNative ? "native" : token.tokenAddress!);
    if (ids.has(id)) return null;
    ids.add(id);
    holdings.push({id,label:token.symbol,usd:usdValueE18(balance.value,18,price.value)});
  }
  return {holdings,debtUsd:null,scope:"X Layer wallet tokens · OKX",chain:196,observedAt:net.observedAt,stale:now-time > 300_000};
}

export function accountSnapshot(accounts: SentinelAccount[], markets: Market[]): AllocationSnapshot | null {
  const holdings = new Map<string,HoldingValue>();
  let debtUsd = 0n;
  let stale = false;
  let oldestPrice: string | null = null;
  for (const account of accounts) {
    const market = markets.find(item => item.id === account.marketId);
    if (!market) return null;
    const position = account.position;
    for (const [leg,raw,debt] of [
      [market.collateral,position.collateralSupplied+position.idleCollateral,0n],
      [market.debt,position.idleDebtAsset+position.lent,position.debt],
    ] as const) {
      if (raw === 0n && debt === 0n) continue;
      if (leg.price.status !== "ok" || leg.token.address.status !== "ok" || leg.price.value.usdE18 <= 0n) return null;
      const price = leg.price.value;
      stale ||= !price.fresh;
      if (oldestPrice === null || price.updatedAt < oldestPrice) oldestPrice = price.updatedAt;
      const id = tokenId(1952,leg.token.address.value);
      const usd = usdValueE18(raw,leg.token.decimals,price.usdE18) + (holdings.get(id)?.usd ?? 0n);
      holdings.set(id,{id,label:leg.token.symbol,usd});
      debtUsd += usdValueE18(debt,leg.token.decimals,price.usdE18);
    }
  }
  return {holdings:[...holdings.values()],debtUsd,scope:"Sentinel v1 testnet accounts · mock oracle USD",chain:1952,observedAt:oldestPrice,stale};
}

export function allocationAnalytics(snapshot: AllocationSnapshot, targets: TargetWeight[] | null) {
  const total = snapshot.holdings.reduce((sum,h) => sum + h.usd,0n);
  const targetMap = new Map(targets?.map(t => [t.id,t]));
  const comparable = !snapshot.stale && total > 0n && !!targets?.length && targets.every(t => Number.isInteger(t.bps) && t.bps >= 0) &&
    targetMap.size === targets.length && targets.reduce((sum,t) => sum+t.bps,0) === 10_000;
  const holdings = new Map(snapshot.holdings.map(h => [h.id,h]));
  if (comparable) for (const target of targetMap.values()) {
    if (!holdings.has(target.id)) holdings.set(target.id,{id:target.id,label:target.label,usd:0n});
  }
  const ranked = [...holdings.values()].map(holding => {
    const numerator = holding.usd * 10_000n;
    return {...holding,weightBps:total === 0n ? 0 : Number(numerator/total),remainder:total === 0n ? 0n : numerator%total};
  }).sort((a,b) => a.remainder === b.remainder ? a.id.localeCompare(b.id) : a.remainder > b.remainder ? -1 : 1);
  // Distribute the rounding remainder so nonempty portfolios reconcile to exactly 100%.
  const residue = total > 0n ? 10_000 - ranked.reduce((sum,h) => sum+h.weightBps,0) : 0;
  const rows: AnalyticsRow[] = ranked.map((holding,i) => {
    const weightBps = holding.weightBps + (i < residue ? 1 : 0);
    const targetBps = comparable ? targetMap.get(holding.id)?.bps ?? 0 : null;
    return {id:holding.id,label:holding.label,usd:holding.usd,weightBps,targetBps,driftBps:targetBps === null ? null : weightBps-targetBps};
  }).sort((a,b) => a.weightBps === b.weightBps ? a.id.localeCompare(b.id) : b.weightBps-a.weightBps);
  return {total,rows,comparable,net:snapshot.debtUsd === null ? null : total-snapshot.debtUsd};
}
