/**
 * The Portfolio Builder's view of the capability matrix. A THIN ADAPTER over the contracts team's authoritative
 * data (packages/strategy-sdk/portfolio-capabilities.json, read through the SDK's own export): this file derives no
 * status of its own.
 *
 * What the matrix decides: for every asset, strategy mode and category, automation control, management method,
 * autonomy mode and funding rail, one of four statuses, and per status whether it can be planned and whether the
 * PUBLIC may execute it (`statusDefinitions.canExecutePublic`).
 *
 * What this file adds, and only this:
 *   1. The status that applies in one environment. An item can carry `testnetStatus` / `mainnetStatus` next to
 *      `status`; a testnet-only status never applies on mainnet.
 *   2. The app's own rule on top, which can only ever make things stricter: on mainnet (196) nothing is publicly
 *      executable in this app, whatever the data says, and something is "activatable" only where the matrix allows
 *      public execution AND an existing page of this app does it (the hand-off table below). The Builder links to
 *      that page; it never builds or sends a transaction itself.
 *   3. Three things the matrix does not carry yet (requested from the contracts team): the address of each testnet
 *      token (bound here to the testnet manifests this build validated), a price source per asset, and the hand-off
 *      target per capability.
 *   4. Plain wording. The matrix text is written for engineers; it is kept verbatim in `sdkText` for a collapsed
 *      technical disclosure, and the visible sentence is this file's.
 *
 * No mainnet address and no circuit id is written here. Addresses come out of the matrix and the parsed manifests.
 * Pure: `buildCapabilities` is a function of the matrix and an injected context, so tests pass altered copies.
 */
import { type CapabilityStatus, PORTFOLIO_CAPABILITIES } from "../../../../../packages/strategy-sdk/portfolio.ts";
import { RUNTIME } from "../../services/runtime.ts";
import { FAUCET_URL } from "../chains.ts";
import { connectVerified } from "../connect.ts";
import { OKX_SWITCHES } from "../okx-switches.ts";
import { CURATED, templateAvailability } from "../strategy.ts";
import { STRATEGY_CONTEXT, VAULT_UI_ON } from "../strategy-context.ts";
import type { EnvironmentKey } from "./plan.ts";

export type { CapabilityStatus, EnvironmentKey };
export const ENVIRONMENT_CHAIN_ID = { testnet: 1952, mainnet: 196 } as const;
export const environmentOf = (chainId: number): EnvironmentKey => (chainId === ENVIRONMENT_CHAIN_ID.mainnet ? "mainnet" : "testnet");

/* ---------- the matrix, as far as this app reads it ---------- */

interface SdkStatusDefinition {
  label: string;
  canPlan: boolean;
  canExecutePublic: boolean;
  canExecuteFounderPilot: boolean;
  description: string;
}
interface SdkItem {
  id: string;
  label: string;
  status: string;
  testnetStatus?: string;
  mainnetStatus?: string;
  description?: string;
  docsAnchor?: string;
}
interface SdkAsset {
  id: string;
  symbol: string;
  name: string;
  category: string;
  secondaryCategories?: string[];
  assetClass: string;
  chainId: number | null;
  network: string;
  address: string | null;
  decimals: number;
  status: string;
  underlyingAccount: string | null;
  disclosure: string;
  docsAnchor: string;
}
/** The fields of `peridot.portfolio-capabilities/v1` the Builder uses. Swap the data, keep this shape. */
export interface CapabilityMatrix {
  schema: string;
  updatedAt: string;
  mainnetClosedPilotNotice: string;
  testnetDemoNotice: string;
  statusDefinitions: Record<string, SdkStatusDefinition>;
  assetCategories: Array<{ id: string; label: string; docsAnchor: string }>;
  assets: SdkAsset[];
  strategyModes: SdkItem[];
  strategyCategories: Array<SdkItem & { requiresExplicitOptIn: boolean; sdkTemplate: string | null }>;
  automationControls: Record<string, { status: string; mainnetStatus?: string; testnetStatus?: string; note: string; requiresExplicitOptIn?: boolean }>;
  managementMethods: Array<SdkItem & { embedsMcpOnboarding: boolean; continuousMonitoringActive: boolean }>;
  autonomyModes: Array<SdkItem & { requiresOnChainGrant: boolean }>;
  fundingRails: SdkItem[];
  activationStates: Array<{ id: string; label: string; terminal: boolean }>;
  docsSections: Array<{ slug: string; title: string }>;
}

/* ---------- what this app adds (injected) ---------- */

type Address = `0x${string}`;
/** The existing flows the Builder hands off to. */
export type HandoffId = "account" | "supply" | "strategy" | "strategy-import" | "discover" | "connect" | "trade";
export interface Handoff {
  id: HandoffId;
  href: string;
  label: string;
  /** What the person does there, in one sentence. */
  what: string;
}
export type PriceSource = "testnet-mock-price" | "okx-indicative-quote";

export interface AppContext {
  /** Matrix asset id → the token's address in the testnet manifests this build validated. Null: not in this build. */
  testnetTokens: Record<string, Address | null>;
  /** Does the build read the testnet lending market (and with it its mock price feed)? */
  lending: boolean;
  /** Is Sentinel v2 on testnet open for owner transactions in this app (the manifest's own switch)? */
  v2: boolean;
  /** Is the testnet vault offered in this build? */
  vault: boolean;
  /** Is the Connect run in this build the verified one? */
  connect: boolean;
  /** SDK strategy profile → may this build's wizard sign its adoption? */
  signable: Record<string, boolean>;
  /** The committed switch of the indicative WOKB/USDC mainnet quote. */
  okxQuote: boolean;
}

/* ---------- the view ---------- */

export interface ItemView {
  id: string;
  label: string;
  /** The status that applies in this environment. */
  status: CapabilityStatus;
  statusLabel: string;
  canPlan: boolean;
  /** The matrix allows the public to execute it in this environment. Always false on mainnet. */
  canExecutePublic: boolean;
  /** `canExecutePublic` and an existing page of this app does it. The only thing the Builder offers to activate. */
  activatable: boolean;
  /** One short plain sentence: why it has this status. */
  reason: string;
  /** The matrix's own text, verbatim. For a collapsed technical disclosure only. */
  sdkText: string | null;
  /** `/docs/<slug>` */
  docsHref: string | null;
  handoff: Handoff | null;
}
export interface AssetView extends ItemView {
  symbol: string;
  name: string;
  /** Primary category first. */
  categories: string[];
  assetClass: string;
  /** What kind of thing it is, where that needs saying (fiat is not a stablecoin, a tokenized security is not a share). */
  classNote: string | null;
  chainId: number | null;
  network: string;
  /** For a testnet token: its address in this build's manifests. Otherwise the matrix's. */
  address: Address | null;
  decimals: number;
  underlyingAccount: string | null;
  /** A price this app really reads for it in this environment. Null: percentages only. */
  priceSource: PriceSource | null;
}
export interface CategoryView extends ItemView {
  sdkTemplate: string | null;
  requiresExplicitOptIn: boolean;
}
export interface MethodView extends ItemView {
  embedsMcpOnboarding: boolean;
  continuousMonitoringActive: boolean;
}
export interface AutonomyView extends ItemView {
  requiresOnChainGrant: boolean;
}
export interface EnvironmentView {
  environment: EnvironmentKey;
  chainId: 1952 | 196;
  /** The catalogue of this environment. Testnet tokens are not listed on mainnet. */
  assets: AssetView[];
  strategyModes: ItemView[];
  strategyCategories: CategoryView[];
  automation: ItemView[];
  management: MethodView[];
  autonomy: AutonomyView[];
  funding: ItemView[];
}
export interface Capabilities {
  schema: string;
  updatedAt: string;
  categories: Array<{ id: string; label: string; docsHref: string }>;
  activationStates: Array<{ id: string; label: string }>;
  docs: Array<{ slug: string; title: string; href: string }>;
  /** The matrix's two standing notices, verbatim. For a collapsed technical disclosure only. */
  sdkNotice: Record<EnvironmentKey, string>;
  testnet: EnvironmentView;
  mainnet: EnvironmentView;
}

/* ---------- wording ---------- */

export const STATUS_LABEL: Record<CapabilityStatus, string> = {
  "executable-testnet-demo": "Available on testnet",
  "executable-mainnet-closed-pilot": "Mainnet closed pilot",
  "read-only": "Read-only",
  planned: "Planned",
};
const STATUS_REASON: Record<CapabilityStatus, string> = {
  "executable-testnet-demo": "Works on X Layer testnet with test tokens.",
  "executable-mainnet-closed-pilot": "Runs on mainnet for the founder pilot only. You can plan it; visitors cannot execute it.",
  "read-only": "This app reads it and cannot act on it.",
  planned: "Not built yet. It can be planned only.",
};
const ASSET_REASON: Record<CapabilityStatus, string> = {
  "executable-testnet-demo": "A test token on X Layer testnet. It has no value.",
  "executable-mainnet-closed-pilot": "On mainnet it runs for the founder pilot only. You can plan it; you cannot execute it.",
  "read-only": "Your wallet balance can be read. Nothing can be executed.",
  planned: "Not supported yet. It can be planned only.",
};
const CLASS_NOTE: Record<string, string> = {
  fiat: "Fiat currency: money at a bank, not a stablecoin.",
  stablecoin: "A stablecoin: a token that aims at one US dollar. It is not money at a bank.",
  "tokenized-security": "A token that tracks a share or a fund. It is not the share itself: no vote and no shareholder rights unless the issuer grants them.",
  rwa: "A token that tracks a real-world asset. It depends on its issuer and on who may hold it.",
  "erc4626-vault-share": "A share of a savings vault, not the underlying coin.",
};
/** Plain names. An id that is not listed keeps the matrix's label. */
const LABEL: Record<string, string> = {
  "mode:hold": "Hold without automation",
  "mode:curated": "Pick from Discover",
  "mode:import": "Import a strategy file",
  "mode:custom": "Create a custom strategy",
  "category:bounded-swap": "Bounded swap",
  "category:vault-allocation": "Vault allocation",
  "category:lending": "Lending and debt protection",
  "category:yield-farming": "Yield farming",
  "category:auto-compounding": "Auto-compounding",
  "category:lending-loops": "Lending loops",
  "category:concentrated-liquidity": "Concentrated liquidity",
  "category:leveraged-trading": "Leveraged trading",
  "category:custom-composition": "Custom strategy composition",
  "control:rebalancing": "Portfolio rebalancing",
  "control:rewardCompounding": "Reward compounding",
  "control:debtProtection": "Debt protection",
  "control:maxTransactionCostBps": "Maximum transaction costs",
  "control:approvedProtocols": "Approved protocols",
  "control:minLiquidReserveBps": "Minimum liquid reserve",
  "control:leveragePermissions": "Leverage",
  "method:hosted-ai": "Hosted Sentinel AI",
  "method:byo-ai": "Bring your own AI",
  "method:rule-based": "Rule-based",
  "method:manual": "Manual",
  "autonomy:read-only": "Read and recommend",
  "autonomy:approval-required": "Ask for my approval",
  "autonomy:bounded-independent": "Act within my limits",
  "rail:wallet": "Assets in your wallet",
  "rail:crypto-transfer": "Crypto transfer",
  "rail:bridge-sepa": "Bank transfer",
};
/** Plain reasons where the status sentence is not enough. Keyed by capability and, where it differs, by status. */
const REASON: Record<string, Partial<Record<CapabilityStatus, string>>> = {
  "mode:hold": { "executable-testnet-demo": "Nothing to authorise. You fund and hold through the existing flows." },
  "mode:curated": { "executable-testnet-demo": "Read a strategy on Discover, then review and sign it in the strategy wizard." },
  "mode:import": { "executable-testnet-demo": "The file is checked here. To adopt it you import it in the strategy wizard, review and sign." },
  "mode:custom": { "executable-testnet-demo": "Set your own limits on a template in the strategy wizard, then review and sign." },
  "category:bounded-swap": { "executable-testnet-demo": "One swap route, a budget per swap and in total, and an expiry. The contract enforces them." },
  "category:lending": { "executable-testnet-demo": "A repay-only grant and a loan-to-value trigger on a lending account. The contract enforces them." },
  "category:vault-allocation": { "executable-testnet-demo": "No strategy does this for you yet. You can deposit into the test vault yourself on Trade." },
  "category:lending-loops": { planned: "Not built. Borrowing against a deposit to deposit again multiplies gains and losses." },
  "category:leveraged-trading": { planned: "Not built. Trading with borrowed funds can lose more than you put in." },
  "control:rebalancing": { planned: "Not built. Nothing rebalances a portfolio today. When it exists it will act only on real drift, cost and liquidity." },
  "control:rewardCompounding": { planned: "Not built. No strategy reinvests rewards." },
  "control:debtProtection": { "executable-testnet-demo": "Enforced by the contract once you sign it. An operator still has to run it; it is not watched for you." },
  "control:minLiquidReserveBps": { planned: "Recorded in the plan. Nothing enforces it yet." },
  "control:leveragePermissions": { planned: "Not built. No strategy uses leverage." },
  "method:hosted-ai": { planned: "Not built. Peridot runs no AI for you." },
  "method:byo-ai": { "executable-testnet-demo": "Your own AI client acts through Sentinel Connect, inside a grant you sign. It works only while you run it." },
  "method:rule-based": { "executable-testnet-demo": "A rule the contract checks, run by an operator you choose, inside a grant you sign." },
  "method:manual": { "executable-testnet-demo": "You sign every transaction yourself. Nobody else can act." },
  "rail:wallet": { "executable-testnet-demo": "Testnet funding: you supply test tokens from your wallet through the existing flows." },
  "rail:crypto-transfer": { "executable-testnet-demo": "This app shows no address that receives a transfer for a plan, so it stays a plan here." },
  "rail:bridge-sepa": { planned: "Planned · not enabled." },
};

const HANDOFFS: Record<HandoffId, Omit<Handoff, "id">> = {
  account: { href: "/portfolio#accounts", label: "Create a Sentinel account", what: "Portfolio, Accounts: you sign the account creation there." },
  supply: { href: "/markets?view=earn", label: "Fund through Earn", what: "Earn and the market page: you approve and supply there." },
  strategy: { href: "/strategies?create=1", label: "Open the strategy wizard", what: "Strategies, Create strategy: its last step, Review and authorise, shows the exact operation, budget and expiry before you sign." },
  "strategy-import": { href: "/strategies?create=1&step=import", label: "Import in the strategy wizard", what: "Strategies, Import: the file is checked again there, then reviewed and signed." },
  discover: { href: "/discover", label: "Open Discover", what: "Discover: read a strategy, then adopt it in the strategy wizard." },
  connect: { href: "/connect", label: "Open Connect", what: "Connect: set up your own AI client. It can act only inside a grant you sign." },
  trade: { href: "/trade", label: "Open Trade", what: "Trade: the testnet swap and vault, with their limits." },
};
export const handoff = (id: HandoffId, template?: string): Handoff => ({ id, ...HANDOFFS[id], ...(template ? { href: `/strategies?create=1&template=${encodeURIComponent(template)}` } : {}) });

/* ---------- build ---------- */

const STATUSES: ReadonlyArray<string> = ["executable-mainnet-closed-pilot", "executable-testnet-demo", "read-only", "planned"];
/** An unknown status is treated as planned: nothing is offered on a word this app does not know. */
const asStatus = (value: string | undefined): CapabilityStatus | null => (value !== undefined && STATUSES.includes(value) ? (value as CapabilityStatus) : null);

/** The status of an item in one environment. A testnet-only status never applies on mainnet. */
export function statusIn(item: { status: string; testnetStatus?: string; mainnetStatus?: string }, environment: EnvironmentKey): CapabilityStatus {
  const base = asStatus(item.status) ?? "planned";
  if (environment === "testnet") return asStatus(item.testnetStatus) ?? base;
  const mainnet = asStatus(item.mainnetStatus) ?? base;
  return mainnet === "executable-testnet-demo" ? "planned" : mainnet;
}

export function buildCapabilities(matrix: CapabilityMatrix, context: AppContext): Capabilities {
  const slugs = new Set(matrix.docsSections.map((section) => section.slug));
  const docsHref = (anchor: string | undefined): string | null => (anchor && slugs.has(anchor) ? `/docs/${anchor}` : null);
  const signable = (profile: string | null): boolean => profile !== null && context.signable[profile] === true;

  const view = (environment: EnvironmentKey): EnvironmentView => {
    const testnet = environment === "testnet";
    /** The one place the three rules meet: the matrix's permission, the environment, and an existing flow. */
    const item = (key: string, sdkLabel: string, status: CapabilityStatus, sdkText: string | null, anchor: string | undefined, flow: Handoff | null, fallback: Record<CapabilityStatus, string> = STATUS_REASON): ItemView => {
      const definition = matrix.statusDefinitions[status];
      const canExecutePublic = testnet && definition?.canExecutePublic === true;
      const offered = canExecutePublic ? flow : null;
      return {
        id: key.slice(key.indexOf(":") + 1),
        label: LABEL[key] ?? sdkLabel,
        status,
        statusLabel: STATUS_LABEL[status],
        canPlan: definition?.canPlan === true,
        canExecutePublic,
        activatable: offered !== null,
        reason: canExecutePublic && flow === null ? (REASON[key]?.[status] ?? "The matrix lists it for testnet, but no page of this app does it yet.") : (REASON[key]?.[status] ?? fallback[status]),
        sdkText,
        docsHref: docsHref(anchor),
        handoff: offered,
      };
    };

    const assets: AssetView[] = matrix.assets
      .filter((asset) => testnet || (asset.chainId !== ENVIRONMENT_CHAIN_ID.testnet && asset.assetClass !== "testnet-mock"))
      .map((asset) => {
        const onThisChain = asset.chainId === ENVIRONMENT_CHAIN_ID[environment];
        // An asset has one status, on its own network. Elsewhere it is what it is there, and never executable here.
        const status = asStatus(asset.status) ?? "planned";
        const bound = asset.assetClass === "testnet-mock" ? (context.testnetTokens[asset.id] ?? null) : null;
        const flow: Handoff | null = !onThisChain || bound === null ? null : asset.underlyingAccount === "SentinelV1Testnet" ? (context.lending ? handoff("supply") : null) : asset.underlyingAccount === "SentinelV2Testnet" ? (context.v2 ? handoff("trade") : null) : null;
        const base = item(`asset:${asset.id}`, asset.name, status, asset.disclosure, asset.docsAnchor, flow, ASSET_REASON);
        const activatable = base.activatable && onThisChain;
        const priceSource: PriceSource | null = testnet ? (asset.underlyingAccount === "SentinelV1Testnet" && bound !== null && context.lending ? "testnet-mock-price" : null) : onThisChain && context.okxQuote && (asset.symbol === "WOKB" || asset.symbol === "USDC") ? "okx-indicative-quote" : null;
        return {
          ...base,
          id: asset.id,
          canExecutePublic: base.canExecutePublic && onThisChain,
          activatable,
          handoff: activatable ? base.handoff : null,
          reason: base.canExecutePublic && onThisChain && !activatable ? "A test token on X Layer testnet. This build has no flow for it." : ASSET_REASON[status],
          // The status chip already says "Planned": the name does not repeat it.
          label: asset.name.replace(/\s*\([^)]*Planned[^)]*\)\s*$/i, ""),
          symbol: asset.symbol,
          name: asset.name,
          categories: [asset.category, ...(asset.secondaryCategories ?? [])],
          assetClass: asset.assetClass,
          classNote: CLASS_NOTE[asset.assetClass] ?? null,
          chainId: asset.chainId,
          network: asset.network,
          address: asset.assetClass === "testnet-mock" ? bound : /^0x[0-9a-fA-F]{40}$/.test(asset.address ?? "") ? (asset.address as Address) : null,
          decimals: asset.decimals,
          underlyingAccount: asset.underlyingAccount,
          priceSource,
        };
      });

    const template = (profile: string | null): Handoff | null => (signable(profile) ? handoff("strategy", profile!) : null);
    const anySignable = Object.values(context.signable).some(Boolean);
    const modeFlow: Record<string, Handoff | null> = { hold: context.lending ? handoff("supply") : context.v2 ? handoff("trade") : null, curated: anySignable ? handoff("discover") : null, import: anySignable ? handoff("strategy-import") : null, custom: anySignable ? handoff("strategy") : null };
    const methodFlow: Record<string, Handoff | null> = { "byo-ai": context.connect ? handoff("connect") : null, "rule-based": template("debt-protection-v1"), manual: context.lending ? handoff("supply") : context.v2 ? handoff("trade") : null };
    const railFlow: Record<string, Handoff | null> = { wallet: context.lending ? handoff("supply") : context.v2 ? handoff("trade") : null };
    const controlFlow: Record<string, Handoff | null> = { debtProtection: template("debt-protection-v1") };

    return {
      environment,
      chainId: ENVIRONMENT_CHAIN_ID[environment],
      assets,
      strategyModes: matrix.strategyModes.map((mode) => item(`mode:${mode.id}`, mode.label, statusIn(mode, environment), null, mode.docsAnchor, modeFlow[mode.id] ?? null)),
      strategyCategories: matrix.strategyCategories.map((category) => ({
        ...item(`category:${category.id}`, category.label, statusIn(category, environment), null, category.docsAnchor, category.sdkTemplate ? template(category.sdkTemplate) : category.id === "vault-allocation" && context.vault ? handoff("trade") : null),
        sdkTemplate: category.sdkTemplate,
        requiresExplicitOptIn: category.requiresExplicitOptIn === true,
      })),
      automation: Object.entries(matrix.automationControls).map(([id, control]) => item(`control:${id}`, id, statusIn(control, environment), control.note, "automation", controlFlow[id] ?? null)),
      management: matrix.managementMethods.map((method) => ({
        ...item(`method:${method.id}`, method.label, statusIn(method, environment), method.description ?? null, method.docsAnchor, methodFlow[method.id] ?? null),
        embedsMcpOnboarding: method.embedsMcpOnboarding === true,
        continuousMonitoringActive: method.continuousMonitoringActive === true,
      })),
      autonomy: matrix.autonomyModes.map((mode) => ({ ...item(`autonomy:${mode.id}`, mode.label, statusIn(mode, environment), null, "automation", null), requiresOnChainGrant: mode.requiresOnChainGrant === true })),
      funding: matrix.fundingRails.map((rail) => item(`rail:${rail.id}`, rail.label, statusIn(rail, environment), rail.description ?? null, rail.docsAnchor, railFlow[rail.id] ?? null)),
    };
  };

  return {
    schema: matrix.schema,
    updatedAt: matrix.updatedAt,
    categories: matrix.assetCategories.map((category) => ({ id: category.id, label: category.label, docsHref: docsHref(category.docsAnchor) ?? "/docs" })),
    activationStates: matrix.activationStates.map((state) => ({ id: state.id, label: state.label })),
    docs: matrix.docsSections.map((section) => ({ slug: section.slug, title: section.title, href: `/docs/${section.slug}` })),
    sdkNotice: { testnet: matrix.testnetDemoNotice, mainnet: matrix.mainnetClosedPilotNotice },
    testnet: view("testnet"),
    mainnet: view("mainnet"),
  };
}

/* ---------- bound to this build ---------- */

/**
 * Where each testnet token of the matrix lives in the manifests this build validated. The matrix carries a
 * placeholder address for them today, so the binding is by the manifest's own entry: the v2 manifest names its two
 * mock tokens, and the v1 manifest names its collateral token.
 */
export function testnetTokenBindings(): Record<string, Address | null> {
  const address = (value: unknown): Address | null => (typeof value === "string" && /^0x[0-9a-fA-F]{40}$/.test(value) ? (value as Address) : null);
  const v1 = STRATEGY_CONTEXT.v1;
  const v2 = STRATEGY_CONTEXT.v2;
  const bySymbol = (symbol: string): Address | null => (v2 ? (Object.values(v2.tokens).find((token) => token.symbol === symbol)?.address ?? null) : null);
  const bindings: Record<string, Address | null> = {};
  for (const asset of PORTFOLIO_CAPABILITIES.assets) {
    if (asset.assetClass !== "testnet-mock" || asset.chainId !== 1952) continue;
    bindings[asset.id] = asset.underlyingAccount === "SentinelV2Testnet" ? bySymbol(asset.symbol) : asset.underlyingAccount === "SentinelV1Testnet" && asset.symbol === "mCOL" && v1?.status === "deployed" ? address(v1.contracts.MockCollateral) : null;
  }
  return bindings;
}

/** What this build really has. Read from the modules that already decide it for the existing pages. */
export function realContext(): AppContext {
  const live = STRATEGY_CONTEXT.testnetLive;
  return {
    testnetTokens: live ? testnetTokenBindings() : {},
    lending: live && RUNTIME.modes.market.source === "chain" && RUNTIME.modes.account.source === "chain",
    v2: live && STRATEGY_CONTEXT.v2?.uiEnabled === true,
    vault: live && VAULT_UI_ON,
    connect: live && connectVerified(),
    signable: Object.fromEntries(CURATED.map((entry) => [entry.template.profile, live && templateAvailability(entry.template, STRATEGY_CONTEXT).canSign])),
    okxQuote: OKX_SWITCHES.quote,
  };
}

/** The matrix as this build shows it. */
export const CAPABILITIES: Capabilities = buildCapabilities(PORTFOLIO_CAPABILITIES, realContext());
export default CAPABILITIES;

export const PRICE_SOURCE_LABEL: Record<PriceSource, string> = {
  "testnet-mock-price": "mock test price",
  "okx-indicative-quote": "OKX indicative quote",
};
/** The faucet for test gas, where this build knows one. */
export const TESTNET_FAUCET_URL: string | null = FAUCET_URL;
