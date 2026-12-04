"use client";
/**
 * Mainnet (196) Pilot Availability & Read-only Gate components.
 *
 * Ensures that whenever the user views X Layer Mainnet (chain 196):
 *   1. The restricted founder-funded Sentinel swap pilot scope is crystal clear (no third-party deposits invited).
 *   2. Verified / live read-only features (OKX portfolio for X Layer/Ethereum/Solana, indicative quote, TapeOut
 *      native circuit evaluator) are clearly distinguished from disabled/unverified mainnet writes and Base (disabled).
 *   3. No testnet mock balance or write action ever leaks into Mainnet view.
 */
import Link from "next/link";
import aaveCloseout from "../../../../../evidence/release-20261130/mainnet-aave-closeout-196.json";
import { AAVE_PILOT_VERIFIED, AAVE_RECEIPTS, PILOT_RECEIPTS, SPARK_PILOT_VERIFIED, SPARK_RECEIPTS } from "@/services/chain/venue-preview";
import { VenuePreview } from "./venue-preview";
import { SwitchToTestnetButton } from "@/components/shell/environment-switcher";
import { Badge, ButtonLink, Card, CardHeader, Mono, Notice, type Tone } from "@/components/ui/core";
import { IconAlert, IconArrowRight, IconArrowUpRight, IconLock } from "@/components/ui/icons";
import { useEnvironment } from "@/hooks/use-environment";
import { TARGET_KIND, TARGET_LABEL } from "@/lib/chains";
import { type MainnetCapabilityStatus, mainnetCapabilityMatrix, mainnetStatusSummary } from "@/lib/environment";
import { shortAddress } from "@/lib/format";
import { OKX_SWITCHES } from "@/lib/okx-switches";
import { TAPEOUT } from "@/lib/tapeout";

const STATUS_TONE: Record<MainnetCapabilityStatus, Tone> = {
  "live-readonly": "success",
  "restricted-pilot": "warning",
  disabled: "outline",
};

/** The closed-pilot disclosure, in one place: the full card and the compact notice say exactly the same thing. */
const PILOT_DISCLOSURE_TITLE = "Restricted founder-funded pilot — no third-party deposits";
const PILOT_DISCLOSURE = {
  swap: "The X Layer Mainnet (196) Sentinel swap pilot is a strictly restricted, founder-funded demonstration. Public visitors and third parties are NOT invited to deposit funds or create mainnet pilot accounts, and browser swap writes on mainnet are disabled.",
  default: "The X Layer Mainnet (196) pilots use founder funds. Third-party deposits are NOT invited. Public browser access is read-only. The pilot contracts are experimental and unaudited.",
} as const;

const TESTNET_SWITCH_LABEL = TARGET_KIND === "local" ? `Switch to ${TARGET_LABEL} (31337)` : "Switch to X Layer Testnet (1952)";

interface ReceiptItem {
  id: string;
  label: string;
  href: string;
  blockNumber: number;
  amounts: string | null;
}

const closeoutLabels: Record<string, string> = {
  "owner-revoke-all-epoch-1": "Owner revoked operator permissions",
  "owner-exit-atokens": "Owner recovered the aTokens",
  "owner-withdraw-usdc": "Owner withdrew the remaining USDC",
  "owner-revoke-all-epoch-2": "Owner confirmed the final revocation",
};
const aaveCloseoutReceipts: ReceiptItem[] = aaveCloseout.closeoutTransactions.map(tx => ({
  id: tx.id, label: closeoutLabels[tx.id] ?? tx.id, href: tx.explorerUrl,
  blockNumber: Number(tx.block), amounts: null,
}));

function ReceiptList({ title, receipts }: { title: string; receipts: ReceiptItem[] }) {
  if (!receipts.length) return null;
  return (
    <details className="mt-3 border-t border-line pt-3">
      <summary className="cursor-pointer font-medium">{title} ({receipts.length})</summary>
      <ul className="mt-2 divide-y divide-line">
        {receipts.map((receipt) => (
          <li key={receipt.id}>
            <a className="flex flex-wrap items-baseline justify-between gap-2 py-2 underline-offset-4 hover:underline" href={receipt.href} target="_blank" rel="noreferrer">
              <span>{receipt.label}{receipt.amounts && <span className="num ml-2 text-muted">{receipt.amounts}</span>}</span>
              <span className="num text-xs text-muted">Block {receipt.blockNumber.toLocaleString("en-US")} ↗</span>
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function MainnetPilotAvailability({ focus }: { focus?: "swap" }) {
  const { setEnv } = useEnvironment();
  const summary = mainnetStatusSummary(TAPEOUT, OKX_SWITCHES);
  const rows = mainnetCapabilityMatrix(TAPEOUT, OKX_SWITCHES);
  const swapIndex = rows.findIndex((row) => row.id === "mainnet-swap-pilot");
  const venueRows = [
    {
      id: "spark-savings",
      title: "Founder pilot: Spark Savings spUSDC (circuit #5)",
      status: SPARK_PILOT_VERIFIED ? ("restricted-pilot" as const) : ("live-readonly" as const),
      badge: SPARK_PILOT_VERIFIED ? "Executed · closed & post-revoke verified" : "Read-only",
      detail: SPARK_PILOT_VERIFIED
        ? "Founder-owned MainnetVaultAccount (0x0B7A…3d81) executed bounded USDC deposit (1.00 USDC → 0.992993 spUSDC), partial redeem (0.496496 spUSDC → 0.499999 USDC), mined #5 VaultPolicyDenied & BudgetExceeded rejections, and verified post-revoke operator rejection (block 77,365,728). Public access is read-only."
        : "Inspect how much spUSDC the vault previews for a USDC deposit.",
      href: "/markets?view=earn&env=mainnet",
      cta: "Inspect vault",
    },
    {
      id: "aave-reserve",
      title: "Founder pilot: Aave V3 USDC (circuit #6)",
      status: AAVE_PILOT_VERIFIED ? ("restricted-pilot" as const) : ("live-readonly" as const),
      badge: AAVE_PILOT_VERIFIED ? "Founder pilot · closed" : "Read-only",
      detail: AAVE_PILOT_VERIFIED
        ? "Founder-owned MainnetAaveAccount (0x4Cad…90d6) executed bounded USDC supply (1.00 USDC), partial withdraw (0.50 USDC), and mined native #6 AavePolicyDenied & BudgetExceeded rejections; borrowing is disabled and public mainnet writes remain disabled."
        : "Inspect native USDC reserve liquidity. Borrowing requires a separate release.",
      href: "/markets?view=borrow&env=mainnet",
      cta: "Inspect reserve",
    },
  ];
  if (swapIndex >= 0) {
    rows.splice(swapIndex + 1, 0, ...venueRows);
  } else {
    rows.push(...venueRows);
  }

  return (
    <Card as="section" id="mainnet-pilot" className="scroll-mt-28" data-testid="mainnet-pilot-card" data-writes-enabled="false">
      <CardHeader
        eyebrow="X Layer Mainnet (chain 196) · Availability"
        title="Mainnet Pilot Availability"
        description="What is live and verified read-only on X Layer Mainnet today, what is limited to the closed founder-funded pilot, and what remains disabled."
        action={<Badge tone="warning" wrap>Read-only · Writes disabled</Badge>}
      />
      <div className="space-y-5 p-5 sm:p-6">
        <Notice tone="warning" icon={<IconAlert size={18} />} title={PILOT_DISCLOSURE_TITLE} data-testid="mainnet-pilot-disclosure">
          {PILOT_DISCLOSURE[focus ?? "default"]}
        </Notice>

        <ul className="divide-y divide-line rounded-control border border-line" data-testid="mainnet-capability-matrix">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4" data-capability={row.id} data-status={row.status}>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold">{row.title}</h3>
                  <Badge tone={STATUS_TONE[row.status]} wrap>
                    {row.badge}
                  </Badge>
                </div>
                <p className="text-[0.8125rem] text-muted">{row.detail}</p>
              </div>
              {row.href && row.cta ? (
                <ButtonLink href={row.href} onNavigate={() => setEnv("mainnet")} size="sm" variant="secondary" className="shrink-0 self-start">
                  {row.cta} <IconArrowRight size={14} />
                </ButtonLink>
              ) : row.status === "disabled" ? (
                <span className="inline-flex h-8 shrink-0 items-center gap-1.5 self-start rounded-full border border-line px-3 text-xs font-medium text-faint">
                  <IconLock size={13} /> Disabled
                </span>
              ) : null}
            </li>
          ))}
        </ul>

        {summary.pilot ? (
          <div className="rounded-control border border-line bg-subtle p-4 text-[0.8125rem]" data-testid="mainnet-pilot-manifest" data-status={summary.pilot.status} data-deployed={summary.pilot.deployedCount}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-fg">Uniswap swap pilot (chain 196)</span>
              <Badge tone={summary.pilot.deployedCount === summary.pilot.contracts.length ? "success" : "warning"}>
                {summary.pilot.deployedCount === summary.pilot.contracts.length ? `${summary.pilot.deployedCount} of ${summary.pilot.contracts.length} deployed` : "Awaiting founder deployment"}
              </Badge>
            </div>
            <p className="mt-1.5 text-muted">
              Source: <Mono>{summary.pilot.file}</Mono> · <Mono>writesEnabled: {String(summary.pilot.writesEnabled)}</Mono> · <Mono>lendingEnabled: {String(summary.pilot.lendingEnabled)}</Mono>
              {summary.pilot.tapeout.executionCircuitId ? (
                <>
                  {" "}
                  · <Mono>TapeOut CPU #{summary.pilot.tapeout.cpuIndex} circuit #{summary.pilot.tapeout.executionCircuitId}</Mono>
                </>
              ) : null}
              .
            </p>
            <ReceiptList title="Uniswap pilot receipts" receipts={PILOT_RECEIPTS} />
            <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
              <div className="rounded-control border border-line bg-surface p-2.5">
                <dt className="text-faint">Pinned Swap Pool (Uniswap V3 · {summary.pilot.uniswapV3.fee / 100} bps)</dt>
                <dd className="mt-1 font-mono text-fg">
                  WOKB / native USDC ·{" "}
                  {summary.pilot.uniswapV3.poolUrl ? (
                    <a href={summary.pilot.uniswapV3.poolUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline underline-offset-4">
                      {shortAddress(summary.pilot.uniswapV3.pool)} <IconArrowUpRight size={11} />
                    </a>
                  ) : (
                    shortAddress(summary.pilot.uniswapV3.pool)
                  )}
                </dd>
              </div>
              <div className="rounded-control border border-line bg-surface p-2.5">
                <dt className="text-faint">Chainlink Feeds &amp; Slippage Guardrails</dt>
                <dd className="mt-1 text-muted">
                  USDC/USD &amp; OKB/USD + L2 sequencer uptime feed · {summary.pilot.chainlink.policyMaxSlippageBps} bps circuit cap / {summary.pilot.chainlink.hardSlippageBps} bps hard floor
                </dd>
              </div>
            </dl>
            <ul className="mt-3 space-y-1.5">
              {summary.pilot.contracts.map((entry) => (
                <li key={entry.key} className="flex flex-wrap items-center justify-between gap-2 text-xs" data-pilot-contract={entry.key}>
                  <span className="font-mono text-fg">{entry.key}</span>
                  {entry.address && entry.explorerUrl ? (
                    <a href={entry.explorerUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-fg underline underline-offset-4">
                      {shortAddress(entry.address)} <IconArrowUpRight size={11} />
                    </a>
                  ) : (
                    <span className="text-faint">Pending deployment</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {SPARK_RECEIPTS.length > 0 && (
          <section className="rounded-control border border-line bg-subtle p-4 text-[0.8125rem]" data-testid="mainnet-spark-pilot">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Spark Savings pilot (chain 196 · circuit #5)</h3>
              <Badge tone="success">Closed · post-revoke verified</Badge>
            </div>
            <p className="mt-1 text-muted">
              Founder-owned <Mono>MainnetVaultAccount</Mono> (<Mono>0x0B7A…3d81</Mono>) executed bounded USDC deposit, partial spUSDC redemption, mined native #5 <Mono>VaultPolicyDenied</Mono> &amp; <Mono>BudgetExceeded</Mono> rejections, and post-revoke operator rejection (block 77,365,728).
            </p>
            <ReceiptList title="Spark pilot receipts" receipts={SPARK_RECEIPTS} />
          </section>
        )}

        {AAVE_RECEIPTS.length > 0 && (
          <section className="rounded-control border border-line bg-subtle p-4 text-[0.8125rem]" data-testid="mainnet-aave-pilot">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Aave V3 pilot (chain 196 · circuit #6)</h3>
              <Badge tone="warning">Founder pilot · closed</Badge>
            </div>
            <p className="mt-1 text-muted">
              Founder-owned <Mono>MainnetAaveAccount</Mono> (<Mono>0x4Cad…90d6</Mono>) executed bounded USDC supply (1.00 USDC), partial withdraw (0.50 USDC), and mined native #6 <Mono>AavePolicyDenied</Mono> &amp; <Mono>BudgetExceeded</Mono> rejections. The owner revoked the operator and recovered the funds. At block {Number(aaveCloseout.finalReconciliation.blockNumber).toLocaleString("en-US")} the account held zero USDC and zero aUSDC. Borrowing and public mainnet writes remain disabled.
            </p>
            <ReceiptList title="Aave V3 pilot receipts" receipts={AAVE_RECEIPTS} />
            <ReceiptList title="Owner closeout receipts" receipts={aaveCloseoutReceipts} />
          </section>
        )}

        {summary.tapeoutConfigured ? (
          <div className="rounded-control border border-line bg-subtle p-4 text-[0.8125rem]" data-testid="mainnet-tapeout-summary">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-fg">TapeOut native policy circuits (chain 196 · #2–#6)</span>
              <Badge tone={summary.publishedCircuits > 0 ? "success" : "outline"}>
                {summary.publishedCircuits > 0 ? `${summary.publishedCircuits} of ${summary.totalCircuits} published` : "Awaiting D8(b) publication"}
              </Badge>
            </div>
            <p className="mt-1.5 text-muted">
              Sources: <Mono>tapeout-196.json</Mono> and the Spark and Aave release manifests
              {summary.tapeoutProcessor && summary.tapeoutProcessorUrl ? (
                <>
                  {" "}
                  · Processor{" "}
                  <a href={summary.tapeoutProcessorUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-mono text-fg underline underline-offset-4">
                    {summary.tapeoutProcessor.slice(0, 10)}…{summary.tapeoutProcessor.slice(-6)} <IconArrowUpRight size={12} />
                  </a>
                </>
              ) : null}
              .
            </p>
            <ul className="mt-2.5 space-y-1.5">
              {summary.circuits.map((circuit) => (
                <li key={circuit.name} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-muted">
                    <span className="font-medium text-fg">{circuit.name}</span> ({circuit.gates} gates)
                  </span>
                  {circuit.state === "published" && circuit.id && circuit.txUrl ? (
                    <a href={circuit.txUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-fg underline underline-offset-4">
                      Circuit #{circuit.id} · View tx <IconArrowUpRight size={11} />
                    </a>
                  ) : (
                    <span className="text-faint">Pending publication</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="text-xs text-muted">Want to test interactive lending, strategies, Sentinel Connect, Studio, or the reproduction walkthrough? Open X Layer Testnet (1952) with test tokens.</p>
          <SwitchToTestnetButton variant="primary" size="sm" lockedLabel="Open X Layer Testnet (1952)" testId="switch-to-testnet">
            {TESTNET_SWITCH_LABEL} <IconArrowRight size={14} />
          </SwitchToTestnetButton>
        </div>
      </div>
    </Card>
  );
}

/**
 * The same disclosure in compact form, for the decision point on Portfolio and Trade (run 10). The capability matrix,
 * the pinned pilot specification and the circuit list stay one link away on /evidence.
 */
export function MainnetPilotNotice({ focus }: { focus?: "swap" }) {
  return (
    <div className="rounded-card border border-line bg-subtle p-4 text-[0.8125rem] sm:p-5" data-testid="mainnet-pilot-notice" data-env="mainnet" data-writes-enabled="false">
      <p className="flex items-start gap-2 font-medium text-fg">
        <IconLock size={15} className="mt-0.5 shrink-0" />
        {PILOT_DISCLOSURE_TITLE}
      </p>
      <p className="mt-1.5 text-muted" data-testid="mainnet-pilot-notice-text">
        {PILOT_DISCLOSURE[focus ?? "default"]}
      </p>
      <Link href="/evidence#mainnet-pilot" className="mt-2.5 inline-flex items-center gap-1 font-medium text-fg underline underline-offset-4">
        What is live on mainnet <IconArrowRight size={13} />
      </Link>
    </div>
  );
}

interface MainnetAreaNoticeProps {
  area: "strategies" | "discover" | "activity" | "earn" | "borrow" | "studio" | "connect";
  eyebrow: string;
  title: string;
  description: string;
  summary: string;
  whatIsDisabled: string[];
  extra?: React.ReactNode;
}

export function MainnetAreaNotice({ area, eyebrow, title, description, summary, whatIsDisabled, extra }: MainnetAreaNoticeProps) {
  return (
    <div className="space-y-10" data-testid={`mainnet-area-${area}`} data-env="mainnet" data-writes-enabled="false">
      <header className="space-y-3">
        <p className="text-sm font-medium text-muted">{eyebrow} · X Layer Mainnet (196)</p>
        <h1 className="headline">{title}</h1>
        <p className="lede max-w-2xl">{description}</p>
      </header>
      {(area === "earn" || area === "borrow") && (
        <div className={area === "earn" ? "grid gap-5 md:grid-cols-2" : "max-w-xl"}>
          {area === "earn" && <VenuePreview venue="spark" />}
          <VenuePreview venue="aave" />
        </div>
      )}
      <section className="border-y border-line py-6">
        <h2 className="flex items-center gap-2 font-semibold"><IconLock size={16} /> Mainnet writes disabled</h2>
        <p className="mt-2 max-w-2xl text-sm text-muted">{summary}</p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <SwitchToTestnetButton variant="primary" lockedLabel="Open X Layer Testnet (1952)" testId="mainnet-area-switch-testnet">
            {TESTNET_SWITCH_LABEL} <IconArrowRight size={14} />
          </SwitchToTestnetButton>
          <ButtonLink href="/evidence#mainnet-pilot" variant="secondary">Pilot evidence</ButtonLink>
        </div>
        <details className="mt-4 max-w-2xl text-sm">
          <summary className="cursor-pointer py-2 text-muted">Network restrictions</summary>
          <ul className="list-disc space-y-1.5 py-2 pl-5 text-muted">
            {whatIsDisabled.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </details>
      </section>
      {extra}
      <nav className="flex flex-wrap gap-x-6 gap-y-3 border-t border-line pt-5 text-sm font-medium underline underline-offset-4" aria-label="Explore mainnet">
        <Link href="/portfolio">Portfolio</Link>
        <Link href="/trade">Trade quotes</Link>
        <Link href="/circuits">TapeOut circuits</Link>
      </nav>
    </div>
  );
}
