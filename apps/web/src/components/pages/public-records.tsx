"use client";
/**
 * Public testnet records that complement the live reads:
 *   MinedRejections   two MINED reverts (reverted transactions on chain), one per policy layer. Never mixed with
 *                     simulations: a simulation has no hash, a mined revert has a hash and no events.
 *   ActivitySnapshot  the contracts team's indexed event snapshot, shown as HISTORICAL data with its block range.
 *                     Its last block hash is re-read from the chain before it is called canonical, and the blocks
 *                     after it are disclosed as not covered by it.
 *   V2Portfolio       positions of the connected wallet's Sentinel v2 account, if it has one.
 */
import { useQuery } from "@tanstack/react-query";
import { Fold, More, ROWS, StatusDot } from "@/components/domain/log-coverage";
import { Mono, Notice } from "@/components/ui/core";
import { IconAlert, IconArrowUpRight, IconChevronDown } from "@/components/ui/icons";
import { useWallet } from "@/hooks/use-wallet";
import { formatAmount, formatBps } from "@/lib/amount";
import { LOG_MAX_PAGES, LOG_PAGE_BLOCKS, explorerTxUrl, xLayerTestnet } from "@/lib/chains";
import { SEGMENT_SOURCE_TEXT, coverageCheckpoint, gapReasonText } from "@/lib/activity-coverage";
import { EXPANSION } from "@/lib/expansion";
import { shortAddress, shortHash } from "@/lib/format";
import { TARGET_KIND, TARGET_LABEL } from "@/lib/chains";
import { VAULT_UI_ON } from "@/lib/strategy-context";
import { readV2Account, v2AccountOf, verifySnapshotTerminal } from "@/services/chain/expansion";
import { V2_OWNER_TARGET, readOwnerV2 } from "@/services/chain/v2-owner";
import type { Address } from "@/services/types";
import { V2_READS_ON } from "./trade";

const num = (value: bigint | number) => Number(value).toLocaleString("en-US");
const TxLink = ({ hash }: { hash: string }) => {
  const url = explorerTxUrl(xLayerTestnet.id, hash);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs break-all text-muted underline underline-offset-4 hover:text-fg">
      {shortHash(hash, 10, 8)} <IconArrowUpRight size={12} />
    </a>
  ) : (
    <Mono className="text-xs">{hash}</Mono>
  );
};

export function MinedRejections() {
  if (EXPANSION.minedRejections.status !== "ok") return null;
  const { rejections, file } = EXPANSION.minedRejections.value;
  return (
    <section id="mined-rejections" className="scroll-mt-28" data-testid="mined-rejections">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="section-title">Mined rejections</h2>
        <StatusDot tone="danger">Mined reverts</StatusDot>
      </div>
      <p className="mt-1 max-w-2xl text-sm text-muted">Two transactions that reverted on X Layer testnet (chain 1952). In each, one policy layer said no while the other said yes.</p>
      <ul className={`mt-4 ${ROWS}`}>
        {rejections.map((row) => {
          const byAccount = row.error === "AccountPolicyRejected";
          return (
            <li key={row.hash} className="grid gap-x-8 gap-y-1.5 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline" data-mined-rejection={row.error} data-hash={row.hash}>
              <div className="min-w-0">
                <h3 className="text-[0.9375rem] font-medium">{byAccount ? "Stopped by the account's policy; the market's policy allowed it" : "Stopped by the market's policy; the account's policy allowed it"}</h3>
                <p className="num mt-1 text-xs text-faint">
                  Borrow to {formatBps(row.postLtvBps)} loan-to-value · <Mono className="text-xs">{row.error}</Mono> · block {num(row.block)}
                </p>
              </div>
              <TxLink hash={row.hash} />
            </li>
          );
        })}
      </ul>
      <More label="Circuit answers and how this was decoded" className="mt-2">
        {rejections.map((row) => (
          <p key={row.hash}>
            Block {num(row.block)}: market circuit answered <Mono>{row.marketOutput}</Mono>, account circuit <Mono>{row.accountOutput}</Mono> (01 allow, 00 deny).{row.debtUnchanged ? " The debt recorded for the account is unchanged." : ""} Account <Mono>{shortAddress(row.account)}</Mono>, market {row.market}.
          </p>
        ))}
        <p>
          A reverted transaction has a hash and a failed receipt, and leaves no events. The error was decoded by replaying the same call at the parent block and at the mined block. This is different from a simulation in this app, which sends nothing and is always labelled “Simulation”. Policy circuits on testnet run on the development reference processor, not TapeOut. Source: <Mono>{file}</Mono>.
        </p>
      </More>
    </section>
  );
}

/** Events worth a line of their own. Everything else is counted, not listed. */
const NOTABLE: Record<string, string> = {
  MarketCreated: "Market created",
  AccountCreated: "Sentinel account created",
  OperatorSet: "Operator authorised (v1)",
  GrantSet: "Operator grant set (v2)",
  AutoRepayExecuted: "Auto-repay executed by an operator",
  SwapSettled: "Swap settled (v2, mock venue)",
  VaultSettled: "Vault operation settled (mock vault)",
};

export function ActivitySnapshot() {
  const snapshot = EXPANSION.snapshot.status === "ok" ? EXPANSION.snapshot.value : null;
  const terminal = useQuery({ queryKey: ["snapshot-terminal", snapshot?.toBlockHash], queryFn: () => verifySnapshotTerminal(snapshot!.toBlock, snapshot!.toBlockHash), enabled: snapshot !== null && V2_READS_ON, staleTime: 60_000, retry: 1 });
  if (!snapshot) return null;
  const notable = snapshot.events.filter((event) => NOTABLE[event.eventName]);
  const { segments, gaps } = snapshot.coverage;
  const transactions = new Set(snapshot.events.map((event) => event.transactionHash)).size;
  // The contracts team's helper decides: the observed hash at the checkpoint, or null when it could not be read.
  const checkpoint = !V2_READS_ON || terminal.isPending ? null : coverageCheckpoint(snapshot.coverage, terminal.data ? terminal.data.hash : null).checkpoint;
  const state = !V2_READS_ON ? "unchecked" : checkpoint === null ? "checking" : checkpoint === "matches" ? "canonical" : checkpoint === "conflict" ? "not-canonical" : "unchecked";
  // Blocks newer than the snapshot: the live scan on this page reads the most recent pages; anything older is a gap.
  const liveTailFrom = terminal.data ? terminal.data.head - LOG_PAGE_BLOCKS * BigInt(LOG_MAX_PAGES) + 1n : null;
  const gap = terminal.data && liveTailFrom !== null && liveTailFrom > snapshot.toBlock + 1n ? { from: snapshot.toBlock + 1n, to: liveTailFrom - 1n } : null;
  return (
    <section id="snapshot" className="scroll-mt-28" data-testid="activity-snapshot" data-state={state} data-from={snapshot.fromBlock.toString()} data-to={snapshot.toBlock.toString()} data-events={snapshot.events.length}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        {/* More than one segment is never shown as one range: the title then counts the segments instead. */}
        <h2 className="section-title">{segments.length === 1 ? `Indexed events, blocks ${num(snapshot.fromBlock)} to ${num(snapshot.toBlock)}` : `Indexed events in ${segments.length} checked segments`}</h2>
        <StatusDot tone={state === "canonical" ? "success" : state === "not-canonical" ? "danger" : "neutral"}>{state === "canonical" ? "Range end verified" : state === "not-canonical" ? "Checkpoint conflict" : state === "checking" ? "Checking…" : "Not checked"}</StatusDot>
      </div>
      <p className="mt-1 max-w-2xl text-sm text-muted">Historical snapshot of X Layer testnet (chain 1952), built off-line and shipped with this build. It is history, not a live feed.</p>
      {/* The events are previously verified evidence in every state: they stay listed with their original hashes. */}
      {state === "not-canonical" ? (
        <Notice tone="danger" icon={<IconAlert size={18} />} title="The chain's block at the snapshot's checkpoint is not the block the snapshot recorded" className="mt-4" data-testid="snapshot-conflict">
          The snapshot&apos;s events are kept as previously verified evidence, with their original transaction hashes. They are not merged into the live list above, and this page does not claim that the chain it reads now contains them.
        </Notice>
      ) : state === "unchecked" && V2_READS_ON ? (
        <p className="mt-3 max-w-2xl text-sm text-muted" data-testid="snapshot-unchecked">The snapshot&apos;s checkpoint could not be compared with the chain just now. Its events are previously verified evidence with their original transaction hashes; they are not merged into the live list above until the checkpoint has been read.</p>
      ) : null}
      <p className="num mt-3 text-sm" data-testid="snapshot-coverage">
        {num(snapshot.events.length)} events in {num(transactions)} transactions, in {segments.length === 1 ? "one checked segment" : `${segments.length} checked segments that are not one continuous range`}, refreshed {snapshot.updatedAt.slice(0, 16).replace("T", " ")} UTC.
      </p>
      <div className={`mt-4 ${ROWS}`}>
        <Fold title="Coverage and gaps" sub={`${segments.length === 1 ? "One checked segment" : `${segments.length} checked segments`} · ${gaps.length === 0 ? "no stated gap" : gaps.length === 1 ? "1 stated gap" : `${gaps.length} stated gaps`}`}>
          <div className="space-y-4">
            <p className="max-w-3xl">
              {state === "canonical" ? "The hash of its last block was just re-read from the chain and matches." : state === "checking" ? "Its last block is being checked against the chain." : state === "not-canonical" ? "" : "Its last block could not be checked against the chain from this page."}{" "}
              {terminal.data ? (
                gap ? (
                  <span data-testid="snapshot-gap" data-gap={(gap.to - gap.from + 1n).toString()}>
                    Blocks {num(gap.from)} to {num(gap.to)} ({num(gap.to - gap.from + 1n)} blocks) are newer than the snapshot and older than the live scan on this page: events in them are not shown anywhere here until the snapshot is refreshed.
                  </span>
                ) : (
                  <span data-testid="snapshot-gap" data-gap="0">The live scan on this page starts before the snapshot ends, so no block is left unread between them.</span>
                )
              ) : null}
            </p>
            <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
              <div>
                <h3 className="text-[0.8125rem] font-medium text-fg">Checked segments</h3>
                <ul className="mt-1.5 space-y-1.5 text-[0.8125rem] text-muted" data-testid="snapshot-segments" data-segments={segments.length}>
                  {segments.map((segment) => (
                    <li key={segment.from.toString()} data-segment={`${segment.from}-${segment.to}`} data-source-coverage={segment.sourceCoverage}>
                      <span className="num text-fg">
                        Blocks {num(segment.from)} to {num(segment.to)}
                      </span>
                      : {SEGMENT_SOURCE_TEXT[segment.sourceCoverage]}. Ends at block hash <Mono>{shortHash(segment.toBlockHash)}</Mono>
                      {segment.fromBlockHash ? (
                        <>
                          , re-anchored at <Mono>{shortHash(segment.fromBlockHash)}</Mono>
                        </>
                      ) : null}
                      .
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="text-[0.8125rem] font-medium text-fg">Gaps the snapshot states</h3>
                <ul className="mt-1.5 space-y-1.5 text-[0.8125rem] text-muted" data-testid="snapshot-gaps" data-gaps={gaps.length}>
                  {gaps.length === 0 ? <li>None.</li> : null}
                  {gaps.map((entry) => (
                    <li key={entry.from.toString()} data-stated-gap={`${entry.from}-${entry.to}`} data-reason={entry.permanent ? "history-unavailable" : "other"}>
                      <span className={entry.permanent ? "num text-danger" : "num text-fg"}>
                        Blocks {num(entry.from)} to {num(entry.to)}
                      </span>{" "}
                      ({num(entry.to - entry.from + 1n)} blocks): {gapReasonText(entry.reason, snapshot.confirmations)}.
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <p className="max-w-3xl text-xs text-faint">
              Reverted transactions emit no events, so they are never in a snapshot: see the mined rejections. Off-chain keeper reports are a separate source and are not part of it. Your own entries are merged into the list at the top of this page when the checkpoint matches the chain. Source: <Mono className="text-xs">{snapshot.file}</Mono>.
            </p>
          </div>
        </Fold>
        <Fold title="Notable events" sub="Markets, accounts, grants, auto-repays and settlements" right={<span className="num text-[0.8125rem] text-muted">{num(notable.length)}</span>}>
          <ul className="divide-y divide-line border-t border-line">
            {notable.map((event) => (
              <li key={`${event.transactionHash}-${event.logIndex}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5" data-snapshot-event={event.eventName} data-hash={event.transactionHash}>
                <span className="text-fg">
                  {NOTABLE[event.eventName]} <span className="num text-xs text-faint">· block {num(event.blockNumber)} · {event.contract}</span>
                </span>
                <TxLink hash={event.transactionHash} />
              </li>
            ))}
          </ul>
        </Fold>
        <details className="group" data-testid="snapshot-all-events">
          <summary className="flex min-h-13 items-center justify-between gap-4 py-3.5 text-sm">
            <span className="min-w-0">
              <span className="block font-medium group-hover:underline group-hover:underline-offset-4">Every event in the snapshot</span>
              <span className="mt-0.5 block text-xs text-faint">With its original transaction hash. {num(snapshot.events.length - notable.length)} are interest accrual, transfers, price updates and registrations.</span>
            </span>
            <span className="flex shrink-0 items-center gap-4">
              <span className="num text-[0.8125rem] text-muted">{num(snapshot.events.length)}</span>
              <IconChevronDown size={16} className="text-faint transition-transform group-open:rotate-180" />
            </span>
          </summary>
          <ul className="mb-5 max-h-96 divide-y divide-line overflow-auto border-y border-line text-[0.8125rem]">
            {snapshot.events.map((event) => (
              <li key={`${event.transactionHash}-${event.logIndex}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2" data-recorded-event={event.eventName} data-hash={event.transactionHash}>
                <span className="min-w-0 break-words">
                  {event.eventName} <span className="num text-faint">· block {num(event.blockNumber)} · {event.contract}</span>
                </span>
                <Mono className="text-xs break-all text-faint">{event.transactionHash}</Mono>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </section>
  );
}

/**
 * The connected wallet's own v2 accounts through the build's owner target (`accountOf(wallet)` at each factory):
 * the base account on the local chain, and the vault account wherever the vault is offered. Same read as Trade.
 */
function OwnerV2Portfolio({ base }: { base: boolean }) {
  const wallet = useWallet();
  const target = V2_OWNER_TARGET;
  const owner = target && wallet.status === "connected" && wallet.chainId === target.chainId ? (wallet.address as Address) : null;
  const state = useQuery({ queryKey: ["v2-owner", target?.chainId, owner], queryFn: () => readOwnerV2(target!, owner!), enabled: target !== null && owner !== null, staleTime: 15_000, retry: 1 });
  if (!target || !owner) return null;
  const data = state.data;
  const account = base ? (data?.base ?? null) : null;
  const vault = target.vault ? (data?.vault ?? null) : null;
  const { wokb, usdc } = target.tokens;
  const shown = (base ? 1 : 0) + (target.vault ? 1 : 0);
  if (shown === 0) return null;
  return (
    <div className="mt-6 text-sm" data-testid="portfolio-v2-owner" data-state={state.isPending ? "loading" : state.isError ? "error" : account || vault ? "account" : "none"} data-account={account?.account ?? ""} data-vault-account={vault?.account ?? ""}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{base ? "Sentinel v2 accounts" : "Sentinel v2 vault account"}</h3>
        <span className="text-xs text-faint">
          {TARGET_LABEL} · mock tokens{base ? ", venue" : ""}
          {target.vault ? " and vault" : ""}
        </span>
      </div>
      {state.isPending ? (
        <p className="mt-2 text-muted">Reading…</p>
      ) : state.isError ? (
        <p className="mt-2 text-danger">Your v2 accounts could not be read. Nothing is shown in their place.</p>
      ) : !account && !vault ? (
        <p className="mt-2 text-muted">{base ? "This wallet has no Sentinel v2 account on this chain." : "This wallet has no vault account."} One can be created on <a href="/trade" className="underline underline-offset-4">Trade</a>.</p>
      ) : (
        <table className="num mt-2 w-full border-y border-line text-left">
          <tbody className="divide-y divide-line">
            {account ? (
              <>
                <tr data-portfolio-row="v2-idle">
                  <th scope="row" className="py-3 pr-3 font-normal text-muted">Idle tokens in the v2 account</th>
                  <td className="py-3 text-right font-medium">
                    {formatAmount(account.idleWokb, wokb.decimals)} {wokb.symbol} · {formatAmount(account.idleUsdc, usdc.decimals)} {usdc.symbol}
                    {data?.collateral && account.idleCollateral !== null ? ` · ${formatAmount(account.idleCollateral, data.collateral.decimals)} ${data.collateral.symbol}` : ""}
                  </td>
                </tr>
                <tr data-portfolio-row="v2-lending">
                  <th scope="row" className="py-3 pr-3 font-normal text-muted">Peridot lending (v2 adapter)</th>
                  <td className="py-3 text-right font-medium">
                    <LendingExposure shares={account.collateralShares} debt={account.debtRaw} />
                  </td>
                </tr>
                <tr data-portfolio-row="v2-operators">
                  <th scope="row" className="py-3 pr-3 font-normal text-muted">Operators listed by the account</th>
                  <td className="py-3 text-right font-medium">{account.operators.length === 0 ? "None" : account.operators.map((operator) => shortAddress(operator)).join(", ")}</td>
                </tr>
              </>
            ) : base ? (
              <tr data-portfolio-row="v2-none">
                <th scope="row" className="py-3 pr-3 font-normal text-muted">Sentinel v2 account</th>
                <td className="py-3 text-right text-faint">None on this chain</td>
              </tr>
            ) : null}
            {target.vault ? (
              vault ? (
                <tr data-portfolio-row="v2-vault" data-shares={vault.shares.toString()} data-idle={vault.idleAsset.toString()}>
                  <th scope="row" className="py-3 pr-3 font-normal text-muted">Vault account (mock ERC-4626 vault, no yield)</th>
                  <td className="py-3 text-right font-medium">
                    {formatAmount(vault.shares, target.vault.shareDecimals)} shares, a claim on {formatAmount(vault.claimAssets, target.vault.asset.decimals)} {target.vault.asset.symbol} · idle {formatAmount(vault.idleAsset, target.vault.asset.decimals)} {target.vault.asset.symbol}
                  </td>
                </tr>
              ) : (
                <tr data-portfolio-row="v2-vault-none">
                  <th scope="row" className="py-3 pr-3 font-normal text-muted">Vault account</th>
                  <td className="py-3 text-right text-faint">None</td>
                </tr>
              )
            ) : null}
          </tbody>
        </table>
      )}
      {account || vault ? (
        <p className="mt-2 text-xs text-faint">
          {account ? <>Account <Mono>{shortAddress(account.account)}</Mono>, read at block {num(account.block.number)}. </> : null}
          {vault ? <>Vault account <Mono>{shortAddress(vault.account)}</Mono>. </> : null}
          Separate from your v1 accounts; no combined health figure. Manage on <a href="/trade" className="underline underline-offset-4">Trade</a>.
        </p>
      ) : null}
    </div>
  );
}

/**
 * What a v2 account has in Peridot lending. The account reports share and debt counts in raw units whose scale this
 * page does not know, so it says what is there in words and keeps the exact raw numbers on hover and in the markup.
 */
function LendingExposure({ shares, debt }: { shares: bigint; debt: bigint }) {
  return (
    <span data-shares={shares.toString()} data-debt={debt.toString()} title={`collateral shares ${shares.toString()} · debt ${debt.toString()} (raw units, as the account reports them)`}>
      {shares > 0n ? "Collateral supplied" : "No collateral"} · {debt > 0n ? "debt outstanding" : "no debt"}
    </span>
  );
}

/** The connected wallet's Sentinel v2 account, when the build has a v2 manifest and the wallet owns one. */
export function V2Portfolio() {
  // The local chain has its own v2 deployment: both accounts come from the owner target.
  if (TARGET_KIND === "local") return <OwnerV2Portfolio base />;
  return (
    <>
      <TestnetV2Portfolio />
      {VAULT_UI_ON ? <OwnerV2Portfolio base={false} /> : null}
    </>
  );
}

function TestnetV2Portfolio() {
  const wallet = useWallet();
  const manifest = EXPANSION.manifest.status === "ok" ? EXPANSION.manifest.value : null;
  const owner = wallet.status === "connected" ? (wallet.address as Address) : null;
  const state = useQuery({
    queryKey: ["v2-portfolio", owner],
    queryFn: async () => {
      const account = await v2AccountOf(manifest!, owner!);
      return account ? readV2Account(manifest!, account) : null;
    },
    enabled: manifest !== null && owner !== null && V2_READS_ON,
    staleTime: 30_000,
    retry: 1,
  });
  if (!manifest || !V2_READS_ON || !owner) return null;
  const data = state.data;
  const { wokb, usdc } = manifest.tokens;
  return (
    <div className="mt-6 text-sm" data-testid="portfolio-v2" data-state={state.isPending ? "loading" : state.isError ? "error" : data ? "account" : "none"} data-account={data?.account ?? ""}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">Sentinel v2 account</h3>
        <span className="text-xs text-faint">Testnet · mock tokens and venue</span>
      </div>
      {state.isPending ? (
        <p className="mt-2 text-muted">Reading…</p>
      ) : state.isError ? (
        <p className="mt-2 text-danger">Your v2 account could not be read from the public testnet RPC. Nothing is shown in its place.</p>
      ) : !data ? (
        <p className="mt-2 text-muted">This wallet has no Sentinel v2 account.</p>
      ) : (
        <table className="num mt-2 w-full border-y border-line text-left">
          <tbody className="divide-y divide-line">
            <tr data-portfolio-row="v2-idle">
              <th scope="row" className="py-3 pr-3 font-normal text-muted">Idle tokens in the account</th>
              <td className="py-3 text-right font-medium">
                {formatAmount(data.idleWokb, wokb.decimals)} {wokb.symbol} · {formatAmount(data.idleUsdc, usdc.decimals)} {usdc.symbol}
              </td>
            </tr>
            <tr data-portfolio-row="v2-lending">
              <th scope="row" className="py-3 pr-3 font-normal text-muted">Peridot lending (v2 adapter)</th>
              <td className="py-3 text-right font-medium">
                <LendingExposure shares={data.collateralShares} debt={data.debtRaw} />
              </td>
            </tr>
            <tr data-portfolio-row="v2-operators">
              <th scope="row" className="py-3 pr-3 font-normal text-muted">Operators listed by the account</th>
              <td className="py-3 text-right font-medium">{data.operators.length === 0 ? "None" : data.operators.map((operator) => shortAddress(operator)).join(", ")}</td>
            </tr>
          </tbody>
        </table>
      )}
      {data ? (
        <p className="mt-2 text-xs text-faint">
          Account <Mono>{shortAddress(data.account)}</Mono>, read at block {num(data.block.number)}. Separate from your v1 accounts; no combined health figure. Swaps are on <a href="/trade" className="underline underline-offset-4">Trade</a>.
        </p>
      ) : null}
    </div>
  );
}
