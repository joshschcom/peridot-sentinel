/**
 * What the steps of the Portfolio Builder share: the list of steps, the props every step gets, and the small
 * lookups between a draft, the capability view and the curated strategy templates. No React, no chain access.
 */
import type { ReactNode } from "react";
import type { ArtName } from "@/components/art/art";
import { CAPABILITIES, type AssetView, type CategoryView, type EnvironmentView, type Handoff, type ItemView, handoff } from "@/lib/portfolio/capabilities";
import type { DraftAllocation, DraftStrategy, EnvironmentKey, PlanResult, PortfolioDraft, PortfolioFeasibilityReport, StrategyCategory } from "@/lib/portfolio/plan";
import { CURATED, type CheckedStrategy } from "@/lib/strategy";

export const BUILDER_STEPS = [
  { id: "1", key: "assets", label: "Assets", title: "Make it yours.", line: "Select an asset to start your plan. You can set a budget without connecting a wallet." },
  { id: "2", key: "strategy", label: "Strategy", title: "Put your money to work.", line: "Keep an asset as it is, or choose a strategy for it." },
  { id: "3", key: "automation", label: "Automation", title: "Make it work for you.", line: "Choose what happens automatically." },
  { id: "4", key: "management", label: "Management", title: "Who manages your portfolio?", line: "Choose the manager and review its permissions." },
  { id: "5", key: "review", label: "Review", title: "Your portfolio.", line: "Check your choices and save a draft on this device. Your funds stay in place." },
  { id: "6", key: "funding", label: "Funding", title: "Fund your portfolio.", line: "Choose where the funds would come from. You’ll review any transfer separately." },
  { id: "7", key: "activation", label: "Activation", title: "Portfolio activation", line: "Check what still needs your approval before funds can move." },
] as const;
export type BuilderStepId = (typeof BUILDER_STEPS)[number]["id"];
export const isStepId = (value: string | null): value is BuilderStepId => BUILDER_STEPS.some((step) => step.id === value);

export interface StepProps {
  art?: Partial<Record<ArtName, ReactNode>>;
  draft: PortfolioDraft;
  update: (change: (draft: PortfolioDraft) => PortfolioDraft) => void;
  env: EnvironmentKey;
  view: EnvironmentView;
  /** The draft as the SDK judges it right now. */
  plan: PlanResult;
  feasibility: PortfolioFeasibilityReport | null;
  /** The strategy files imported on this device that the SDK accepts. */
  imported: CheckedStrategy[];
  go: (step: BuilderStepId, ruleAsset?: string) => void;
}

/**
 * An asset of the draft in this environment. A testnet token is not in the mainnet catalogue; a draft that still
 * holds one shows it as what it is there: a token of another network that cannot be acted on.
 */
export function assetOf(view: EnvironmentView, assetId: string): AssetView | null {
  const listed = view.assets.find((asset) => asset.id === assetId);
  if (listed) return listed;
  const elsewhere = CAPABILITIES.testnet.assets.find((asset) => asset.id === assetId);
  return elsewhere ? { ...elsewhere, status: "planned", statusLabel: "Testnet only", canExecutePublic: false, activatable: false, handoff: null, priceSource: null, reason: "A test token of X Layer testnet. It does not exist on mainnet." } : null;
}

export const KNOWN_ASSET_IDS: string[] = CAPABILITIES.testnet.assets.map((asset) => asset.id);
export const docsHref = (slug: string): string => CAPABILITIES.docs.find((section) => section.slug === slug)?.href ?? "/docs";

/* ---------- strategies ---------- */

const same = (a: string, b: string | null) => b !== null && a.toLowerCase() === b.toLowerCase();

/** May this template be put on this asset? It acts on the asset itself, or it guards the lending account the asset is collateral of. */
function applies(template: CheckedStrategy["template"], asset: AssetView, view: EnvironmentView): boolean {
  if (asset.chainId !== view.chainId || asset.address === null) return false;
  if (template.allowedAssets.some((entry) => same(entry.address, asset.address))) return true;
  return template.deployment.accountVersion === "v1" && asset.underlyingAccount === "SentinelV1Testnet";
}

export const strategyKey = (strategy: DraftStrategy): string => (strategy.choice === "hold" ? "hold" : strategy.choice === "planned" ? `planned:${strategy.category}` : strategy.choice === "import" ? `import:${strategy.templateHash}` : `${strategy.choice}:${strategy.profile}`);

export interface StrategyOption {
  key: string;
  label: string;
  group: "" | "Available" | "Imported" | "Planned";
  strategy: DraftStrategy;
}

/** What can be chosen for one allocation: hold, the templates that apply to its asset, and the planned categories. */
export function strategyOptions(asset: AssetView, view: EnvironmentView, imported: CheckedStrategy[]): StrategyOption[] {
  const options: StrategyOption[] = [{ key: "hold", label: "Hold", group: "", strategy: { choice: "hold" } }];
  const categoryFor = (profile: string): CategoryView | null => view.strategyCategories.find((category) => category.sdkTemplate === profile) ?? null;
  for (const entry of CURATED) {
    const category = categoryFor(entry.template.profile);
    if (!category || !applies(entry.template, asset, view)) continue;
    const base = { category: category.id as StrategyCategory, profile: entry.template.profile };
    options.push({ key: `curated:${entry.template.profile}`, label: entry.template.name, group: "Available", strategy: { choice: "curated", ...base, templateHash: entry.hash } });
    options.push({ key: `custom:${entry.template.profile}`, label: `${entry.template.name}, your own limits`, group: "Available", strategy: { choice: "custom", ...base } });
  }
  for (const entry of imported) {
    const category = categoryFor(entry.template.profile);
    if (!category || !applies(entry.template, asset, view)) continue;
    options.push({ key: `import:${entry.hash}`, label: `Imported file ${entry.hash.slice(0, 10)}…`, group: "Imported", strategy: { choice: "import", category: category.id as StrategyCategory, templateHash: entry.hash } });
  }
  for (const category of view.strategyCategories) {
    if (options.some((option) => option.strategy.choice !== "hold" && option.strategy.category === category.id)) continue;
    options.push({ key: `planned:${category.id}`, label: category.label, group: "Planned", strategy: { choice: "planned", category: category.id as StrategyCategory } });
  }
  return options;
}

export const categoryOf = (view: EnvironmentView, strategy: DraftStrategy): CategoryView | null => (strategy.choice === "hold" ? null : (view.strategyCategories.find((category) => category.id === strategy.category) ?? null));

export function strategyLabel(view: EnvironmentView, strategy: DraftStrategy): string {
  if (strategy.choice === "hold") return "Hold";
  const template = strategy.choice === "curated" || strategy.choice === "custom" ? CURATED.find((entry) => entry.template.profile === strategy.profile) : null;
  const name = template?.template.name ?? categoryOf(view, strategy)?.label ?? strategy.category;
  return strategy.choice === "custom" ? `${name}, your own limits` : strategy.choice === "import" ? `${name}, imported file` : name;
}

/** Where a chosen strategy is reviewed and signed, or null when it cannot be activated. */
export function strategyHandoff(view: EnvironmentView, strategy: DraftStrategy): Handoff | null {
  if (strategy.choice === "hold" || strategy.choice === "planned") return null;
  const category = categoryOf(view, strategy);
  if (!category?.activatable) return null;
  return strategy.choice === "import" ? handoff("strategy-import") : handoff("strategy", strategy.profile);
}

/** One allocation, judged: can this part run today through an existing page of this app? */
export function allocationStanding(view: EnvironmentView, allocation: DraftAllocation): { asset: AssetView | null; runs: boolean; why: string; strategy: Handoff | null } {
  const asset = assetOf(view, allocation.assetId);
  if (!asset) return { asset, runs: false, why: "This asset is not in the catalogue any more.", strategy: null };
  if (!asset.activatable) return { asset, runs: false, why: asset.reason, strategy: null };
  if (allocation.strategy.choice === "hold") return { asset, runs: true, why: "You fund and hold it through the existing flows.", strategy: null };
  const category = categoryOf(view, allocation.strategy);
  const flow = strategyHandoff(view, allocation.strategy);
  if (!flow) return { asset, runs: false, why: allocation.strategy.choice === "planned" && category?.status === "executable-testnet-demo" ? category.reason : (category?.reason ?? "This strategy cannot be activated."), strategy: null };
  return { asset, runs: true, why: "You review the exact operation, budget and expiry in the strategy wizard and sign there.", strategy: flow };
}

export const itemOf = <T extends ItemView>(list: T[], id: string): T | null => list.find((entry) => entry.id === id) ?? null;
