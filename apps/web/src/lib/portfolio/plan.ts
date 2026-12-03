/**
 * The Portfolio Builder's side of a portfolio plan. A THIN ADAPTER over the contracts team's SDK
 * (packages/strategy-sdk/portfolio.ts, schema `peridot.portfolio/v1`), imported by source path like the strategy SDK.
 *
 * What lives where:
 *   - The format, its validation, the feasibility report, the funding delta and the content hash are the SDK's.
 *     This file never validates a plan itself: `toPortfolioConfig` builds a candidate and hands it to
 *     `validatePortfolioConfig`, and only what the SDK returns is ever saved, reviewed or hashed.
 *   - What is here is what a form needs and the SDK does not have: a DRAFT (a plan that is still being typed and is
 *     allowed to be incomplete), its storage text, percent and money text, and largest-remainder splits.
 *
 * A PLAN IS NOT AN AUTHORIZATION, AND NEVER CONTAINS OR IMPLIES ONE.
 *   - The SDK's format has no field that grants anything, refuses authority and secret fields at any depth, and
 *     answers every import with `grantsAuthority: false`. A draft is built from a fixed list of fields and holds no
 *     address, key, signature or grant either.
 *   - Naming a strategy in a plan (a curated template, an imported file) grants nothing. The plan carries a category
 *     and a content hash. Authority is only ever created in the existing flows, where the owner reviews the exact
 *     operation, budget and expiry and signs their own transaction.
 *   - The opt-ins for leverage and lending loops record that the person asked to PLAN such a part after reading its
 *     risk text. They permit nothing on any chain.
 *
 * Arithmetic: weights are integer basis points, money is integer cents or a decimal string. No float is involved.
 * Pure: no React, no chain access, no storage.
 */
import { toAlphaAllocation, wireRuntimes, type ResearchDraft } from "./research-draft.ts";
import { restoreAlpha, restoreMonitoring, type Monitoring } from "./alpha.ts";
import {
  type ActivationState,
  type AutonomyMode,
  type CheckCadence,
  type DisplayCurrency,
  type FundingDeltaItem,
  type FundingRail,
  type ManagementMethod,
  PORTFOLIO_CAPABILITIES,
  PORTFOLIO_SCHEMA_VERSION,
  type PortfolioConfig,
  type PriceRule,
  validatePriceRules,
  type PortfolioFeasibilityReport,
  type StrategyCategory,
  type StrategyMode,
  evaluatePortfolioFeasibility,
  importPortfolioConfig,
  planWalletFundingDelta,
  portfolioConfigHash,
  validatePortfolioConfig,
} from "../../../../../packages/strategy-sdk/portfolio.ts";

export { PORTFOLIO_SCHEMA_VERSION, evaluatePortfolioFeasibility, importPortfolioConfig, planWalletFundingDelta, portfolioConfigHash, validatePortfolioConfig };
export type { ActivationState, AutonomyMode, CheckCadence, DisplayCurrency, FundingDeltaItem, FundingRail, ManagementMethod, PortfolioConfig, PortfolioFeasibilityReport, StrategyCategory, StrategyMode };

export const DRAFT_STORAGE_KEY = "peridot-portfolio-draft";
export const DRAFT_STEP_KEY = "peridot-portfolio-step";
export const BPS_TOTAL = 10_000;
export const MAX_ALLOCATIONS = 20;
export const NAME_LIMIT = 80;
export const DEFAULT_NAME = "My portfolio";
export type EnvironmentKey = "testnet" | "mainnet";

/* ---------- the draft ---------- */

type Hash = `0x${string}`;
const HASH = /^0x[0-9a-f]{64}$/;

/**
 * How one allocation should be run, as the person chose it. It becomes the SDK's `strategyCategory` and
 * `strategyTemplateHash`; nothing else of it reaches a plan.
 *   hold     keep the asset, no automation
 *   curated  a curated template: its category, its SDK profile (for the link into the wizard) and its content hash
 *   custom   the person will set their own limits in the strategy wizard: a category and a profile, no hash yet
 *   import   a strategy file the SDK accepted on this device: its category and content hash
 *   planned  a category without a template. It can be planned and cannot be activated.
 */
export type DraftStrategy =
  | { choice: "hold" }
  | { choice: "curated"; category: StrategyCategory; profile: string; templateHash: Hash }
  | { choice: "custom"; category: StrategyCategory; profile: string }
  | { choice: "import"; category: StrategyCategory; templateHash: Hash }
  | { choice: "planned"; category: StrategyCategory };

export interface DraftAllocation {
  assetId: string;
  /** Integer basis points. 0 while the person has not given the asset a weight yet. */
  weightBps: number;
  strategy: DraftStrategy;
}

export interface DraftAutomation {
  rebalancingEnabled: boolean;
  checkCadence: CheckCadence;
  maxDriftBps: number;
  rewardCompounding: boolean;
  debtProtection: boolean;
  maxTransactionCostBps: number;
  approvedProtocols: PortfolioConfig["automation"]["approvedProtocols"];
  minLiquidReserveBps: number;
  /** Leverage: its own opt-in and its own acknowledgement of the risk text. */
  leverageOptIn: boolean;
  leverageAck: boolean;
  /** Lending loops: a second, separate opt-in and acknowledgement. */
  loopsOptIn: boolean;
  loopsAck: boolean;
}

export type OperationPreference = PortfolioConfig["management"]["operationIntents"][number];

export interface PortfolioDraft {
  priceRules?: PriceRule[];
  operationPreferences?: OperationPreference[];
  alpha?: ResearchDraft;
  monitoring?: Monitoring;
  version: 1;
  /** The plan's id (the SDK's `id`): lower-case letters, digits and dashes. Made once per draft. */
  id: string;
  name: string;
  displayCurrency: DisplayCurrency;
  /** The catalogue the plan was made in. */
  environment: EnvironmentKey;
  allocations: DraftAllocation[];
  /** The explicit unallocated reserve. 0 = none. */
  reserveBps: number;
  /** What the person plans to put in, in the display currency: "" or a decimal with at most two places. */
  targetAmount: string;
  automation: DraftAutomation;
  management: { method: ManagementMethod; autonomyMode: AutonomyMode };
  funding: FundingRail | null;
  /** Canonical text of the strategy files imported on this device. Public templates: no key, no account. */
  imports: string[];
}

export const DEFAULT_AUTOMATION: DraftAutomation = {
  rebalancingEnabled: false,
  checkCadence: "manual",
  maxDriftBps: 500,
  rewardCompounding: false,
  debtProtection: false,
  maxTransactionCostBps: 100,
  approvedProtocols: [],
  minLiquidReserveBps: 0,
  leverageOptIn: false,
  leverageAck: false,
  loopsOptIn: false,
  loopsAck: false,
};

/** A plan id from any text: `portfolio-<seed in lower-case letters and digits>`. */
export function draftId(seed: string): string {
  const clean = seed.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 40);
  return `portfolio-${clean.length >= 3 ? clean : `${clean}000`.slice(0, 3)}`;
}

export function emptyDraft(environment: EnvironmentKey = "testnet", idSeed = "draft"): PortfolioDraft {
  return { version: 1, id: draftId(idSeed), name: DEFAULT_NAME, displayCurrency: "USD", environment, allocations: [], reserveBps: 0, targetAmount: "", automation: { ...DEFAULT_AUTOMATION, approvedProtocols: [] }, management: { method: "manual", autonomyMode: "read-only" }, funding: null, imports: [] };
}

export const sumBps = (allocations: ReadonlyArray<{ weightBps: number }>): number => allocations.reduce((sum, entry) => sum + entry.weightBps, 0);
/** Basis points not yet given to an asset or to the reserve. Negative: over 100%. */
export const unassignedBps = (draft: Pick<PortfolioDraft, "allocations" | "reserveBps">): number => BPS_TOTAL - sumBps(draft.allocations) - draft.reserveBps;

/** Use the remaining weight first. A full allocation gives the added asset a proportional starting share.
 * Keep the explicit reserve and at least one basis point per asset. An overallocated draft needs a user edit.
 */
export function addDraftAsset(draft: PortfolioDraft, assetId: string): PortfolioDraft {
  const allocations = draft.allocations;
  const count = allocations.length + 1;
  const available = BPS_TOTAL - draft.reserveBps;
  const free = unassignedBps(draft);
  if (count > MAX_ALLOCATIONS || count > available || free < 0 || allocations.some((row) => row.assetId === assetId)) return draft;

  let existing = allocations;
  let weight = free;
  if (free === 0) {
    weight = Math.floor(available / count);
    const remainder = available - weight - allocations.length;
    const shares = splitByWeights(BigInt(remainder), allocations.map((row) => BigInt(Math.max(0, row.weightBps - 1))));
    existing = allocations.map((row, i) => ({ ...row, weightBps: 1 + Number(shares[i]) }));
  }
  return { ...draft, allocations: [...existing, { assetId, weightBps: weight, strategy: { choice: "hold" } }] };
}

/** Why the allocation step is not finished, in the form's own words, or null. The SDK still judges the whole plan. */
export function allocationProblem(draft: Pick<PortfolioDraft, "allocations" | "reserveBps">): string | null {
  if (draft.allocations.length === 0) return "Choose at least one asset.";
  if (draft.allocations.some((entry) => entry.weightBps < 1)) return "Give every chosen asset a weight, or remove it.";
  const left = unassignedBps(draft);
  if (left > 0) return `${percentText(left)}% is not allocated. Allocate it, or keep it as an explicit reserve.`;
  if (left < 0) return `The weights add up to ${percentText(BPS_TOTAL - left)}%. Take ${percentText(-left)}% off.`;
  return null;
}

/** Why the automation step is not finished, or null: each opt-in needs its own acknowledgement. */
export function optInProblem(automation: DraftAutomation): string | null {
  if (automation.leverageOptIn && !automation.leverageAck) return "Confirm that you have read the leverage risk, or switch leverage off.";
  if (automation.loopsOptIn && !automation.loopsAck) return "Confirm that you have read the lending-loop risk, or switch lending loops off.";
  return null;
}

/* ---------- draft → the SDK's format ---------- */

const MODE_ORDER: Record<DraftStrategy["choice"], number> = { hold: 0, planned: 0, curated: 1, import: 2, custom: 3 };
const MODE_OF: Record<DraftStrategy["choice"], StrategyMode> = { hold: "hold", planned: "hold", curated: "curated", import: "import", custom: "custom" };
const categoryOf = (strategy: DraftStrategy): StrategyCategory => (strategy.choice === "hold" ? "hold" : strategy.category);
const templateHashOf = (strategy: DraftStrategy): Hash | null => (strategy.choice === "curated" || strategy.choice === "import" ? strategy.templateHash : null);

/**
 * The candidate the SDK is asked to validate. Not a plan until `validatePortfolioConfig` has returned it.
 * The SDK has one risk acknowledgement for leverage and loops together: it is set only when every opt-in that is
 * switched on has its own acknowledgement. Lending loops reach the plan as the strategy category `lending-loops`.
 */
export function candidateConfig(draft: PortfolioDraft): unknown {
  const a = draft.automation;
  const used = draft.allocations.map((entry) => entry.strategy);
  const mode = used.reduce<DraftStrategy["choice"]>((best, strategy) => (MODE_ORDER[strategy.choice] > MODE_ORDER[best] ? strategy.choice : best), "hold");
  const categories = [...new Set<StrategyCategory>([...used.map(categoryOf), ...(a.loopsOptIn ? (["lending-loops"] as const) : [])])];
  const cents = parseMoney(draft.targetAmount);
  return {
    schema: PORTFOLIO_SCHEMA_VERSION,
    ...(draft.priceRules?.length ? { priceRules: draft.priceRules } : {}),
    ...(draft.alpha ? { alphaAllocation: toAlphaAllocation(draft.alpha) } : {}),
    id: draft.id,
    name: draft.name,
    displayCurrency: draft.displayCurrency,
    allocations: draft.allocations.map((entry) => {
      const hash = templateHashOf(entry.strategy);
      return { assetId: entry.assetId, weightBps: entry.weightBps, strategyCategory: categoryOf(entry.strategy), ...(hash ? { strategyTemplateHash: hash } : {}) };
    }),
    unallocatedReserveBps: draft.reserveBps,
    strategy: { mode: MODE_OF[mode], categories, importedStrategyHashes: [...new Set(used.flatMap((strategy) => (strategy.choice === "import" ? [strategy.templateHash] : [])))] },
    automation: {
      rebalancingEnabled: a.rebalancingEnabled,
      checkCadence: a.checkCadence,
      maxDriftBps: a.maxDriftBps,
      rewardCompounding: a.rewardCompounding,
      debtProtection: a.debtProtection,
      maxTransactionCostBps: a.maxTransactionCostBps,
      approvedProtocols: [...a.approvedProtocols],
      minLiquidReserveBps: a.minLiquidReserveBps,
      leverageOptIn: a.leverageOptIn,
      leverageRiskAcknowledged: (!categories.includes("lending-loops") || a.loopsOptIn) && (!categories.includes("leveraged-trading") || a.leverageOptIn) && (a.leverageOptIn || a.loopsOptIn) && (!a.leverageOptIn || a.leverageAck) && (!a.loopsOptIn || a.loopsAck),
    },
    // Preferences are unsigned. The separate grant flow reviews its own scope, budget and expiry.
    management: {
      method: draft.management.method,
      autonomyMode: draft.management.autonomyMode,
      ...(draft.monitoring ? {
        runtimeChoice: wireRuntimes[draft.monitoring.runtime],
        monitoringSchedule: { mode: draft.monitoring.mode, intervalMinutes: draft.monitoring.intervalMinutes },
      } : {}),
      permissionDurationHours: 0, operationIntents: (draft.operationPreferences ?? []).filter(op => draft.allocations.some(a => a.assetId === op.assetId)),
    },
    funding: draft.funding ? { method: draft.funding, targetAmountDisplay: cents === null ? "0" : moneyText(cents), boundPlan: null } : null,
    activationState: "pending-funding" satisfies ActivationState,
  };
}

export type PlanResult = { ok: true; config: PortfolioConfig; hash: Hash; grantsAuthority: false } | { ok: false; error: string };

/**
 * The draft as a validated plan, or the SDK's own refusal. The candidate goes through `importPortfolioConfig` as
 * text, exactly as a pasted file would: same size cap, same checks, and the same `grantsAuthority: false`.
 */
export function toPortfolioConfig(draft: PortfolioDraft): PlanResult {
  if (draft.targetAmount !== "" && parseMoney(draft.targetAmount) === null) return { ok: false, error: "Enter a valid planned amount or clear it in Assets." };
  try {
    const imported = importPortfolioConfig(JSON.stringify(candidateConfig(draft)));
    return { ok: true, config: imported.config, hash: imported.hash, grantsAuthority: imported.grantsAuthority };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The plan could not be validated" };
  }
}

/* ---------- storage text of a draft ---------- */

const CHOICES = ["hold", "curated", "custom", "import", "planned"];
const CADENCES: ReadonlyArray<string> = ["manual", "daily", "weekly", "monthly"];
const METHODS: ReadonlyArray<string> = ["hosted-ai", "byo-ai", "rule-based", "manual"];
const AUTONOMY: ReadonlyArray<string> = PORTFOLIO_CAPABILITIES.autonomyModes.map((mode) => mode.id);
const RAILS: ReadonlyArray<string> = ["wallet", "crypto-transfer", "bridge-sepa"];
const PROTOCOLS: ReadonlyArray<string> = ["uniswap-v3-xlayer", "spark-spusdc-xlayer", "peridot-v1-testnet"];
const CATEGORIES: ReadonlyArray<string> = ["hold", "bounded-swap", "vault-allocation", "lending", "yield-farming", "auto-compounding", "lending-loops", "concentrated-liquidity", "leveraged-trading", "custom-composition"];
export const DRAFT_TEXT_LIMIT = 131_072;

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Rec) : null);
const int = (value: unknown, min: number, max: number, fallback: number): number => (typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : fallback);
const bool = (value: unknown): boolean => value === true;

function readStrategy(value: unknown): DraftStrategy {
  const strategy = rec(value);
  if (!strategy || typeof strategy.choice !== "string" || !CHOICES.includes(strategy.choice) || strategy.choice === "hold") return { choice: "hold" };
  const category = typeof strategy.category === "string" && CATEGORIES.includes(strategy.category) && strategy.category !== "hold" ? (strategy.category as StrategyCategory) : null;
  if (!category) return { choice: "hold" };
  const hash = typeof strategy.templateHash === "string" && HASH.test(strategy.templateHash) ? (strategy.templateHash as Hash) : null;
  const profile = typeof strategy.profile === "string" && /^[a-z0-9-]{1,48}$/.test(strategy.profile) ? strategy.profile : null;
  if (strategy.choice === "curated") return hash && profile ? { choice: "curated", category, profile, templateHash: hash } : { choice: "hold" };
  if (strategy.choice === "custom") return profile ? { choice: "custom", category, profile } : { choice: "hold" };
  if (strategy.choice === "import") return hash ? { choice: "import", category, templateHash: hash } : { choice: "hold" };
  return { choice: "planned", category };
}

// A draft may have incomplete allocations. Validate just the user-entered name against the
// SDK's safe-name rules using a valid hold plan, independently of those unfinished controls.
const nameCheckDraft = emptyDraft("testnet");
nameCheckDraft.allocations = [{ assetId: PORTFOLIO_CAPABILITIES.assets[0]!.id, weightBps: BPS_TOTAL, strategy: { choice: "hold" } }];
const nameCheckConfig = validatePortfolioConfig(candidateConfig(nameCheckDraft));
function storedName(name: unknown): string {
  if (typeof name !== "string" || /^[0-9a-f]{64}$/i.test(name.trim())) return DEFAULT_NAME;
  try {
    return validatePortfolioConfig({ ...nameCheckConfig, name: name.trim() }).name;
  } catch {
    return DEFAULT_NAME;
  }
}

function storedPreferences(value: unknown, assetIds: readonly string[]): OperationPreference[] {
  if (!Array.isArray(value) || value.length > 10) return [];
  return value.flatMap((raw): OperationPreference[] => {
    const row = rec(raw);
    if (!row || !["SWAP", "VAULT_DEPOSIT", "VAULT_REDEEM", "AUTO_REPAY"].includes(String(row.operation)) ||
        typeof row.assetId !== "string" || !assetIds.includes(row.assetId) ||
        typeof row.maxPerCallDisplay !== "string" || typeof row.cumulativeLimitDisplay !== "string") return [];
    const amount = parseMoney(row.maxPerCallDisplay), total = parseMoney(row.cumulativeLimitDisplay);
    if (!amount || !total || amount > total) return [];
    return [{operation:row.operation as OperationPreference["operation"], assetId:row.assetId,
      maxPerCallDisplay:row.maxPerCallDisplay, cumulativeLimitDisplay:row.cumulativeLimitDisplay}];
  });
}

/** Text for the device's storage. Written from the draft's own fields; nothing else an object carries is written. */
export function serialiseDraft(draft: PortfolioDraft): string {
  const a = draft.automation;
  const clean: PortfolioDraft = {
    version: 1,
    id: draft.id,
    ...(draft.priceRules?.length ? { priceRules: validatePriceRules(draft.priceRules, draft.allocations.map(a => a.assetId)) } : {}),
    ...(draft.operationPreferences?.length ? { operationPreferences: storedPreferences(draft.operationPreferences,draft.allocations.map(a=>a.assetId)) } : {}),
    name: storedName(draft.name),
    ...(draft.alpha ? { alpha: restoreAlpha(draft.alpha) } : {}),
    ...(draft.monitoring ? { monitoring: restoreMonitoring(draft.monitoring) } : {}),
    displayCurrency: draft.displayCurrency,
    environment: draft.environment,
    allocations: draft.allocations.map((entry) => ({ assetId: entry.assetId, weightBps: entry.weightBps, strategy: readStrategy(entry.strategy) })),
    reserveBps: draft.reserveBps,
    targetAmount: parseMoney(draft.targetAmount) === null ? "" : draft.targetAmount,
    automation: { rebalancingEnabled: a.rebalancingEnabled, checkCadence: a.checkCadence, maxDriftBps: a.maxDriftBps, rewardCompounding: a.rewardCompounding, debtProtection: a.debtProtection, maxTransactionCostBps: a.maxTransactionCostBps, approvedProtocols: [...a.approvedProtocols], minLiquidReserveBps: a.minLiquidReserveBps, leverageOptIn: a.leverageOptIn, leverageAck: a.leverageAck, loopsOptIn: a.loopsOptIn, loopsAck: a.loopsAck },
    management: { method: draft.management.method, autonomyMode: draft.management.autonomyMode },
    funding: draft.funding,
    imports: [...draft.imports],
  };
  return JSON.stringify(clean);
}

/**
 * Reads a stored draft. Lenient about completeness (a draft is unfinished by nature) and strict about everything
 * else: each field is taken only if it has the expected type and range, unknown assets and repeated assets are
 * dropped, and a field the draft does not have is never carried. Anything unreadable gives null, and the Builder
 * starts empty.
 */
export function readDraft(text: string, knownAssetIds: ReadonlyArray<string>): PortfolioDraft | null {
  if (typeof text !== "string" || text.length > DRAFT_TEXT_LIMIT) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const root = rec(parsed);
  if (!root || root.version !== 1) return null;
  const base = emptyDraft(root.environment === "mainnet" ? "mainnet" : "testnet");
  const seen = new Set<string>();
  const allocations: DraftAllocation[] = [];
  for (const entry of Array.isArray(root.allocations) ? root.allocations.slice(0, MAX_ALLOCATIONS) : []) {
    const row = rec(entry);
    if (!row || typeof row.assetId !== "string" || !knownAssetIds.includes(row.assetId) || seen.has(row.assetId)) continue;
    seen.add(row.assetId);
    allocations.push({ assetId: row.assetId, weightBps: int(row.weightBps, 0, BPS_TOTAL, 0), strategy: readStrategy(row.strategy) });
  }
  let priceRules: PriceRule[];
  try { priceRules = validatePriceRules(root.priceRules === undefined ? [] : root.priceRules, [...seen]); }
  catch { return null; }
  const a = rec(root.automation) ?? {};
  const management = rec(root.management) ?? {};
  return {
    version: 1,
    id: typeof root.id === "string" && /^[a-z0-9][a-z0-9-]{2,63}$/.test(root.id) ? root.id : base.id,
    name: storedName(root.name),
    ...(priceRules.length ? { priceRules } : {}),
    ...(root.operationPreferences ? {operationPreferences: storedPreferences(root.operationPreferences,allocations.map(a=>a.assetId))} : {}),
    ...(root.alpha ? { alpha: restoreAlpha(root.alpha) } : {}),
    ...(root.monitoring ? { monitoring: restoreMonitoring(root.monitoring) } : {}),
    displayCurrency: root.displayCurrency === "EUR" ? "EUR" : "USD",
    environment: base.environment,
    allocations,
    reserveBps: int(root.reserveBps, 0, BPS_TOTAL - 1, 0),
    targetAmount: typeof root.targetAmount === "string" && parseMoney(root.targetAmount) !== null ? root.targetAmount : "",
    automation: {
      rebalancingEnabled: bool(a.rebalancingEnabled),
      checkCadence: typeof a.checkCadence === "string" && CADENCES.includes(a.checkCadence) ? (a.checkCadence as CheckCadence) : "manual",
      maxDriftBps: int(a.maxDriftBps, 50, 5000, DEFAULT_AUTOMATION.maxDriftBps),
      rewardCompounding: bool(a.rewardCompounding),
      debtProtection: bool(a.debtProtection),
      maxTransactionCostBps: int(a.maxTransactionCostBps, 1, 500, DEFAULT_AUTOMATION.maxTransactionCostBps),
      approvedProtocols: (Array.isArray(a.approvedProtocols) ? [...new Set(a.approvedProtocols.filter((id: unknown): id is string => typeof id === "string" && PROTOCOLS.includes(id)))] : []) as DraftAutomation["approvedProtocols"],
      minLiquidReserveBps: int(a.minLiquidReserveBps, 0, BPS_TOTAL, 0),
      leverageOptIn: bool(a.leverageOptIn),
      leverageAck: bool(a.leverageOptIn) && bool(a.leverageAck),
      loopsOptIn: bool(a.loopsOptIn),
      loopsAck: bool(a.loopsOptIn) && bool(a.loopsAck),
    },
    management: {
      method: typeof management.method === "string" && METHODS.includes(management.method) ? (management.method as ManagementMethod) : "manual",
      autonomyMode: typeof management.autonomyMode === "string" && AUTONOMY.includes(management.autonomyMode) ? (management.autonomyMode as AutonomyMode) : "read-only",
    },
    funding: typeof root.funding === "string" && RAILS.includes(root.funding) ? (root.funding as FundingRail) : null,
    imports: Array.isArray(root.imports) ? root.imports.filter((entry: unknown): entry is string => typeof entry === "string" && entry.length <= 8192).slice(0, 10) : [],
  };
}

/* ---------- funding: holdings to target weights ---------- */

export interface Holding {
  assetId: string;
  /** What is held, in cents of the display currency. Null: this app has no price for it. */
  valueCents: bigint | null;
}

export type WalletFunding =
  | { ok: false; reason: "unpriced"; assetIds: string[]; message: string }
  | { ok: false; reason: "invalid"; message: string }
  | { ok: true; rows: FundingDeltaItem[]; totalCents: bigint; reserveCents: bigint; outside: Holding[] };

/**
 * The SDK's `planWalletFundingDelta`, with the two things a page must decide before calling it:
 *   - a holding of a plan asset that has no price makes the whole computation unavailable (nothing is estimated);
 *   - holdings of assets outside the plan are listed in `outside`. They are not counted and never sold.
 * The SDK keeps an asset that is on target ("keep"), reduces one above target by its excess only and tops one below
 * target up by its shortfall only. What is left of the total after the floored targets is the reserve.
 */
export function walletFunding(config: PortfolioConfig, holdings: ReadonlyArray<Holding>, depositCents: bigint = 0n): WalletFunding {
  const planned = new Set(config.allocations.map((entry) => entry.assetId));
  const values: Record<string, bigint> = {};
  const unpriced = new Set<string>();
  const outside: Holding[] = [];
  for (const holding of holdings) {
    if (!planned.has(holding.assetId)) outside.push({ assetId: holding.assetId, valueCents: holding.valueCents });
    else if (holding.valueCents === null) unpriced.add(holding.assetId);
    else values[holding.assetId] = (values[holding.assetId] ?? 0n) + holding.valueCents;
  }
  if (unpriced.size > 0) return { ok: false, reason: "unpriced", assetIds: [...unpriced], message: "A holding of the plan has no price in this app, so the amounts cannot be computed. Nothing is estimated." };
  try {
    const rows = planWalletFundingDelta(config, values, depositCents);
    const totalCents = rows.reduce((sum, row) => sum + row.currentValueCents, 0n) + depositCents;
    return { ok: true, rows, totalCents, reserveCents: totalCents - rows.reduce((sum, row) => sum + row.targetValueCents, 0n), outside };
  } catch (error) {
    return { ok: false, reason: "invalid", message: error instanceof Error ? error.message : "The funding plan could not be computed" };
  }
}

/* ---------- exact splits ---------- */

/**
 * Splits `total` by integer weights with the largest-remainder method: every part is floored, and the units left
 * over go one each to the largest fractional remainders (earlier entries first on a tie). The parts add up to
 * `total` exactly. All weights zero: all parts zero.
 */
export function splitByWeights(total: bigint, weights: ReadonlyArray<bigint>): bigint[] {
  if (total < 0n || weights.some((weight) => weight < 0n)) throw new RangeError("splitByWeights takes non-negative values");
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0n);
  if (weightSum === 0n) return weights.map(() => 0n);
  const parts = weights.map((weight) => (total * weight) / weightSum);
  const remainders = weights.map((weight, index) => ({ index, remainder: (total * weight) % weightSum }));
  let left = total - parts.reduce((sum, part) => sum + part, 0n);
  remainders.sort((a, b) => (a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1));
  for (const { index } of remainders) {
    if (left === 0n) break;
    parts[index] = parts[index]! + 1n;
    left -= 1n;
  }
  return parts;
}

/** Display the actual shares of the entered budget, even in unfinished and overallocated drafts. */
export function budgetPortions(total: bigint, allocations: DraftAllocation[], reserveBps: number): bigint[] {
  const weights = [...allocations.map((entry) => BigInt(entry.weightBps)), BigInt(reserveBps)];
  const assigned = weights.reduce((sum, weight) => sum + weight, 0n);
  const committed = total * assigned / BigInt(BPS_TOTAL);
  return splitByWeights(committed, weights);
}

/** Weights in basis points from amounts (any one unit), summing to exactly 10 000. All zero: all zero. */
export const bpsFromAmounts = (amounts: ReadonlyArray<bigint>): number[] => splitByWeights(BigInt(BPS_TOTAL), amounts).map(Number);

/** `count` equal weights that add up to `totalBps` exactly (the first entries carry the remainder). */
export function evenBps(count: number, totalBps: number = BPS_TOTAL): number[] {
  if (!Number.isInteger(count) || count <= 0) return [];
  return splitByWeights(BigInt(totalBps), Array.from({ length: count }, () => 1n)).map(Number);
}

/* ---------- percent and money text ---------- */

/** "12.5" → 1250. At most two decimals, 0 to 100. Anything else is null: nothing is rounded. */
export function parsePercent(text: string): number | null {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const bps = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return bps <= BPS_TOTAL ? bps : null;
}

/** 1250 → "12.5", 3333 → "33.33", 5000 → "50". Built from the digits. */
export function percentText(bps: number): string {
  const sign = bps < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(bps));
  const fraction = String(abs % 100).padStart(2, "0").replace(/0+$/, "");
  return `${sign}${Math.trunc(abs / 100)}${fraction ? `.${fraction}` : ""}`;
}

/** "1250.5" → 125050n cents. At most two decimals and 15 whole digits; anything else is null. */
export function parseMoney(text: string): bigint | null {
  const match = /^(\d{1,15})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  return BigInt(match[1]!) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
}

/** 125050n → "1250.50": the SDK's `targetAmountDisplay` form. */
export function moneyText(cents: bigint): string {
  if (cents < 0n) throw new RangeError("moneyText takes a non-negative value");
  return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}

const CURRENCY_SIGN: Record<DisplayCurrency, string> = { USD: "$", EUR: "€" };
/** 125050n → "$1,250.50". Grouped by hand, so no float and no locale is involved. */
export function formatMoney(cents: bigint, currency: DisplayCurrency): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "−" : ""}${CURRENCY_SIGN[currency]}${whole}.${String(abs % 100n).padStart(2, "0")}`;
}

/** A USD value at 18 decimals (the app's price convention) in whole cents, rounded down. */
export const usdE18ToCents = (valueE18: bigint): bigint => valueE18 / 10n ** 16n;
