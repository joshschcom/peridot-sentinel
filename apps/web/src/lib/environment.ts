/**
 * Active UI environment selection (X Layer Mainnet 196 read-only & pilot view vs X Layer Testnet 1952 interactive view)
 * and derived Mainnet capability / pilot availability metadata.
 *
 * Pure module: safe to import from both Server Components, Client Components and `node --test` unit tests.
 *
 * Safety invariants:
 *   - The release build selects the initial network; an explicit choice can switch the read view.
 *   - Mainnet (196) view NEVER mixes testnet mock balances into mainnet portfolio totals or account cards.
 *   - Unverified mainnet writes are strictly disabled (`writesEnabled: false`).
 *   - The mainnet Sentinel swap pilot is strictly a closed founder-funded demonstration; no third-party deposits are invited.
 */
import { RAW_CONFIG } from "../generated/config.ts";
import { explorerAddressUrl, explorerTxUrl, xLayerMainnet } from "./chains.ts";
import { type Maybe, ok, unavailable } from "./maybe.ts";
import { OKX_NETWORKS } from "./okx-portfolio.ts";
import { OKX_CHAIN_INDEXES, type OkxChainIndex, type OkxSwitches, enabledNetworks } from "./okx-switches.ts";
import type { CircuitKind, TapeoutConfig } from "./tapeout.ts";

export { DEFAULT_ENVIRONMENT, ENVIRONMENT_STORAGE_KEY, parseAppEnvironment, resolveInitialEnvironment, type AppEnvironment } from "./network-selection.ts";
import { type AppEnvironment, parseAppEnvironment } from "./network-selection.ts";

export const LOCKED_ENVIRONMENT: AppEnvironment | null = parseAppEnvironment(process.env.NEXT_PUBLIC_PERIDOT_ENV_LOCK);
export const TESTNET_APP_URL = process.env.NEXT_PUBLIC_TESTNET_APP_URL?.trim() || "https://peridot-sentinel-ubhj.vercel.app";

/** Returns an environment-scoped localStorage key so mainnet (196) and testnet (1952) browser state never mix. */
export function envStorageKey(env: AppEnvironment, key: string): string {
  return `${env === "mainnet" ? "peridot-196" : "peridot-1952"}:${key}`;
}

/** Public demo owner address (AGENTS.md). Used only for opt-in, wallet-free read-only inspection; no key exists in the app. */
export const PUBLIC_DEMO_EVM_ADDRESS = "0x8C1741a53d5FB97D74C1d105b0fbFbb4740d5D67" as const;

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Rec) : null);
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const optAddr = (value: unknown): `0x${string}` | null => (typeof value === "string" && ADDRESS.test(value) ? (value as `0x${string}`) : null);

export const MAINNET_PILOT_CONTRACT_KEYS = ["ChainlinkSwapQuoteSource", "SinglePoolSwapAdapter", "NativeExecutionPolicy", "MainnetSentinelAccount"] as const;
export type MainnetPilotContractKey = (typeof MAINNET_PILOT_CONTRACT_KEYS)[number];

export interface MainnetPilotContractEntry {
  key: MainnetPilotContractKey;
  address: `0x${string}` | null;
  explorerUrl: string | null;
}

export interface MainnetPilotManifest {
  file: string;
  chainId: 196;
  status: string;
  writesEnabled: boolean;
  lendingEnabled: boolean;
  scope: string;
  pair: { usdc: `0x${string}`; wokb: `0x${string}` };
  uniswapV3: {
    pool: `0x${string}`;
    poolUrl: string | null;
    router: `0x${string}`;
    quoterV2: `0x${string}`;
    fee: number;
  };
  chainlink: {
    usdcUsdFeed: `0x${string}`;
    okbUsdFeed: `0x${string}`;
    sequencerUptimeFeed: `0x${string}`;
    maxAgeSeconds: number;
    hardSlippageBps: number;
    policyMaxSlippageBps: number;
  };
  tapeout: {
    cpu: `0x${string}`;
    cpuUrl: string | null;
    cpuIndex: number;
    executionCircuitId: string | null;
  };
  contracts: MainnetPilotContractEntry[];
  deployedCount: number;
}

export function parseMainnetPilotManifest(json: unknown, file: string): Maybe<MainnetPilotManifest> {
  const root = rec(json);
  if (!root) return unavailable("The mainnet pilot manifest is not in this build");
  if (root.schema !== "peridot-mainnet-pilot-manifest-v1") return unavailable("Unexpected mainnet pilot manifest schema");
  if (root.chainId !== 196) return unavailable("The mainnet pilot manifest is not for X Layer mainnet (chain 196)");
  if (typeof root.status !== "string" || typeof root.scope !== "string") return unavailable("The mainnet pilot manifest is missing status or scope");
  const deps = rec(root.pinnedDependencies);
  const tokens = rec(deps?.tokens);
  const usdc = optAddr(rec(tokens?.USDC)?.address);
  const wokb = optAddr(rec(tokens?.WOKB)?.address);
  const uni = rec(deps?.uniswapV3);
  const pool = optAddr(uni?.pool);
  const router = optAddr(uni?.router);
  const quoterV2 = optAddr(uni?.quoterV2);
  const fee = typeof uni?.fee === "number" ? uni.fee : null;
  const cl = rec(deps?.chainlink);
  const usdcUsdFeed = optAddr(cl?.usdcUsdFeed);
  const okbUsdFeed = optAddr(cl?.okbUsdFeed);
  const sequencerUptimeFeed = optAddr(cl?.sequencerUptimeFeed);
  const maxAgeSeconds = typeof cl?.maxAgeSeconds === "number" ? cl.maxAgeSeconds : null;
  const hardSlippageBps = typeof cl?.hardSlippageBps === "number" ? cl.hardSlippageBps : null;
  const policyMaxSlippageBps = typeof cl?.policyMaxSlippageBps === "number" ? cl.policyMaxSlippageBps : null;
  const tp = rec(deps?.tapeout);
  const cpu = optAddr(tp?.cpu);
  const cpuIndex = typeof tp?.cpuIndex === "number" ? tp.cpuIndex : null;
  const rawCircuitId = tp?.executionCircuitId;
  const executionCircuitId =
    typeof rawCircuitId === "number" && Number.isSafeInteger(rawCircuitId) && rawCircuitId > 0
      ? String(rawCircuitId)
      : typeof rawCircuitId === "string" && /^[1-9]\d{0,30}$/.test(rawCircuitId)
        ? rawCircuitId
        : null;
  const contractsObj = rec(root.contracts);
  if (!usdc || !wokb || !pool || !router || !quoterV2 || fee === null || !usdcUsdFeed || !okbUsdFeed || !sequencerUptimeFeed || maxAgeSeconds === null || hardSlippageBps === null || policyMaxSlippageBps === null || !cpu || cpuIndex === null || !contractsObj) {
    return unavailable("The mainnet pilot manifest is missing required pinned dependencies or contract entries");
  }
  const contracts: MainnetPilotContractEntry[] = MAINNET_PILOT_CONTRACT_KEYS.map((key) => {
    const address = optAddr(contractsObj[key]);
    return { key, address, explorerUrl: address ? explorerAddressUrl(xLayerMainnet.id, address) : null };
  });
  return ok({
    file,
    chainId: 196,
    status: root.status,
    writesEnabled: root.writesEnabled === true,
    lendingEnabled: root.lendingEnabled === true,
    scope: root.scope,
    pair: { usdc, wokb },
    uniswapV3: { pool, poolUrl: explorerAddressUrl(xLayerMainnet.id, pool), router, quoterV2, fee },
    chainlink: { usdcUsdFeed, okbUsdFeed, sequencerUptimeFeed, maxAgeSeconds, hardSlippageBps, policyMaxSlippageBps },
    tapeout: { cpu, cpuUrl: explorerAddressUrl(xLayerMainnet.id, cpu), cpuIndex, executionCircuitId },
    contracts,
    deployedCount: contracts.filter((entry) => entry.address !== null).length,
  });
}

export const MAINNET_PILOT: Maybe<MainnetPilotManifest> = parseMainnetPilotManifest(RAW_CONFIG.mainnetPilot.json, RAW_CONFIG.mainnetPilot.file);

export type MainnetCapabilityStatus = "live-readonly" | "restricted-pilot" | "disabled";

export interface MainnetCapabilityRow {
  id: string;
  title: string;
  status: MainnetCapabilityStatus;
  badge: string;
  detail: string;
  href?: string;
  cta?: string;
}

export interface MainnetNetworkReadStatus {
  chainIndex: OkxChainIndex;
  name: string;
  available: boolean;
  label: string;
  note: string;
}

export interface MainnetCircuitLink {
  name: string;
  kind: CircuitKind;
  gates: number;
  state: "published" | "unpublished" | "incomplete";
  id: string | null;
  receipt: string | null;
  txUrl: string | null;
}

export interface MainnetStatusSummary {
  chainId: 196;
  /** Strictly false: public/unverified browser writes on mainnet 196 are always disabled. */
  writesEnabled: false;
  /** Explicitly false: the mainnet swap pilot is closed and founder-funded only. */
  thirdPartyDepositsInvited: false;
  pilot: MainnetPilotManifest | null;
  okxNetworks: MainnetNetworkReadStatus[];
  okxAvailableNames: string[];
  okxUnavailableNames: string[];
  okxQuoteAvailable: boolean;
  tapeoutConfigured: boolean;
  tapeoutProcessor: string | null;
  tapeoutProcessorUrl: string | null;
  publishedCircuits: number;
  totalCircuits: number;
  circuits: MainnetCircuitLink[];
}

export function mainnetStatusSummary(tapeout: Maybe<TapeoutConfig>, switches: OkxSwitches, pilotManifest: Maybe<MainnetPilotManifest> = MAINNET_PILOT): MainnetStatusSummary {
  const pilot = pilotManifest.status === "ok" ? pilotManifest.value : null;
  const okxNetworks: MainnetNetworkReadStatus[] = OKX_CHAIN_INDEXES.map((chainIndex) => {
    const available = switches.portfolio[chainIndex] === true;
    const name = OKX_NETWORKS[chainIndex].name;
    if (available) {
      return {
        chainIndex,
        name,
        available: true,
        label: "Live · read-only",
        note: "Verified against independent RPC reads via OKX Onchain OS.",
      };
    }
    return {
      chainIndex,
      name,
      available: false,
      label: "Unavailable · disabled",
      note: chainIndex === "8453" ? "Disabled: OKX Base responses are rejected by strict reader validation." : "Disabled in this build.",
    };
  });

  const okxAvailableNames = enabledNetworks(switches).map((chainIndex) => OKX_NETWORKS[chainIndex].name);
  const okxUnavailableNames = okxNetworks.filter((item) => !item.available).map((item) => item.name);

  if (tapeout.status !== "ok") {
    return {
      chainId: 196,
      writesEnabled: false,
      thirdPartyDepositsInvited: false,
      pilot,
      okxNetworks,
      okxAvailableNames,
      okxUnavailableNames,
      okxQuoteAvailable: switches.quote === true,
      tapeoutConfigured: false,
      tapeoutProcessor: null,
      tapeoutProcessorUrl: null,
      publishedCircuits: 0,
      totalCircuits: 0,
      circuits: [],
    };
  }

  const circuits: MainnetCircuitLink[] = tapeout.value.circuits.map((circuit) => {
    if (circuit.publication.state === "published") {
      return {
        name: circuit.name,
        kind: circuit.kind,
        gates: circuit.gates,
        state: "published",
        id: circuit.publication.id.toString(),
        receipt: circuit.publication.receipt,
        txUrl: explorerTxUrl(xLayerMainnet.id, circuit.publication.receipt),
      };
    }
    return {
      name: circuit.name,
      kind: circuit.kind,
      gates: circuit.gates,
      state: circuit.publication.state,
      id: null,
      receipt: null,
      txUrl: null,
    };
  });

  return {
    chainId: 196,
    writesEnabled: false,
    thirdPartyDepositsInvited: false,
    pilot,
    okxNetworks,
    okxAvailableNames,
    okxUnavailableNames,
    okxQuoteAvailable: switches.quote === true,
    tapeoutConfigured: true,
    tapeoutProcessor: tapeout.value.processor,
    tapeoutProcessorUrl: explorerAddressUrl(xLayerMainnet.id, tapeout.value.processor),
    publishedCircuits: circuits.filter((item) => item.state === "published").length,
    totalCircuits: circuits.length,
    circuits,
  };
}

export function mainnetCapabilityMatrix(tapeout: Maybe<TapeoutConfig>, switches: OkxSwitches, pilotManifest: Maybe<MainnetPilotManifest> = MAINNET_PILOT): MainnetCapabilityRow[] {
  const summary = mainnetStatusSummary(tapeout, switches, pilotManifest);
  const availableList = summary.okxAvailableNames.join(", ");
  const unavailableList = summary.okxUnavailableNames.join(", ");
  const tapeoutBadge = !summary.tapeoutConfigured
    ? "Config absent"
    : summary.publishedCircuits === 0
      ? "Pending publication (0 of " + summary.totalCircuits + ")"
      : `Live · ${summary.publishedCircuits} of ${summary.totalCircuits} published`;
  const tapeoutDetail = !summary.tapeoutConfigured
    ? "No TapeOut mainnet circuit configuration is bundled in this build."
    : summary.publishedCircuits === 0
      ? `Configured for TapeOut CPU 410 on chain 196 (${summary.totalCircuits} Peridot policy circuits). Awaiting public fabrication IDs in tapeout-196.json; processor bytecode and third-party circuit evaluation are live and wallet-free today.`
      : `${summary.publishedCircuits} of ${summary.totalCircuits} Peridot policy circuits (#2 Market, #3 Account, #4 Swap Execution, #5 Spark Vault, #6 Aave Lending) are published on TapeOut CPU 410 (chain 196) with verified receipts and wallet-free interactive evaluation.`;
  const pilot = summary.pilot;
  const pilotBadge = pilot
    ? pilot.deployedCount === pilot.contracts.length
      ? "Executed · closed & reconciled"
      : "Restricted founder pilot · awaiting deployment"
    : "Restricted founder pilot";
  const pilotDetail = pilot
    ? `Founder-funded Uniswap V3 swap pilot (#4) is closed and 0-wei reconciled. ${pilot.scope} Writes enabled in UI: ${String(pilot.writesEnabled)}; lending enabled: ${String(pilot.lendingEnabled)}. Third-party deposits and public mainnet accounts are NOT invited. Unaudited experimental software.`
    : "Closed, founder-funded demonstration scope only. Third-party deposits and public mainnet accounts are NOT invited. Unaudited experimental software.";

  return [
    {
      id: "okx-portfolio",
      title: "Multi-chain wallet portfolio (OKX Onchain OS)",
      status: summary.okxAvailableNames.length > 0 ? "live-readonly" : "disabled",
      badge: summary.okxAvailableNames.length > 0 ? "Live · read-only" : "Disabled",
      detail:
        summary.okxAvailableNames.length > 0
          ? `Opt-in read-only mainnet token balances for ${availableList} (verified against independent RPCs).${unavailableList ? ` ${unavailableList} is explicitly unavailable and disabled.` : ""} Never mixed with testnet mock balances.`
          : "OKX Onchain OS portfolio reads are switched off in this build.",
      href: "/portfolio",
      cta: "Open Mainnet Portfolio",
    },
    {
      id: "okx-quote",
      title: "Indicative X Layer mainnet price (OKX Onchain OS)",
      status: summary.okxQuoteAvailable ? "live-readonly" : "disabled",
      badge: summary.okxQuoteAvailable ? "Live · read-only" : "Disabled",
      detail: summary.okxQuoteAvailable ? "Live read-only 1 WOKB → USDC indicative quote on X Layer mainnet (chain 196). Informational only, not an executable offer." : "Indicative mainnet quote is switched off in this build.",
      href: "/trade",
      cta: "View Mainnet Quote",
    },
    {
      id: "tapeout-circuits",
      title: "Published native TapeOut circuits (#2–#6, chain 196)",
      status: "live-readonly",
      badge: tapeoutBadge,
      detail: tapeoutDetail,
      href: "/circuits",
      cta: "Open Circuits Evaluator",
    },
    {
      id: "mainnet-swap-pilot",
      title: "Founder pilot: Uniswap V3 swap (circuit #4)",
      status: "restricted-pilot",
      badge: pilotBadge,
      detail: pilotDetail,
    },
    {
      id: "mainnet-writes",
      title: "Public owner-signed mainnet execution",
      status: "disabled",
      badge: "Disabled · awaiting review",
      detail: "MainnetAccountFactory (EIP-1167 clones) is fork-verified, but all public mainnet write transactions (account creation, deposits, borrowing, strategy adoption, vaults, and market creation) remain strictly disabled until independent security review.",
    },
    {
      id: "delegated-agent",
      title: "Delegated agent execution",
      status: "restricted-pilot",
      badge: "Restricted · founder pilot only",
      detail: "Bounded operator grants executed on X Layer mainnet only inside founder-owned pilot accounts (#4 Swap, #5 Spark, #6 Aave) and on X Layer testnet (1952) via Sentinel Connect MCP. Public mainnet delegated execution is disabled.",
    },
    {
      id: "hosted-automation",
      title: "Persistent hosted automation",
      status: "disabled",
      badge: "Testnet verified · Mainnet disabled",
      detail: "Reconciled continuous automation runner (services/runner + services/automation-runner) is verified on X Layer Testnet (1952). Persistent hosted mainnet automation is disabled.",
    },
    {
      id: "testnet-execution",
      title: "Testnet reference-processor execution (chain 1952)",
      status: "live-readonly",
      badge: "Live on Testnet (1952)",
      detail: "Interactive lending markets, Sentinel v1/v2 accounts, mock swap & vault venues, Studio market creation, and MCP Connect run on X Layer Testnet (1952) with test tokens and a development reference processor.",
    },
    {
      id: "planned-capabilities",
      title: "Planned functionality",
      status: "disabled",
      badge: "Planned",
      detail: "Audited public mainnet accounts, Aave V3 borrowing/repayment adapters, managed yield vaults, liquidity positions, and hosted mainnet agent execution remain planned for future releases.",
    },
  ];
}
