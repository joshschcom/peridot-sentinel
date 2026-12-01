import type { ComponentProps, ReactNode } from "react";
import { IconChevronDown, IconSpinner } from "@/components/ui/icons";
import { LOG_PAGE_BLOCKS } from "@/lib/chains";
import { unscannedBlocks } from "@/lib/log-pages";
import type { ActivityFeed, LogCoverage } from "@/services/types";

/* ------------------------------------------------------------------
   Presentation bits shared by the record pages (Activity, Circuits, Evidence, Docs): a status as a small dot and a
   word, a row that unfolds, a one-line "more" disclosure and a one-line loading state. No state, no "use client":
   server and client pages both import them.
   ------------------------------------------------------------------ */

export type DotTone = "success" | "danger" | "warning" | "neutral";
const DOT: Record<DotTone, string> = { success: "bg-success", danger: "bg-danger", warning: "bg-warning", neutral: "bg-line-strong" };

/**
 * A state as a dot and a word. Green and red are for execution states; everything else is neutral or a caution.
 * `strong`: the label is the row's name (a receipt's kind), not a side note. The dot sits on the first line when
 * the label wraps.
 */
export function StatusDot({ tone = "neutral", children, className = "", strong = false }: { tone?: DotTone; children: ReactNode; className?: string; strong?: boolean }) {
  return (
    <span className={`inline-flex items-start gap-2 ${strong ? "text-[0.9375rem] font-medium text-fg" : "text-[0.8125rem] text-muted"} ${className}`}>
      <span className="flex h-[1lh] shrink-0 items-center" aria-hidden="true">
        <span className={`size-1.5 rounded-full ${DOT[tone]}`} />
      </span>
      <span className="min-w-0">{children}</span>
    </span>
  );
}

/** The list a group of rows sits in: hairlines, no box. */
export const ROWS = "divide-y divide-line border-y border-line";

/**
 * A row that unfolds. The summary is the row (name, faint sub-line, a state on the right); the detail sits under it.
 * On a phone the state moves under the name, so a long label never squeezes it.
 */
export function Fold({ title, sub, right, children, className = "", ...rest }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode; className?: string } & Omit<ComponentProps<"details">, "title" | "children" | "className">) {
  return (
    <details className={`group ${className}`} {...rest}>
      <summary className="flex min-h-13 items-center justify-between gap-4 py-3.5 text-sm">
        <span className="min-w-0">
          <span className="block font-medium group-hover:underline group-hover:underline-offset-4">{title}</span>
          {sub ? <span className="mt-0.5 block text-xs text-faint">{sub}</span> : null}
          {right ? <span className="mt-1 block sm:hidden">{right}</span> : null}
        </span>
        <span className="flex shrink-0 items-center gap-4">
          {right ? <span className="hidden sm:block">{right}</span> : null}
          <IconChevronDown size={16} className="text-faint transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="pb-5 text-sm text-muted">{children}</div>
    </details>
  );
}

/** A quiet text disclosure under a section: "How this is read", "What this means". */
export function More({ label, children, className = "", ...rest }: { label: ReactNode; children: ReactNode; className?: string } & Omit<ComponentProps<"details">, "children" | "className">) {
  return (
    <details className={`group text-[0.8125rem] ${className}`} {...rest}>
      <summary className="inline-flex min-h-8 items-center gap-1 text-faint hover:text-fg">
        {label} <IconChevronDown size={13} className="transition-transform group-open:rotate-180" />
      </summary>
      <div className="max-w-3xl space-y-2 pt-1 pb-2 text-muted">{children}</div>
    </details>
  );
}

/** Loading as one line. `data-loading` is what the check scripts wait on. */
export function Reading({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <p className={`flex items-center gap-2 text-sm text-muted ${className}`} data-loading>
      <IconSpinner size={15} /> {children}
    </p>
  );
}

const group = (value: bigint) => value.toLocaleString("en-US");

/** One short clause for inline use, e.g. "blocks 47,161,508–47,162,507 and 47,237,461–47,241,460". */
export function coverageRanges(coverage: LogCoverage): string {
  return `blocks ${coverage.ranges.map((range) => `${group(range.from)}–${group(range.to)}`).join(" and ")}`;
}

/**
 * Says exactly which blocks the on-chain events were read from, and how many in between were not read.
 * Rendered only when the scan is incomplete: a complete scan needs no caveat.
 */
export function LogCoverageText({ coverage }: { coverage: LogCoverage }) {
  const gap = unscannedBlocks(coverage.ranges);
  const first = coverage.ranges[0]!;
  const last = coverage.ranges.at(-1)!;
  return (
    <span data-ranges={coverage.ranges.length} data-gap={gap.toString()}>
      {coverage.ranges.length > 1 ? (
        <>
          On-chain events are read from the deployment block <span className="num text-fg">{group(first.from)}</span> to <span className="num text-fg">{group(first.to)}</span>, and from <span className="num text-fg">{group(last.from)}</span> to the latest block <span className="num text-fg">{group(last.to)}</span>. The <span className="num text-fg">{group(gap)}</span> blocks in between have not been read
        </>
      ) : (
        <>
          On-chain events are read from block <span className="num text-fg">{group(first.from)}</span> to <span className="num text-fg">{group(last.to)}</span>. Earlier history has not been read
        </>
      )}
      : the network&apos;s public RPC only answers event queries {LOG_PAGE_BLOCKS.toString()} blocks at a time, and this app has no indexer.
    </span>
  );
}

const rangeList = (ranges: Array<{ from: bigint; to: bigint }>) => ranges.map((range) => `${group(range.from)} to ${group(range.to)}`).join(" and ");

/**
 * Coverage of the activity list when the indexed snapshot is in play: which blocks each source covers, whether the
 * snapshot was verified against the chain, and exactly which blocks NEITHER source covers. Also rendered when the
 * union is complete, because a reader should know that part of the list comes from a shipped file.
 */
export function MergedCoverageText({ feed }: { feed: ActivityFeed }) {
  const { coverage, snapshot, scanRanges = [], gaps = [], head } = feed;
  if (!coverage || !snapshot) return null;
  const unread = gaps.reduce((sum, gap) => sum + (gap.to - gap.from + 1n), 0n);
  const first = coverage.ranges[0];
  const snapshotRange = `${group(snapshot.fromBlock)} to ${group(snapshot.toBlock)}`;
  const refreshed = snapshot.updatedAt.slice(0, 16).replace("T", " ");
  const segmented = snapshot.earlier.length > 0;
  return (
    <span data-ranges={coverage.ranges.length} data-gap={unread.toString()} data-snapshot={snapshot.state} data-snapshot-added={snapshot.added} data-snapshot-shared={snapshot.shared} data-snapshot-to={snapshot.toBlock.toString()}>
      {snapshot.state === "merged" ? (
        <>
          This list is merged from two sources. The indexed snapshot shipped with this build covers blocks <span className="num text-fg">{snapshotRange}</span>{segmented ? " in its last checked segment" : ""} (refreshed {refreshed} UTC); its last block was re-read from the chain for this page and matches. This page&apos;s own scan read blocks <span className="num text-fg">{rangeList(scanRanges)}</span>
          {head !== undefined ? <>, up to the latest block <span className="num text-fg">{group(head)}</span></> : null}. {snapshot.added} of the entries above come from the snapshot only{snapshot.shared > 0 ? `, and ${snapshot.shared} were found by both and are shown once` : ""}.{" "}
        </>
      ) : snapshot.state === "events-only" ? (
        <>
          Entries from the indexed snapshot (blocks <span className="num text-fg">{snapshotRange}</span>, last block verified against the chain) are included: {snapshot.added} come from it only. The snapshot does not index {snapshot.unindexed} of the contracts this list reads, so its range is not counted as read below. This page&apos;s own scan read blocks <span className="num text-fg">{rangeList(scanRanges)}</span>.{" "}
        </>
      ) : (
        <>
          The indexed snapshot shipped with this build (blocks <span className="num text-fg">{snapshotRange}</span>{segmented ? " in its last checked segment" : ""}) is not merged into this list: {snapshot.state === "not-canonical" ? "the block the chain has at its checkpoint is not the block the snapshot recorded" : "its checkpoint could not be re-read from the chain just now"}. Its events are still listed, with their original transaction hashes, in the historical snapshot card on this page, as previously verified evidence. Only this page&apos;s own scan is shown in this list, which read blocks <span className="num text-fg">{rangeList(scanRanges)}</span>.{" "}
        </>
      )}
      {segmented ? (
        <span data-testid="coverage-segments" data-earlier={snapshot.earlier.length} data-history-gaps={snapshot.historyGaps.length}>
          The snapshot is not one continuous range. It also has {snapshot.earlier.length === 1 ? "an earlier checked segment" : `${snapshot.earlier.length} earlier checked segments`} (blocks <span className="num text-fg">{rangeList(snapshot.earlier)}</span>), verified when it was built and not re-checked by this page. Between the segments, blocks <span className="num text-fg">{rangeList(snapshot.historyGaps)}</span> are a permanent gap: the RPC no longer served that history when the snapshot was refreshed, so events in them are missing for good.{" "}
          {snapshot.knownEmittersOnly ? "The last segment covers known emitters only: contracts a factory created during the gap may be missing from it. " : ""}
        </span>
      ) : null}
      {coverage.complete ? (
        <>Together the sources leave no block unread from the deployment block{first ? <> <span className="num text-fg">{group(first.from)}</span></> : null} to the latest block.</>
      ) : (
        <>
          Counted from the deployment block{first ? <> <span className="num text-fg">{group(first.from)}</span></> : null}, the <span className="num text-fg">{group(unread)}</span> blocks <span className="num text-fg">{rangeList(gaps)}</span> have not been read by {snapshot.state === "merged" ? "either source" : "this page"}: an action in them is not shown here{snapshot.state === "merged" ? " until the snapshot is refreshed" : ""}. The network&apos;s public RPC only answers event queries {LOG_PAGE_BLOCKS.toString()} blocks at a time, and this app has no indexer of its own.
        </>
      )}
    </span>
  );
}
