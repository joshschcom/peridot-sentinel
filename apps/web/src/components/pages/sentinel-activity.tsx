"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { MainnetAreaNotice } from "@/components/domain/mainnet-pilot";
import { tokenAmount } from "@/components/domain/market-bits";
import { Badge, Card, CardHeader, ExampleTag, Mono, cx } from "@/components/ui/core";
import { IconArrowUpRight } from "@/components/ui/icons";
import { useActivity } from "@/hooks/use-data";
import { useEnvironment } from "@/hooks/use-environment";
import { formatAmount, formatBps } from "@/lib/amount";
import { type DotTone, Fold, LogCoverageText, MergedCoverageText, More, ROWS, Reading, StatusDot } from "@/components/domain/log-coverage";
import { WRITE_CHAIN_ID, explorerTxUrl } from "@/lib/chains";
import { type ErrorCategory, mapContractError, rawErrorText } from "@/lib/errors";
import { EVIDENCE, FORK_LABEL, LOCAL_LABEL, TESTNET_LABEL } from "@/lib/evidence";
import { formatTime, shortHash } from "@/lib/format";
import { services } from "@/services";
import { extendLogWindow } from "@/services/chain/client";
import { verifyKeeperReceipts } from "@/services/chain/reads";
import type { ActivityEntry, ActivityEvidence } from "@/services/types";
import { KeeperPanel } from "./keeper-panel";
import { ActivitySnapshot, MinedRejections } from "./public-records";

type Filter = "all" | "allowed" | "rejected";

const EVIDENCE_LABEL: Record<ActivityEvidence, string> = {
  simulation: "Simulation · not sent",
  "mined-success": "Mined",
  "mined-revert": "Mined revert",
};

const REJECTION_BADGE: Partial<Record<ErrorCategory, { label: string; tone: DotTone }>> = {
  "account-policy": { label: "Stopped by your policy", tone: "warning" },
  "market-policy": { label: "Blocked by market policy", tone: "danger" },
  "policy-unavailable": { label: "Policy unavailable", tone: "neutral" },
  protocol: { label: "Protocol limit", tone: "neutral" },
  operator: { label: "Operator not permitted", tone: "neutral" },
};

export function SentinelActivity() {
  const { isMainnet } = useEnvironment();
  if (isMainnet) {
    const sample = EVIDENCE.publicSample;
    const fabricationUrl = sample.status === "ok" && sample.value.fabricationTx ? explorerTxUrl(196, sample.value.fabricationTx) : null;
    return (
      <MainnetAreaNotice
        area="activity"
        eyebrow="Personal"
        title="Activity"
        description="Public X Layer Mainnet (196) verification records. Testnet account logs and snapshots are kept separate under X Layer Testnet (1952)."
        summary="Sentinel account event logs, indexed snapshots, and mined policy rejections live on X Layer Testnet (1952). No public mainnet Sentinel accounts exist, and testnet events are excluded from Mainnet view."
        whatIsDisabled={[
          "Public mainnet Sentinel account execution logs (no public mainnet accounts exist).",
          "Mainnet keeper automation reports or public mainnet strategy executions.",
        ]}
        extra={
          sample.status === "ok" ? (
            <Card as="section" data-testid="mainnet-activity-evidence">
              <CardHeader eyebrow="Public X Layer mainnet · chain 196" title="Recorded public mainnet read" description="Third-party TapeOut circuit read on X Layer Mainnet (chain 196). Not a Peridot policy circuit." action={<Badge tone="success">Public · 196</Badge>} />
              <div className="space-y-2 p-5 text-sm text-muted sm:p-6">
                <p>
                  Processor <Mono>{sample.value.processor}</Mono> · circuit #{sample.value.circuitId} · block {Number(sample.value.block).toLocaleString("en-US")} · {sample.value.vectors.filter((vector) => vector.matches).length} of {sample.value.vectors.length} vectors matched the reference model.
                </p>
                {fabricationUrl ? (
                  <p>
                    <a href={fabricationUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-fg underline underline-offset-4">
                      View original fabrication tx on X Layer Explorer <IconArrowUpRight size={13} />
                    </a>
                  </p>
                ) : null}
              </div>
            </Card>
          ) : null
        }
      />
    );
  }
  return <TestnetSentinelActivity />;
}

function TestnetSentinelActivity() {
  const activity = useActivity();
  const [filter, setFilter] = useState<Filter>("all");
  const queryClient = useQueryClient();
  const entries = activity.data?.status === "ok" ? activity.data.value.entries : null;
  const feed = activity.data?.status === "ok" ? activity.data.value : undefined;
  const coverage = feed?.coverage;
  const snapshot = feed?.snapshot;
  const scanFurther = () => {
    extendLogWindow();
    void queryClient.invalidateQueries();
  };
  const shown = (entries ?? []).filter((entry) => filter === "all" || (filter === "allowed" ? entry.result === "allowed" : entry.result !== "allowed"));
  const fixture = services.activity.source === "fixture";

  return (
    <div className="space-y-14">
      <section className="space-y-5">
        <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h1 className="title">Activity</h1>
            <p className="mt-2 text-[0.9375rem] text-muted">What you and your operators did, and what a policy stopped.</p>
          </div>
          <div role="group" aria-label="Filter activity" className="inline-flex shrink-0 gap-1 self-start rounded-full bg-raised p-1 text-[0.8125rem] font-medium sm:self-auto">
            {(["all", "allowed", "rejected"] as const).map((option) => (
              <button key={option} type="button" aria-pressed={filter === option} onClick={() => setFilter(option)} className={cx("h-8 rounded-full px-3.5 capitalize", filter === option ? "bg-bg ring-1 ring-line" : "text-muted hover:text-fg")}>
                {option}
              </button>
            ))}
          </div>
        </header>

        {activity.isPending ? (
          <Reading className="border-y border-line py-4">Reading activity from the chain…</Reading>
        ) : entries === null ? (
          <div className="border-y border-line py-5">
            <h2 className="text-[0.9375rem] font-medium">Activity unavailable</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted [overflow-wrap:anywhere]">{activity.data?.status === "unavailable" ? activity.data.reason : "Activity could not be loaded."}</p>
          </div>
        ) : shown.length === 0 ? (
          <div className="border-y border-line py-5">
            <h2 className="text-[0.9375rem] font-medium">Nothing here yet</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">Actions by you or your operator will appear here with their outcome{coverage && !coverage.complete ? " (in the block ranges that were read, see below)" : ""}.</p>
          </div>
        ) : (
          <section data-testid="chain-activity" aria-label="Your wallet and Sentinel accounts">
            <ul className={ROWS}>
              {shown.map((entry) => (
                <Entry key={entry.id} entry={entry} fixture={fixture} />
              ))}
            </ul>
          </section>
        )}
        {/* The checks read this note as it stands, so it stays in view: which blocks were read, and which were not. */}
        {coverage && feed && (!coverage.complete || snapshot) ? (
          <div className="max-w-3xl text-xs text-faint [&_.text-fg]:text-muted" data-testid="activity-coverage" data-complete={String(coverage.complete)}>
            <p>{snapshot ? <MergedCoverageText feed={feed} /> : <LogCoverageText coverage={coverage} />}</p>
            <button type="button" onClick={scanFurther} disabled={activity.isFetching} className="mt-2 inline-flex min-h-8 items-center text-[0.8125rem] font-medium text-fg underline underline-offset-4 disabled:opacity-45">
              Scan more blocks
            </button>
          </div>
        ) : null}
        <More label="How this list is read">
          {fixture ? null : (
            <p>
              Each entry is an event a contract emitted in a mined transaction (PolicyAllowed or AutoRepayExecuted){snapshot && snapshot.state !== "not-canonical" && snapshot.state !== "unverified" ? ", read by this page's own scan and from the indexed snapshot and merged into one list" : ""}. Each entry says where it was read from.
            </p>
          )}
          <p>A reverted transaction leaves no events. For rejections, the evidence is the receipt status and the decoded revert reason, or a simulation that was never sent.</p>
        </More>
      </section>

      <KeeperPanel />

      <RecordedEvidence />
      <MinedRejections />
      <ActivitySnapshot />
    </div>
  );
}

function Entry({ entry, fixture }: { entry: ActivityEntry; fixture: boolean }) {
  const error = entry.error ? mapContractError(entry.error) : null;
  const rejection = error ? REJECTION_BADGE[error.category] : undefined;
  const url = entry.txHash.status === "ok" ? explorerTxUrl(WRITE_CHAIN_ID, entry.txHash.value) : null;
  return (
    <li className="grid gap-x-8 gap-y-2 py-4 sm:grid-cols-[minmax(0,1fr)_auto]" data-result={entry.result} data-category={error?.category} data-source={entry.source}>
      <div className="min-w-0">
        <h3 className="text-[0.9375rem] font-medium">{entry.title}</h3>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-muted">
          {entry.result === "allowed" ? <StatusDot tone="success">Allowed</StatusDot> : <StatusDot tone={rejection?.tone ?? "neutral"}>{rejection?.label ?? "Failed"}</StatusDot>}
          <span>
            · {entry.actor === "operator" ? "Operator" : "You"} · {EVIDENCE_LABEL[entry.evidence]}
            {entry.source === "snapshot" ? " · From the indexed snapshot" : entry.source === "both" ? " · Live scan · also in the snapshot" : entry.source === "scan" ? " · Live scan" : ""}
          </span>
          {fixture ? <ExampleTag /> : null}
        </p>
        {error && entry.result !== "allowed" ? <p className="mt-1.5 text-sm">{error.title}.</p> : null}
        {entry.detail ? <p className="mt-1.5 text-xs text-faint">{entry.detail}</p> : null}
        {error ? (
          <More label="Raw error" className="mt-1">
            <pre className="overflow-x-auto font-mono text-xs break-all whitespace-pre-wrap">{rawErrorText(error.raw)}</pre>
          </More>
        ) : null}
      </div>
      <div className="num flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-faint sm:flex-col sm:items-end">
        {entry.amount ? <span className="text-sm font-medium text-fg">{tokenAmount(entry.amount.value, entry.amount.token)}</span> : null}
        <time dateTime={entry.at}>{formatTime(entry.at)}</time>
        {entry.txHash.status === "ok" ? (
          url ? (
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-muted underline underline-offset-4 hover:text-fg">
              {shortHash(entry.txHash.value)} <IconArrowUpRight size={12} />
            </a>
          ) : (
            <Mono className="text-xs">{shortHash(entry.txHash.value)}</Mono>
          )
        ) : (
          <span>No transaction hash: {entry.txHash.reason.toLowerCase()}.</span>
        )}
      </div>
    </li>
  );
}

/** Real receipts recorded by the contracts team on a local chain and on a mainnet fork. Never linked to a public explorer. */
function RecordedEvidence() {
  const local = EVIDENCE.localAutoRepay;
  const fork = EVIDENCE.forkSettlement;
  const testnet = EVIDENCE.testnetAutoRepay;
  // On the testnet build the page re-reads this receipt from the public RPC instead of only quoting the record.
  const rereadable = testnet.status === "ok" && services.activity.source === "chain" && WRITE_CHAIN_ID === testnet.value.chainId;
  const reread = useQuery({
    queryKey: ["evidence", "testnet-auto-repay"],
    queryFn: async () => (testnet.status === "ok" ? ((await verifyKeeperReceipts(testnet.value.account as `0x${string}`, [testnet.value.hash as `0x${string}`]))[testnet.value.hash.toLowerCase()] ?? null) : null),
    enabled: rereadable,
    staleTime: 60_000,
  });
  if (local.status !== "ok" && fork.status !== "ok" && testnet.status !== "ok") return null;
  const offChain = (local.status === "ok" ? 1 : 0) + (fork.status === "ok" ? 3 : 0);
  return (
    <section>
      <h2 className="section-title">Recorded receipts</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted">Real contract executions kept with this build. Only the public testnet transaction has an explorer link.</p>
      <div className={cx("mt-4", ROWS)}>
        {testnet.status === "ok" ? (
          <ul>
            <Receipt
              testid="testnet-auto-repay"
              badge={{ label: "Allowed", tone: "success" }}
              title={`Auto-repay on X Layer testnet · ${formatAmount(testnet.value.amountRaw, testnet.value.decimals)} test debt tokens`}
              detail={`AutoRepayExecuted: loan-to-value ${formatBps(testnet.value.ltvBeforeBps)} → ${formatBps(testnet.value.ltvAfterBps)} (${testnet.value.ltvBeforeBps} → ${testnet.value.ltvAfterBps} bps). Sent by a separate repay-only operator after a labelled mock price move, from the Sentinel account's own idle funds.`}
              hash={testnet.value.hash}
              url={explorerTxUrl(testnet.value.chainId, testnet.value.hash)}
              meta={`block ${testnet.value.block} · gas ${Number(testnet.value.gasUsed).toLocaleString("en-US")} · ${testnet.value.file}`}
              label={TESTNET_LABEL}
              live={
                !rereadable ? null : reread.isPending ? (
                  <span className="text-faint">Reading the receipt from the testnet RPC…</span>
                ) : reread.data?.found ? (
                  <span className={reread.data.status === "success" ? "text-success" : "text-danger"} data-testid="testnet-receipt-reread" data-status={reread.data.status}>
                    Re-read from the testnet RPC just now: {reread.data.status}, block {reread.data.blockNumber.toString()}
                    {reread.data.autoRepay ? `, AutoRepayExecuted ${formatAmount(reread.data.autoRepay.amount, testnet.value.decimals)}, loan-to-value ${formatBps(reread.data.autoRepay.ltvBeforeBps)} → ${formatBps(reread.data.autoRepay.ltvAfterBps)}` : ""}.
                  </span>
                ) : (
                  <span className="text-warning">The receipt could not be re-read from the RPC right now. The recorded values are from the repository.</span>
                )
              }
            />
          </ul>
        ) : null}
        {offChain > 0 ? (
          <Fold title="Local chain and mainnet-fork receipts" sub="Not public transactions: they have no explorer link." right={<span className="num text-[0.8125rem] text-muted">{offChain}</span>}>
            <ul className="divide-y divide-line border-t border-line">
              {local.status === "ok" ? (
                <Receipt
                  badge={{ label: "Allowed", tone: "success" }}
                  title={`Auto-repay · ${formatAmount(local.value.amountRaw, local.value.decimals)} test debt tokens`}
                  detail={`AutoRepayExecuted: loan-to-value ${formatBps(local.value.ltvBeforeBps)} → ${formatBps(local.value.ltvAfterBps)} (${local.value.ltvBeforeBps} → ${local.value.ltvAfterBps} bps). Sent by the repay-only operator after a labelled mock price move.`}
                  hash={local.value.hash}
                  meta={`block ${local.value.block} · gas ${Number(local.value.gasUsed).toLocaleString("en-US")} · ${local.value.file}`}
                  label={LOCAL_LABEL}
                  open
                />
              ) : null}
              {fork.status === "ok" ? (
                <>
                  <Receipt
                    badge={{ label: "Allowed", tone: "success" }}
                    title="Sentinel borrow, both circuits allowed"
                    detail={`Account circuit #${fork.value.evaluations[0]?.circuitId ?? "?"} and market circuit #${fork.value.evaluations[1]?.circuitId ?? "?"} both evaluated context ${fork.value.evaluations[0]?.context ?? "?"} and returned allow.`}
                    hash={fork.value.borrow.hash}
                    meta={`block ${fork.value.borrow.block} · gas ${Number(fork.value.borrow.gasUsed).toLocaleString("en-US")} · ${fork.value.file}`}
                    label={FORK_LABEL}
                    open
                  />
                  <Receipt
                    badge={{ label: "Stopped by account policy", tone: "warning" }}
                    title="Sentinel borrow rejected by the account policy"
                    detail={`Mined revert with AccountPolicyRejected (selector ${fork.value.accountDenial.selector}).`}
                    hash={fork.value.accountDenial.hash}
                    meta={`block ${fork.value.accountDenial.block} · gas ${Number(fork.value.accountDenial.gasUsed).toLocaleString("en-US")}`}
                    label={FORK_LABEL}
                    open
                  />
                  <Receipt
                    badge={{ label: "Blocked by market policy", tone: "danger" }}
                    title="Direct pToken borrow rejected by the market policy"
                    detail={`A bypass attempt that skips the Sentinel account. Mined revert with MarketPolicyRejected (selector ${fork.value.marketDenial.selector}).`}
                    hash={fork.value.marketDenial.hash}
                    meta={`block ${fork.value.marketDenial.block} · gas ${Number(fork.value.marketDenial.gasUsed).toLocaleString("en-US")}`}
                    label={FORK_LABEL}
                    open
                  />
                </>
              ) : null}
            </ul>
          </Fold>
        ) : null}
      </div>
    </section>
  );
}

/**
 * One recorded receipt as a row: what happened and its outcome, the label of where it happened, and the link when
 * it is a public transaction. The sentence, the full hash and the block sit behind "Details" (`open`: shown in place,
 * for rows that are already inside a disclosure).
 */
function Receipt({ badge, title, detail, hash, meta, label, url, live, testid, open = false }: { badge: { label: string; tone: DotTone }; title: string; detail: string; hash: string; meta: string; label: string; url?: string | null; live?: React.ReactNode; testid?: string; open?: boolean }) {
  const record = (
    <>
      <p>{detail}</p>
      <p className="num text-xs text-faint">
        <Mono className="text-xs">{hash}</Mono>
        <br />
        {meta}
      </p>
    </>
  );
  return (
    <li className="py-4" data-testid={testid}>
      <div className="grid gap-x-8 gap-y-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h3 className="text-[0.9375rem] font-medium text-fg">{title}</h3>
          <p className="mt-1 text-xs text-faint">{label}</p>
          {live ? <p className="mt-1 text-xs">{live}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:flex-col sm:items-end">
          <StatusDot tone={badge.tone}>{badge.label}</StatusDot>
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-fg underline underline-offset-4" data-testid="explorer-link">
              View on explorer <IconArrowUpRight size={13} />
            </a>
          ) : null}
        </div>
      </div>
      {open ? <div className="mt-2 max-w-3xl space-y-2 text-[0.8125rem] text-muted">{record}</div> : <More label="Details" className="mt-1">{record}</More>}
    </li>
  );
}
