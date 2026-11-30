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
import { Badge, Button, ButtonLink, Card, CardHeader, Mono, Notice, PageHeader, type Tone } from "@/components/ui/core";
import { IconAlert, IconArrowRight, IconArrowUpRight, IconLock, IconShield } from "@/components/ui/icons";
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

const TESTNET_SWITCH_LABEL = TARGET_KIND === "local" ? `Switch to ${TARGET_LABEL} (31337)` : "Switch to X Layer Testnet (1952)";

export function MainnetPilotAvailability({ focus }: { focus?: "swap" }) {
  const { setEnv } = useEnvironment();
  const summary = mainnetStatusSummary(TAPEOUT, OKX_SWITCHES);
  const rows = mainnetCapabilityMatrix(TAPEOUT, OKX_SWITCHES);

  return (
    <Card as="section" id="mainnet-pilot" className="scroll-mt-28" data-testid="mainnet-pilot-card" data-writes-enabled="false">
      <CardHeader
        eyebrow="X Layer Mainnet (chain 196) · Availability"
        title="Mainnet Pilot Availability"
        description="What is live and verified read-only on X Layer Mainnet today, what is limited to the closed founder-funded pilot, and what remains disabled."
        action={<Badge tone="warning" wrap>Read-only · Writes disabled</Badge>}
      />
      <div className="space-y-5 p-5 sm:p-6">
        <Notice tone="warning" icon={<IconAlert size={18} />} title="Restricted founder-funded pilot — no third-party deposits" data-testid="mainnet-pilot-disclosure">
          {focus === "swap"
            ? "The X Layer Mainnet (196) Sentinel swap pilot is a strictly restricted, founder-funded demonstration. Public visitors and third parties are NOT invited to deposit funds or create mainnet pilot accounts, and browser swap writes on mainnet are disabled."
            : "The X Layer Mainnet (196) Sentinel swap pilot is a restricted, founder-funded demonstration only. Third-party deposits are NOT invited, no public mainnet account or lending market holds user funds, and all unverified mainnet writes are strictly disabled. Unaudited experimental software."}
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
                <ButtonLink href={row.href} size="sm" variant="secondary" className="shrink-0 self-start">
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
              <span className="font-medium text-fg">Pinned Mainnet Pilot Specification (chain 196)</span>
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

        {summary.tapeoutConfigured ? (
          <div className="rounded-control border border-line bg-subtle p-4 text-[0.8125rem]" data-testid="mainnet-tapeout-summary">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-fg">TapeOut native policy circuits (chain 196)</span>
              <Badge tone={summary.publishedCircuits > 0 ? "success" : "outline"}>
                {summary.publishedCircuits > 0 ? `${summary.publishedCircuits} of ${summary.totalCircuits} published` : "Awaiting D8(b) publication"}
              </Badge>
            </div>
            <p className="mt-1.5 text-muted">
              Source: <Mono>packages/chain-config/expansion/tapeout-196.json</Mono>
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
          <p className="text-xs text-muted">Want to test interactive lending, strategies, Sentinel Connect, Studio, or the judge walkthrough? Switch to Testnet (1952) with test tokens.</p>
          <Button size="sm" onClick={() => setEnv("testnet")} data-testid="switch-to-testnet">
            {TESTNET_SWITCH_LABEL} <IconArrowRight size={14} />
          </Button>
        </div>
      </div>
    </Card>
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
  const { setEnv } = useEnvironment();
  return (
    <div className="space-y-6" data-testid={`mainnet-area-${area}`} data-env="mainnet" data-writes-enabled="false">
      <PageHeader
        eyebrow={`${eyebrow} · X Layer Mainnet (196)`}
        title={title}
        description={description}
        actions={<Badge tone="warning" wrap>Mainnet writes disabled</Badge>}
      />

      <Card as="section" className="p-5 sm:p-6">
        <div className="flex items-start gap-3.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-raised text-muted">
            <IconShield size={18} />
          </span>
          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold tracking-tight">Available on X Layer Testnet (1952) — disabled on Mainnet (196)</h2>
              <Badge tone="outline">Unverified mainnet writes disabled</Badge>
            </div>
            <p className="text-sm text-muted">{summary}</p>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted">
              {whatIsDisabled.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p className="text-xs text-faint">Testnet mock balances and testnet accounts are intentionally hidden in Mainnet view so mock values can never be mistaken for real mainnet assets.</p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button size="sm" onClick={() => setEnv("testnet")} data-testid="mainnet-area-switch-testnet">
                {TESTNET_SWITCH_LABEL} <IconArrowRight size={14} />
              </Button>
              <ButtonLink href="/portfolio" size="sm" variant="secondary">
                Mainnet Portfolio (OKX)
              </ButtonLink>
              <ButtonLink href="/circuits" size="sm" variant="secondary">
                TapeOut Circuits (196)
              </ButtonLink>
              <Link href="/trade" className="inline-flex h-9 items-center px-2 text-sm font-medium text-muted underline underline-offset-4 hover:text-fg">
                Mainnet Quote
              </Link>
            </div>
          </div>
        </div>
      </Card>

      {extra}
      <MainnetPilotAvailability />
    </div>
  );
}
