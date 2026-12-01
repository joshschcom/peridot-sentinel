import { PORTFOLIO_CAPABILITIES } from "../../../../../packages/strategy-sdk/portfolio.ts";
import { ALPHA_CATEGORIES, validateMonitoring, type ResearchDraft, type MonitoringConfig } from "./research-draft.ts";

export type Monitoring = MonitoringConfig;
export const ALPHA_ASSETS = PORTFOLIO_CAPABILITIES.assets.filter((asset) =>
  asset.chainId !== null && /^0x[0-9a-f]{40}$/i.test(asset.address ?? "") && (asset.chainId === 1952 || !/^0x0+$/i.test(asset.address ?? "")));
export const categoryLabels: Record<ResearchDraft["categories"][number], string> = {
  trending: "Trending tokens", "new-launches": "New launches", "volume-liquidity": "Volume and liquidity", "smart-money": "Smart money", lending: "Lending", vaults: "Vaults", allocation: "Allocation", "risk-events": "Risk events",
};
export const runtimeLabels: Record<Monitoring["runtime"], string> = {
  deterministic: "Deterministic rules", "hosted-sentinel": "Hosted Sentinel AI", external: "External agent", "hosted-byo": "Hosted third-party model",
};
export const modeLabels: Record<Monitoring["mode"], string> = {
  advisory: "Read and recommend", "approval-required": "Ask for approval", "bounded-independent": "Act within limits",
};

export function newAlpha(): ResearchDraft {
  return { maxCapitalDisplay: "", maxPositionDisplay: "", allowedChainIds: [], allowedAssetIds: [], categories: ["trending"], minTokenAgeDays: 30, minExecutableLiquidityUsd: "", maxHolderConcentrationBps: 1000, maxExecutionLossBps: 50, maxDailyTurnoverBps: 1000, stopLossBps: null, takeProfitBps: null, mode: "read-only" };
}

/** Keep unfinished numeric fields across navigation, taking only public catalog ids and recognized scalar values. */
export function restoreAlpha(value: unknown): ResearchDraft | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  const defaults = newAlpha();
  const money = (key: string) => typeof row[key] === "string" && /^\d{0,15}(?:\.\d{0,2})?$/.test(row[key]) ? row[key] : "";
  const number = (key: string, fallback: number | null) => typeof row[key] === "number" && Number.isSafeInteger(row[key]) && row[key] >= 0 && row[key] <= 1000000 ? row[key] : fallback;
  const chains = new Set(ALPHA_ASSETS.map((asset) => asset.chainId));
  return {
    ...defaults, maxCapitalDisplay: money("maxCapitalDisplay"), maxPositionDisplay: money("maxPositionDisplay"), minExecutableLiquidityUsd: money("minExecutableLiquidityUsd"),
    allowedChainIds: [...new Set((Array.isArray(row.allowedChainIds) ? row.allowedChainIds : []).filter((id): id is number => typeof id === "number" && chains.has(id)))],
    allowedAssetIds: [...new Set((Array.isArray(row.allowedAssetIds) ? row.allowedAssetIds : []).filter((id): id is string => ALPHA_ASSETS.some((asset) => asset.id === id)))],
    categories: [...new Set((Array.isArray(row.categories) ? row.categories : []).filter((id): id is ResearchDraft["categories"][number] => ALPHA_CATEGORIES.some((category) => category === id)))],
    minTokenAgeDays: number("minTokenAgeDays", defaults.minTokenAgeDays)!, maxHolderConcentrationBps: number("maxHolderConcentrationBps", defaults.maxHolderConcentrationBps)!,
    maxExecutionLossBps: number("maxExecutionLossBps", defaults.maxExecutionLossBps)!, maxDailyTurnoverBps: number("maxDailyTurnoverBps", defaults.maxDailyTurnoverBps)!,
    stopLossBps: number("stopLossBps", null), takeProfitBps: number("takeProfitBps", null), mode: row.mode === "approval-required" ? "approval-required" : "read-only",
  };
}
export function restoreMonitoring(value: unknown): Monitoring | undefined {
  try { return validateMonitoring(value); } catch { return undefined; }
}
