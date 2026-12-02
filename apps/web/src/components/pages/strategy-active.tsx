"use client";
/**
 * Strategies that are in force on the connected wallet's accounts, read from the chain: the auto-repay trigger and
 * operator authorisations of each v1 account, and the swap grants of a v2 account. A grant carries no template
 * identity, so a row says "matches the template by shape" at most. Budgets are what the contracts report as
 * remaining; nothing is estimated, and there is no performance figure anywhere.
 */
import Link from "next/link";
import { LogCoverageText } from "@/components/domain/log-coverage";
import { ACTIVE_STATUS_LABEL, ACTIVE_STATUS_TONE, type ActiveStrategy, operatorText, useActiveStrategies } from "@/components/domain/strategy-bits";
import { Badge, ButtonLink, ExampleTag, Mono, Skeleton } from "@/components/ui/core";
import { IconChevronDown, IconSpinner } from "@/components/ui/icons";
import { shortAddress } from "@/lib/format";

/** Status as a dot and a word on the Strategies page. Green only for a grant that can act right now. */
const STATUS_DOT: Record<ActiveStrategy["status"], string> = { active: "bg-success", expired: "bg-warning", spent: "bg-line-strong", "trigger-off": "bg-warning" };

export function ActiveStrategies({ compact = false, art, market, onAgentPage=false }: { compact?: boolean; onAgentPage?:boolean; art?: React.ReactNode; market?: string }) {
  const all = useActiveStrategies();
  // `market`: the Manage view lists one v1 account's authorisations only (a v1 row id is `v1:<market>:<operator>`).
  const state = market ? { ...all, strategies: all.strategies.filter((entry) => entry.id.startsWith(`v1:${market}:`)) } : all;
  const partial = Boolean(state.v1Partial || (!market && state.v2 === "error"));
  const emptyDescription = partial
    ? "No strategy appeared in the available records. Additional authorizations may exist."
    : state.hasAccount
      ? "No operator is authorised on your accounts. Nothing can act for you."
      : "You have no Sentinel account yet, so there is nothing an operator could act on.";
  return (
    // No box in either variant: a heading and quiet rows. Compact (the Portfolio overview) keeps its own wording.
    <section id="active" className="scroll-mt-28" data-testid="active-strategies" data-count={state.loading ? "" : state.strategies.length} data-v2={state.v2}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="section-title">{compact ? "Active strategies" : market ? "Strategies on this account" : "My strategies"}</h2>
        <div className="flex items-center gap-3">
          {state.strategies.some((entry) => entry.example) ? <ExampleTag /> : null}
          {compact && <Link href="/strategies#active" className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">My strategies</Link>}
        </div>
      </div>
      {state.loading ? (
        compact ? (
          <Skeleton className="mt-3 h-16" />
        ) : (
          <p className="mt-3 flex items-center gap-2 border-y border-line py-4 text-sm text-muted">
            <IconSpinner size={15} /> Reading your accounts…
          </p>
        )
      ) : state.unavailable ? (
        compact ? (
          <p className="mt-3 border-y border-line py-4 text-sm text-muted">{state.unavailable}</p>
        ) : (
          <Empty art={art} title="Nothing to show yet">
            {state.unavailable}
          </Empty>
        )
      ) : state.strategies.length === 0 ? (
        compact ? (
          <div className="mt-3 border-y border-line py-4" data-testid="active-strategies-empty">
            <p className="text-sm text-muted">{emptyDescription}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <ButtonLink href="/strategies#create" size="sm">Create a strategy</ButtonLink>
              <ButtonLink href="/discover" size="sm" variant="secondary">Discover strategies</ButtonLink>
            </div>
          </div>
        ) : (
          <Empty art={art} title={partial ? "Strategy history is incomplete" : "No active strategy"} data-testid="active-strategies-empty">
            {emptyDescription}
          </Empty>
        )
      ) : (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {state.strategies.map((entry) => (
            <StrategyRow key={entry.id} entry={entry} compact={compact} />
          ))}
        </ul>
      )}
      {state.v1Partial ? (
        compact ? (
          <p className="mt-2 text-xs text-warning" data-testid="active-strategies-partial">
            {state.v1Partial.failed ? "The operator list of a v1 account could not be read from the chain's events just now." : "Operators of a v1 account are found from events in the blocks this app has read, which is not the account's whole history."} An authorisation granted in unread blocks would not be listed here.{" "}
            {/* The overview keeps the caveat and leaves the block ranges to Strategies. */}
            <Link href="/strategies#active" className="text-muted underline underline-offset-4">
              Blocks read
            </Link>
          </p>
        ) : (
          // The caveat stays in one visible line; which blocks were read is one tap away.
          <details className="group mt-2 text-[0.8125rem]" data-testid="active-strategies-partial">
            <summary className="inline-flex min-h-8 items-center gap-1 text-warning">
              {state.v1Partial.failed ? "The operator list of a v1 account could not be read just now." : "Found in the blocks read so far: a grant from unread blocks is not listed."}
              <IconChevronDown size={13} className="shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <p className="max-w-2xl pb-1 text-muted">
              Operators of a v1 account are found from events, which is not the account&apos;s whole history. An authorisation granted in unread blocks would not be listed here.
              {state.v1Partial.coverage ? (
                <>
                  {" "}
                  <LogCoverageText coverage={state.v1Partial.coverage} />
                </>
              ) : null}
            </p>
          </details>
        )
      ) : null}
      {state.v1Partial && !onAgentPage && <Link href="/strategies/agent#lending-permissions" className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">Check an operator’s current lending permission</Link>}
      {state.v2 === "error" ? <p className="mt-2 text-xs text-warning">Your Sentinel v2 account could not be read from the public testnet RPC, so its grants are not listed. That does not mean there are none.</p> : null}
    </section>
  );
}

/** Strategies page only: one calm block with the reason, one way forward, and the illustration when the route passes it. */
function Empty({ title, children, art, ...rest }: { title: string; children: React.ReactNode; art?: React.ReactNode } & Omit<React.ComponentProps<"div">, "title" | "children">) {
  return (
    <div className="mt-3 flex flex-col gap-8 border-y border-line py-8 sm:flex-row sm:items-center sm:justify-between sm:py-10" {...rest}>
      <div className="min-w-0">
        <h3 className="text-xl font-semibold tracking-tight">{title}</h3>
        <p className="mt-1.5 max-w-md text-sm text-muted [overflow-wrap:anywhere]">{children}</p>
        <p className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <Link href="/strategies?create=1" className="font-medium underline underline-offset-4">
            Create a strategy
          </Link>
          <Link href="/discover" className="font-medium underline underline-offset-4">
            Discover strategies
          </Link>
        </p>
      </div>
      {art ? <div className="w-full max-w-64 shrink-0 sm:w-64">{art}</div> : null}
    </div>
  );
}

function StrategyRow({ entry, compact }: { entry: ActiveStrategy; compact: boolean }) {
  const attrs = { "data-active-strategy": entry.id, "data-status": entry.status, "data-budget-left": entry.budgetLeftRaw.toString() };
  if (!compact) {
    // Strategies: name and status on the left, the remaining budget on the right, who and where one tap away.
    return (
      <li className="py-4 text-sm" {...attrs}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="font-medium">{entry.title}</h3>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.8125rem] text-muted">
              <span className="inline-flex items-center gap-1.5 text-fg">
                <span className={`size-1.5 shrink-0 rounded-full ${STATUS_DOT[entry.status]}`} aria-hidden="true" />
                {ACTIVE_STATUS_LABEL[entry.status]}
              </span>
              <span>{entry.accountKind}</span>
            </p>
          </div>
          <div className="num shrink-0 text-right">
            <p className="font-medium">
              {entry.budgetLeft}
              {entry.budgetOf ? <span className="font-normal text-muted"> of {entry.budgetOf}</span> : null}
            </p>
            <p className="mt-0.5 text-[0.8125rem] text-faint">budget left</p>
          </div>
        </div>
        <p className="num mt-2 text-[0.8125rem] text-muted">
          {entry.operations}
          {entry.trigger !== null ? ` · Trigger: ${entry.trigger}` : ""} · Ends {entry.expires}
        </p>
        <div className="mt-1 flex flex-wrap items-start justify-between gap-x-4">
          <details className="group min-w-0 text-[0.8125rem]">
            <summary className="inline-flex min-h-8 items-center gap-1 text-faint hover:text-fg">
              Operator and account <IconChevronDown size={13} className="transition-transform group-open:rotate-180" />
            </summary>
            <p className="max-w-2xl pb-1 text-muted">
              {entry.where}. Operator <Mono>{operatorText(entry.operator)}</Mono>
              {entry.account ? (
                <>
                  {" "}
                  on account <Mono>{shortAddress(entry.account)}</Mono>
                </>
              ) : null}
              . {entry.shapeNote}
            </p>
          </details>
          <Link href={entry.href} className="inline-flex min-h-8 items-center font-medium underline underline-offset-4">
            Manage or revoke
          </Link>
        </div>
      </li>
    );
  }
  return (
    <li className="py-4 text-sm" {...attrs}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{entry.title}</span>
          <Badge tone={ACTIVE_STATUS_TONE[entry.status]}>{ACTIVE_STATUS_LABEL[entry.status]}</Badge>
          <Badge tone="outline">{entry.accountKind}</Badge>
        </div>
        <Link href={entry.href} className="text-sm font-medium underline underline-offset-4">
          Manage or revoke
        </Link>
      </div>
      <dl className="num mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
        <Cell label="Operator may">{entry.operations}</Cell>
        <Cell label="Budget left">
          {entry.budgetLeft}
          {entry.budgetOf ? <span className="text-muted"> of {entry.budgetOf}</span> : null}
        </Cell>
        <Cell label={entry.trigger !== null ? "Trigger" : "Where"}>{entry.trigger ?? entry.where}</Cell>
        <Cell label="Ends">{entry.expires}</Cell>
      </dl>
    </li>
  );
}

function Cell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.8125rem] text-muted">{label}</dt>
      <dd className="mt-0.5 break-words">{children}</dd>
    </div>
  );
}
