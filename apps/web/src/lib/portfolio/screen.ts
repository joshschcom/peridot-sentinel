import type { DiscoveryCategory, DiscoveryItem } from "@onchainos/discovery.mjs";
import { ALPHA_ASSETS } from "./alpha.ts";
import type { ResearchDraft } from "./research-draft.ts";

const categories: Record<DiscoveryCategory,ResearchDraft["categories"][number]> = {
  trending:"trending", launches:"new-launches", liquidity:"volume-liquidity", "smart-money":"smart-money",
  lending:"lending", vaults:"vaults", allocation:"allocation", risk:"risk-events",
};

export function researchScreen(plan: ResearchDraft, item: DiscoveryItem, category: DiscoveryCategory, observedAt: string) {
  const outside: string[] = [];
  const missing: string[] = [];
  if (!plan.allowedChainIds.some((id) => String(id) === item.chain)) outside.push("Network outside your list.");
  const asset = ALPHA_ASSETS.find((entry) => String(entry.chainId) === item.chain && entry.address?.toLowerCase() === item.address.toLowerCase() && !/^0x0+$/.test(item.address));
  if (!asset || !plan.allowedAssetIds.includes(asset.id)) outside.push("Token address outside your list.");
  if (!plan.categories.includes(categories[category])) outside.push("Signal category outside your list.");
  if (item.risk === "flagged") outside.push("Provider reports a risk flag.");
  const received = Date.parse(observedAt);
  const firstTrade = Date.parse(item.firstTradeAt ?? "");
  if (plan.minTokenAgeDays > 0) {
    if (!Number.isFinite(firstTrade) || !Number.isFinite(received) || firstTrade > received) missing.push("Trading history unavailable.");
    else if (received - firstTrade < plan.minTokenAgeDays * 86400000) outside.push("Observed trading history is too short.");
  }
  const pct = /^(\d{1,3})(?:\.(\d{1,36}))?$/.exec(item.top10HoldPct ?? "");
  if (!pct) missing.push("Top-ten holder concentration unavailable.");
  else {
    const fraction = pct[2] ?? "";
    const scale = 10n ** BigInt(fraction.length);
    if ((BigInt(pct[1]!) * scale + BigInt(fraction || "0")) * 100n > BigInt(plan.maxHolderConcentrationBps) * scale) outside.push("Top-ten holder concentration exceeds your limit.");
  }
  return { status: outside.length ? "Outside saved limits" : missing.length ? "Insufficient research data" : "Matches observed research limits", reasons: [...outside,...missing] };
}
