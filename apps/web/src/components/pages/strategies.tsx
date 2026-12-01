"use client";
/**
 * Strategies (DECISIONS D23): what software may do for your accounts, and how you start and stop it. This page
 * absorbed the former Automate page; /automate redirects here. One route, three views, chosen by the URL (run 11):
 *
 *   /strategies                      the short default: my strategies, the emergency stop, recent agent activity;
 *   /strategies?create=1&step=<s>    the create wizard, one step at a time (1 strategy, 2 limits, 3 execution method,
 *                                    4 review and authorise; `step=import` loads a shared strategy). `?template=` and
 *                                    `?published=` open it as well, and so do the old `#create` and `#import` links;
 *   /strategies?market=<id>          manage one account: its strategies, the full emergency stop, and the manual
 *                                    operator and trigger tool behind a disclosure.
 *
 * Three execution modes, each labelled with what this build can actually do (DECISIONS D12, D13, D15, D23):
 *   rule-based            the auto-repay trigger and a repay-only operator, enforced by the account contract;
 *   bring your own agent  Sentinel Connect (MCP): agent-directed, on testnet, only while the recorded run is in the build;
 *   Peridot-hosted AI     PLANNED. No hosted model runs anywhere in this build.
 */
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { isAddress } from "viem";
import { LogCoverageText, coverageRanges } from "@/components/domain/log-coverage";
import { marketTitle, tokenAmount } from "@/components/domain/market-bits";
import { SourceTag } from "@/components/domain/policy-card";
import { TxFeedback } from "@/components/domain/tx-feedback";
import { ActiveStrategies } from "./strategy-active";
import { Budgets } from "./strategy-budgets";
import { STRATEGY_STEPS, StrategyBuilder, type StrategyStep } from "./strategy-builder";
import { Disclosures } from "@/components/domain/disclosures";
import { MainnetAreaNotice } from "@/components/domain/mainnet-pilot";
import { V2EmergencyStop } from "./v2-stop";
import Link from "next/link";
import { Button, ButtonLink, ExampleTag, Mono } from "@/components/ui/core";
import { IconChevronDown, IconLock, IconSpinner } from "@/components/ui/icons";
import { useChainTx } from "@/hooks/use-chain-tx";
import { useAccounts, useMarket, useMarkets } from "@/hooks/use-data";
import { useEnvironment } from "@/hooks/use-environment";
import { useWriteGate } from "@/hooks/use-wallet";
import { formatAmount, formatBps } from "@/lib/amount";
import { AVAILABILITY_LABEL, type Availability } from "@/lib/brand";
import { TARGET_KIND, WRITE_CHAIN_ID, explorerTxUrl } from "@/lib/chains";
import { CONNECT, CONNECT_STATUS_LABEL, connectVerified } from "@/lib/connect";
import { formatDay, shortAddress, shortHash } from "@/lib/format";
import { Op } from "@/lib/policy";
import { services } from "@/services";
import { emergencyStopPlan } from "@/services/chain/plans";
import { readAutoRepays, readStopState } from "@/services/chain/reads";
import type { Address, Market, SentinelAccount } from "@/services/types";
import { Automation } from "./automation";
import { KeeperPanel } from "./keeper-panel";

/**
 * Availability of each mode in THIS build. "live" for rule-based holds only while accounts are read from the chain.
 * Sentinel Connect is "live" (shown as "Available on testnet (agent-directed)") only while the build contains the
 * recorded public testnet run and a tool catalogue with exactly one executing tool (src/lib/connect.ts).
 */
const CONNECT_AVAILABILITY: Availability = connectVerified() ? "live" : "development";
const HOSTED_AVAILABILITY: Availability = "planned";
/** Status as a dot and a word. Green only for what runs on this deployment; a hollow dot for what is planned. */
const DOT: Record<Availability, string> = { live: "bg-success", development: "bg-warning", planned: "border border-line-strong" };

function AvailabilityStatus({ status, label }: { status: Availability; label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[0.8125rem] text-muted">
      <span className={`size-1.5 shrink-0 rounded-full ${DOT[status]}`} aria-hidden="true" />
      {label ?? AVAILABILITY_LABEL[status]}
    </span>
  );
}

const TEXT_LINK = "font-medium underline underline-offset-4";
const DISCLOSURE = "inline-flex min-h-8 items-center gap-1 text-faint hover:text-fg";

export function Strategies({ art }: { art?: React.ReactNode }) {
  const { isMainnet } = useEnvironment();
  if (isMainnet) {
    return (
      <MainnetAreaNotice
        area="strategies"
        extra={<ButtonLink href="/strategies/agent" variant="secondary">Plan agent permissions</ButtonLink>}
        eyebrow="Personal"
        title="Strategies"
        description="Review, adopt, configure, and revoke bounded Sentinel strategies."
        summary="Strategy adoption, operator grants, rule triggers, and emergency revocations run on verified Sentinel contracts on X Layer Testnet (1952). Mainnet strategy adoption and public mainnet Sentinel accounts are disabled."
        whatIsDisabled={[
          "Adopting or signing debt-protection and restricted-swap strategies on X Layer Mainnet (196).",
          "Granting mainnet operators, setting auto-repay triggers, or publishing to a mainnet strategy registry.",
          "Public mainnet deposits (the mainnet swap pilot is restricted and founder-funded only).",
        ]}
      />
    );
  }
  return <TestnetStrategies art={art} />;
}

const PAGE_LABEL = "text-[0.9375rem] font-medium text-muted";
const CREATE_HREF = "/strategies?create=1";
const IMPORT_HREF = "/strategies?create=1&step=import";

function TestnetStrategies({ art }: { art?: React.ReactNode }) {
  const accounts = useAccounts();
  const markets = useMarkets();
  const params = useSearchParams();
  const chain = services.account.source === "chain";
  const list = accounts.data?.status === "ok" ? accounts.data.value : [];
  // A link that names a template or a publication is a link into the wizard, with or without `create=1`.
  const creating = params.get("create") === "1" || params.has("template") || params.has("published");
  // One account per market. `?market=<id>` selects it and opens the Manage view.
  const selected = params.get("market");
  const view = creating ? "create" : selected !== null ? "manage" : "home";
  const account = list.find((entry) => selected !== null && entry.marketId.toLowerCase() === selected.toLowerCase()) ?? list[0] ?? null;
  const choose = (marketId: string) => {
    window.history.replaceState(null, "", `?market=${marketId}${window.location.hash}`);
  };
  const label = (entry: SentinelAccount) => {
    const market = markets.data?.status === "ok" ? markets.data.value.find((m) => m.id === entry.marketId) : undefined;
    return market ? `${marketTitle(market)}, market #${market.index}` : entry.marketId;
  };
  const marketOf = (entry: SentinelAccount) => (markets.data?.status === "ok" ? (markets.data.value.find((m) => m.id === entry.marketId) ?? null) : null);
  const ruleBased: Availability = chain ? "live" : "development";

  // Old links: `/strategies#create` and `/strategies#import` open the wizard. The hash is only known in the browser.
  useEffect(() => {
    const legacy = () => {
      const hash = window.location.hash;
      if (hash !== "#create" && hash !== "#import") return;
      const next = new URLSearchParams(window.location.search);
      next.set("create", "1");
      if (hash === "#import") next.set("step", "import");
      window.history.replaceState(null, "", `${window.location.pathname}?${next.toString()}`);
    };
    legacy();
    window.addEventListener("hashchange", legacy);
    return () => window.removeEventListener("hashchange", legacy);
  }, []);

  // The wizard step lives in the URL. A link that already names what to adopt opens at the review; a new strategy at step 1.
  const asked = params.get("step");
  const step: StrategyStep = STRATEGY_STEPS.includes(asked as StrategyStep) ? (asked as StrategyStep) : params.has("template") || params.has("published") ? "4" : "1";
  const toStep = (next: StrategyStep) => {
    const query = new URLSearchParams(window.location.search);
    query.set("create", "1");
    query.set("step", next);
    window.history.pushState(null, "", `${window.location.pathname}?${query.toString()}`);
    window.scrollTo(0, 0);
  };

  if (view === "create") {
    return (
      <div className="space-y-12" data-testid="automate" data-page="strategies" data-view="create">
        <StrategyBuilder
          step={step}
          onStep={toStep}
          closeHref={selected !== null ? `/strategies?market=${selected}` : "/strategies"}
          execution={
            <ul className="divide-y divide-line border-y border-line" id="modes" data-testid="automation-modes">
              <Mode
                mode="rule-based"
                name="Rule-based"
                status={ruleBased}
                statusLabel={chain ? (TARGET_KIND === "testnet" ? "Available on testnet" : "Available on the local chain") : undefined}
                statusNote={chain ? null : "Example data in this build"}
                body="A keeper you run repays debt from the account's idle funds once your trigger is met."
              />
              <ConnectMode />
              <li id="hosted" className="py-3.5 text-[0.8125rem] text-faint" data-mode="hosted" data-availability={HOSTED_AVAILABILITY}>
                <span className="text-muted">Peridot-hosted AI · {AVAILABILITY_LABEL[HOSTED_AVAILABILITY]}.</span> This mode does not exist yet: no hosted model runs in this app.
              </li>
            </ul>
          }
        />
        <Disclosures className="mx-auto max-w-xl" />
      </div>
    );
  }

  const actions = (
    <div className="flex shrink-0 flex-wrap items-center gap-2">
      {services.account.source === "fixture" ? <SourceTag source="fixture" /> : null}
      {view === "manage" ? (
        <ButtonLink href="/strategies" variant="secondary" data-testid="strategies-all">
          All strategies
        </ButtonLink>
      ) : (
        <>
          <ButtonLink href={IMPORT_HREF} variant="ghost" data-testid="import-strategy">
            Import
          </ButtonLink>
          <ButtonLink href="/discover" variant="secondary">
            Discover
          </ButtonLink>
        </>
      )}
      <ButtonLink href={CREATE_HREF} data-testid="create-strategy">
        Create strategy
      </ButtonLink>
    </div>
  );

  if (view === "manage") {
    const address = account?.address.status === "ok" ? account.address.value : null;
    return (
      <div className="space-y-14" data-testid="automate" data-page="strategies" data-view="manage">
        <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h1 className={PAGE_LABEL}>Strategies</h1>
            <p className="title mt-3">{account ? label(account) : "Manage account"}</p>
            {account ? (
              <p className="mt-2 text-[0.9375rem] text-muted">
                Sentinel account{address ? <> <Mono>{shortAddress(address)}</Mono></> : null} ·{" "}
                <Link href={`/sentinel/policy?market=${account.marketId}`} className="text-fg underline underline-offset-4">
                  Account policy
                </Link>
              </p>
            ) : null}
          </div>
          {actions}
        </header>

        {accounts.isPending ? (
          <p className="flex items-center gap-2 border-y border-line py-4 text-sm text-muted" data-loading>
            <IconSpinner size={15} /> Reading your accounts…
          </p>
        ) : account ? (
          <>
            {list.length > 1 ? (
              <label className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
                <span className="text-muted">Account</span>
                <select id="account-select" value={account.marketId} onChange={(event) => choose(event.target.value)} className="h-10 w-full max-w-sm min-w-0 rounded-control border border-line-strong bg-bg px-3">
                  {list.map((entry) => (
                    <option key={entry.marketId} value={entry.marketId}>
                      {label(entry)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <div className="space-y-3">
              <ActiveStrategies market={account.marketId} />
              <Budgets market={account.marketId} />
            </div>
            <section id="stop" className="scroll-mt-28">
              <h2 className="section-title">Emergency stop</h2>
              <div className="mt-3 border-y border-line">
                <EmergencyStop key={account.marketId} account={account} />
              </div>
            </section>
            <Activity>
              <AccountRepays account={account} market={marketOf(account)} />
              <KeeperPanel />
            </Activity>
            <AccountAutomation key={account.marketId} account={account} name={label(account)} />
          </>
        ) : accounts.data?.status === "unavailable" ? (
          <div className="border-y border-line py-8">
            <h2 className="text-xl font-semibold tracking-tight">{chain && accounts.data.reason.startsWith("Connect a wallet") ? "Connect a wallet to manage an account" : "Account data unavailable"}</h2>
            <p className="mt-1.5 max-w-md text-sm text-muted [overflow-wrap:anywhere]">{accounts.data.reason}</p>
          </div>
        ) : (
          <div className="border-y border-line py-8" data-testid="strategies-no-account">
            <h2 className="text-xl font-semibold tracking-tight">No Sentinel account yet</h2>
            <p className="mt-1.5 max-w-md text-sm text-muted">A strategy acts on a Sentinel account you own. Create one from Portfolio first; it holds your position and enforces your policy.</p>
            <Link href="/portfolio#accounts" className={`mt-5 inline-block text-sm ${TEXT_LINK}`}>
              Create an account
            </Link>
          </div>
        )}
        <Disclosures />
      </div>
    );
  }

  // The default: what runs, how to stop it, what it did. Creating and managing each have their own view.
  const stoppable = list.filter((entry) => entry.autoRepayTriggerBps > 0 || entry.operators.some((grant) => !grant.revoked));
  const loaded = accounts.data?.status === "ok";
  return (
    <div className="space-y-14" data-testid="automate" data-page="strategies" data-view="home">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="title">Strategies</h1>
          <p className="mt-2 max-w-xl text-[0.9375rem] text-muted">Rules and agents that act on your accounts, inside limits you sign.</p>
        </div>
        {actions}
      </header>

      <section className="space-y-5">
        <ActiveStrategies art={art} />
        <ButtonLink href="/strategies/agent" variant="secondary">Configure agent permissions</ButtonLink>
      </section>

      {loaded ? (
        <section id="stop" className="scroll-mt-28" data-testid="strategies-stop">
          <h2 className="section-title">Emergency stop</h2>
          {chain && stoppable.length === 0 ? <p className="mt-2 text-sm text-muted">{list.length === 0 ? "You have no Sentinel account, so nothing can act for you." : "Nothing to stop on your v1 accounts: no operator was found and no trigger is set."}</p> : null}
          {chain ? null : <p className="mt-2 text-sm text-muted">Example data: the emergency stop sends real transactions and is available once the app reads a deployment.</p>}
          {/* One group, one row per account: the control is always here, the explanation one tap away. */}
          <div className="mt-2 divide-y divide-line border-y border-line empty:hidden">
            {chain ? stoppable.map((entry) => <EmergencyStop key={entry.marketId} account={entry} compact />) : null}
            <V2EmergencyStop compact />
          </div>
        </section>
      ) : null}

      {loaded && list.length > 0 ? (
        <Activity>
          {list.map((entry) => (
            <AccountRepays key={entry.marketId} account={entry} market={marketOf(entry)} name={label(entry)} />
          ))}
          <KeeperPanel />
        </Activity>
      ) : null}

      <Disclosures />
    </div>
  );
}

/** What operators did, read from the chain, with the way to the full list. */
function Activity({ children }: { children: React.ReactNode }) {
  return (
    <section id="agent-activity" className="scroll-mt-28">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="section-title">Agent activity</h2>
        <Link href="/activity" className={`text-sm ${TEXT_LINK}`}>
          All activity
        </Link>
      </div>
      <div className="mt-4 space-y-7">{children}</div>
    </section>
  );
}

/** One execution method as a quiet row: what it is and whether it runs on this deployment. */
function Mode({ mode, name, status, statusLabel, statusNote, body }: { mode: string; name: string; status: Availability; statusLabel?: string; statusNote?: string | null; body: string }) {
  return (
    <li className="py-4" data-mode={mode} data-availability={status}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <h4 className="text-[0.9375rem] font-medium">{name}</h4>
        <AvailabilityStatus status={status} label={statusLabel} />
      </div>
      <p className="mt-1 text-sm text-muted">{body}</p>
      {statusNote ? <p className="mt-1 text-xs text-warning">{statusNote}</p> : null}
    </li>
  );
}

/**
 * The manual owner tool of the Manage view: trigger, authorised operators, and a new authorisation, field by field.
 * Behind one disclosure, because a strategy sets the same things with a review. `#rules` is its old address.
 */
function AccountAutomation({ account, name }: { account: SentinelAccount; name: string }) {
  const market = useMarket(account.marketId);
  const m = market.data?.status === "ok" ? market.data.value : null;
  const chain = services.account.source === "chain";
  // An old `#rules` link means the reader wants this tool: it arrives open.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (window.location.hash === "#rules") setOpen(true);
  }, []);
  return (
    <details id="rules" className="group scroll-mt-28 border-y border-line" data-mode="rule-based" data-testid="manage-advanced" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex min-h-14 items-center justify-between gap-4">
        <span className="section-title">Advanced: manage operators by hand</span>
        <span className="flex shrink-0 items-center gap-3">
          {chain ? null : <ExampleTag />}
          <IconChevronDown size={18} className="text-muted transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="pb-8">
        <p className="max-w-2xl text-sm text-muted">The same settings a strategy signs, set one field at a time on {name}.</p>
        {m ? (
          <details className="group/outline mt-1 text-[0.8125rem]">
            <summary className={DISCLOSURE}>
              The six fields and what enforces them <IconChevronDown size={13} className="transition-transform group-open/outline:rotate-180" />
            </summary>
            <StrategyOutline account={account} market={m} />
          </details>
        ) : null}
        <div className="mt-4">
          {m ? (
            <Automation account={account} market={m} />
          ) : (
            <p className="flex items-center gap-2 border-y border-line py-4 text-sm text-muted">
              <IconSpinner size={15} /> Reading the market…
            </p>
          )}
        </div>
      </div>
    </details>
  );
}

/**
 * The six strategy fields, each mapped to what enforces it today. Read-only: the live inputs are in the panel below
 * (one input per on-chain field), and planned fields deliberately have no input at all.
 */
function StrategyOutline({ account, market }: { account: SentinelAccount; market: Market }) {
  const grants = account.operators.filter((entry) => !entry.revoked);
  const debt = market.debt.token;
  const ops = (mask: number) => [(mask & (1 << Op.REPAY)) !== 0 ? "repay" : null, (mask & (1 << Op.BORROW)) !== 0 ? "borrow into the account" : null].filter(Boolean).join(" and ") || "nothing";
  const cap = account.policy.identified ? formatBps(account.policy.spec.params.maxLtvBps) : null;
  const rows: Array<{ field: string; status: Availability; now: React.ReactNode; enforced: string; planned?: string }> = [
    {
      field: "Objective",
      status: "live",
      now: account.autoRepayTriggerBps > 0 ? `Repay debt from idle funds when loan-to-value reaches ${formatBps(account.autoRepayTriggerBps)}` : "None set: auto-repay is disabled",
      enforced: "autoRepayTriggerBps on the account. autoRepay() reverts with TriggerNotMet below it.",
      planned: "A bounded swap grant exists only on a Sentinel v2 account (testnet, mock venue). Earning on idle funds and rebalancing are not built.",
    },
    {
      field: "Capital budget",
      status: "live",
      now: grants.length ? grants.map((entry) => `${tokenAmount(entry.remaining, debt)} left`).join(", ") : "No operator authorised",
      enforced: "Cumulative budget of the operator authorisation. It only goes down, and a new authorisation replaces it.",
    },
    {
      field: "Permitted operations",
      status: "live",
      now: grants.length ? grants.map((entry) => ops(entry.opsMask)).join(", ") : "None",
      enforced: "Permission mask of the authorisation (repay = 8, borrow = 4). There is no mask bit for withdrawing.",
    },
    {
      field: "Approved protocols",
      status: "planned",
      now: `Fixed: this account's Peridot lending market (${marketTitle(market)})`,
      enforced: "A v1 account is bound to one market controller, so there is nothing to choose.",
      planned: "Choosing among adapters belongs to the Sentinel v2 account. On testnet it has a lending adapter and one mock swap route; this app reads it and does not write to it.",
    },
    {
      field: "Risk limits",
      status: "live",
      now: (
        <>
          Trigger {account.autoRepayTriggerBps > 0 ? formatBps(account.autoRepayTriggerBps) : "disabled"}
          {cap ? `, your policy cap ${cap}` : ""}
        </>
      ),
      enforced: "The trigger, plus your account policy circuit and the market policy circuit on every risk-increasing action.",
      planned: "Per-swap limits and the 1% price limit belong to a v2 swap grant and its execution circuit, not to a v1 account.",
    },
    {
      field: "Expiry",
      status: "live",
      now: grants.length ? grants.map((entry) => `${entry.expired ? "expired " : ""}${formatDay(entry.expiresAt)}`).join(", ") : "No operator authorised",
      enforced: "Expiry timestamp of the authorisation, compared with the block time.",
    },
  ];
  return (
    <dl className="mt-1 divide-y divide-line border-y border-line" data-testid="strategy-outline">
      {rows.map((row) => (
        <div key={row.field} className="grid gap-x-6 gap-y-1 py-3.5 sm:grid-cols-[13rem_minmax(0,1fr)]" data-field={row.field} data-availability={row.status}>
          <dt className="text-sm">
            <span className="block font-medium text-fg">{row.field}</span>
            <AvailabilityStatus status={row.status} />
          </dt>
          <dd className="min-w-0 text-sm">
            <p className="num text-fg">{row.now}</p>
            <p className="mt-0.5 text-[0.8125rem] text-muted">{row.enforced}</p>
            {row.planned ? <p className="mt-0.5 text-[0.8125rem] text-faint">Planned: {row.planned}</p> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * One control that ends automation on the account: the operators this page knows about are revoked, then the
 * trigger is cleared. Operators are found from events in the block ranges that were read, so when that scan has a
 * gap the copy says "found", never "every", and the owner can add an address by hand. After the transactions are
 * mined the chain is read again (with retries) and only that read is reported as the outcome.
 */
export function EmergencyStop({ account, compact = false }: { account: SentinelAccount; compact?: boolean }) {
  const gate = useWriteGate("account");
  const chain = services.account.source === "chain";
  const tx = useChainTx();
  const [extra, setExtra] = useState("");
  const [confirmed, setConfirmed] = useState<{ stillAuthorised: Address[]; triggerBps: number } | { error: string } | null>(null);
  const address = account.address.status === "ok" ? account.address.value : null;
  const listed = account.operators.flatMap((entry) => (!entry.revoked && entry.operator.status === "ok" ? [entry.operator.value as Address] : []));
  const extraValid = isAddress(extra);
  const operators = extraValid && !listed.some((operator) => operator.toLowerCase() === extra.toLowerCase()) ? [...listed, extra as Address] : listed;
  const discovery = account.operatorDiscovery;
  const partial = chain && discovery !== undefined && (!discovery.complete || discovery.failed);
  const triggerOn = account.autoRepayTriggerBps > 0;
  const count = operators.length + (triggerOn ? 1 : 0);
  const busy = tx.state.phase === "running";
  const stop = async () => {
    if (!address || count === 0) return;
    setConfirmed(null);
    const targets = operators;
    const run = await tx.run(emergencyStopPlan(address, targets, triggerOn), "Emergency stop transactions mined. Reading the account again to confirm…");
    if (!run.ok) return;
    try {
      setConfirmed(await readStopState(address, targets));
    } catch (error) {
      setConfirmed({ error: error instanceof Error ? error.message.split("\n")[0]! : "The account could not be read again" });
    }
  };
  const attrs = { "data-testid": "emergency-stop", "data-operators": listed.length, "data-trigger": account.autoRepayTriggerBps, "data-discovery": partial ? "partial" : "complete" };
  const description = (
    <>
      Revokes {partial ? "the operators this page found on" : "every operator on"} this account, then clears the auto-repay trigger. An operator can no longer act from the moment its revocation is mined. Your position and funds are not touched, and withdrawing was always yours alone.
    </>
  );
  const scope =
    count === 0 ? (
      <span className="text-muted">{partial ? "Nothing found to stop: no operator was found in the blocks that were read, and the trigger is disabled." : "Nothing to stop: no operator is authorised and the trigger is disabled."}</span>
    ) : (
      <span>
        Now active: {operators.length === 0 ? "no operator found" : operators.map((operator) => shortAddress(operator)).join(", ")}
        {triggerOn ? `, trigger at ${formatBps(account.autoRepayTriggerBps)}` : ", trigger disabled"}. This sends {count} transaction{count === 1 ? "" : "s"}, one at a time.
      </span>
    );
  const submit = (size: "sm" | "md") => (
    <Button variant="danger" size={size} className="shrink-0" disabled={!chain || !gate.allowed || !address || count === 0 || busy} onClick={() => void stop()} data-testid="emergency-stop-submit">
      {!gate.allowed ? <IconLock size={size === "sm" ? 14 : 16} /> : null} Stop all automation
    </Button>
  );
  const provenance = partial ? (
    <div className="space-y-2" data-testid="emergency-stop-partial">
      <p className="text-warning">
        {discovery?.failed ? "The operator list could not be read from the chain's events just now." : "The operator list comes from events in the blocks this app has read, which is not the account's whole history."} An operator authorised in unread blocks would not be listed above.
        {discovery?.coverage ? <span className="text-muted"> Read so far: {coverageRanges(discovery.coverage)}.</span> : null}
      </p>
      <label className="block">
        <span className="block text-muted">Also revoke this address (optional)</span>
        <input id="emergency-extra" type="text" spellCheck={false} autoComplete="off" value={extra} onChange={(event) => setExtra(event.target.value.trim())} placeholder="0x…" className="mt-1.5 h-10 w-full max-w-xl min-w-0 rounded-control border border-line-strong bg-bg px-3 font-mono text-[0.8125rem] outline-none focus:border-fg" />
      </label>
      {extra !== "" && !extraValid ? <p className="text-danger">This is not a valid address.</p> : null}
    </div>
  ) : null;
  const feedback =
    tx.state.phase !== "idle" ? (
      <>
        <TxFeedback state={tx.state} chainId={WRITE_CHAIN_ID} marketId={account.marketId} />
        {confirmed === null ? null : "error" in confirmed ? (
          <p className="text-sm text-warning" data-testid="emergency-stop-confirmed" data-confirmed="unknown">
            The transactions were mined, but the account could not be read again to confirm the result: {confirmed.error}. Check the list above after refreshing.
          </p>
        ) : confirmed.stillAuthorised.length === 0 && confirmed.triggerBps === 0 ? (
          <p className="text-sm text-success" data-testid="emergency-stop-confirmed" data-confirmed="true">
            Confirmed by a fresh read of the account: {partial ? "the revoked operators have no authorisation" : "no listed operator has an authorisation"} and the auto-repay trigger is 0.
          </p>
        ) : (
          <p className="text-sm text-danger" data-testid="emergency-stop-confirmed" data-confirmed="false">
            Not confirmed yet. The latest read still shows {confirmed.stillAuthorised.length ? `an authorisation for ${confirmed.stillAuthorised.map((operator) => shortAddress(operator)).join(", ")}` : ""}
            {confirmed.stillAuthorised.length && confirmed.triggerBps ? " and " : ""}
            {confirmed.triggerBps ? `a trigger of ${formatBps(confirmed.triggerBps)}` : ""}. The network's RPC can lag behind a mined transaction: refresh in a moment before relying on this.
          </p>
        )}
      </>
    ) : null;

  // Portfolio: one quiet row with the control always visible; what it does and where the list comes from are one tap away.
  if (compact) {
    return (
      <div className="py-4" {...attrs}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h3 className="text-sm font-medium">Sentinel account {address ? <span className="font-mono text-[0.8125rem] font-normal text-muted">{shortAddress(address)}</span> : null}</h3>
            <p className="mt-0.5 text-[0.8125rem]" data-testid="emergency-stop-scope">
              {scope}
            </p>
          </div>
          {submit("sm")}
        </div>
        <details className="group mt-1.5 text-[0.8125rem]" data-testid="emergency-stop-details">
          <summary className="inline-flex min-h-8 items-center gap-1 text-faint hover:text-fg">
            What this does{partial ? " and what it may miss" : ""}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="transition-transform group-open:rotate-180">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </summary>
          <div className="mt-1 max-w-2xl space-y-3 pb-1">
            <p className="text-muted">{description}</p>
            {provenance}
          </div>
        </details>
        {!gate.allowed ? <p className="mt-1.5 text-[0.8125rem] text-muted">{gate.message}</p> : null}
        {feedback ? <div className="mt-3 space-y-3">{feedback}</div> : null}
      </div>
    );
  }
  // Strategies: the same quiet row with what it does in one visible line. Only the block ranges and the optional
  // extra address sit behind the disclosure; its summary keeps the caveat itself in view.
  return (
    <div className="py-4" {...attrs}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-sm font-medium">Sentinel account {address ? <span className="font-mono text-[0.8125rem] font-normal text-muted">{shortAddress(address)}</span> : null}</h3>
          <p className="mt-0.5 text-[0.8125rem]" data-testid="emergency-stop-scope">
            {scope}
          </p>
        </div>
        <div className="shrink-0">{submit("md")}</div>
      </div>
      <p className="mt-1.5 max-w-2xl text-[0.8125rem] text-faint">Revokes {partial ? "the operators this page found on" : "every operator on"} this account, then clears the auto-repay trigger. Your funds and position are not touched.</p>
      {provenance ? (
        <details className="group mt-1 text-[0.8125rem]" data-testid="emergency-stop-details">
          <summary className="inline-flex min-h-8 items-center gap-1 text-warning">
            It may miss an operator granted in unread blocks <IconChevronDown size={13} className="shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-1 max-w-2xl pb-1">{provenance}</div>
        </details>
      ) : null}
      {!gate.allowed ? <p className="mt-1.5 text-[0.8125rem] text-muted">{gate.message}</p> : null}
      {feedback ? <div className="mt-3 space-y-3">{feedback}</div> : null}
    </div>
  );
}

/** AutoRepayExecuted events emitted by THIS account, read from the chain. Independent of any keeper service. */
function AccountRepays({ account, market, name }: { account: SentinelAccount; market: Market | null; name?: string }) {
  const address = account.address.status === "ok" ? account.address.value : null;
  const repays = useQuery({ queryKey: ["account-auto-repays", WRITE_CHAIN_ID, address], queryFn: () => readAutoRepays(address as Address), enabled: address !== null && services.activity.source === "chain", staleTime: 30_000 });
  if (services.activity.source !== "chain" || !address) return null;
  const token = market?.debt.token ?? null;
  return (
    <div data-testid="account-repays" data-count={repays.data?.events.length ?? ""}>
      {/* On the default page each account is one short group under its own name; the Manage view explains the list. */}
      <h3 className="text-sm font-medium">{name ? <>{name} <span className="font-normal text-faint">· automated repayments</span></> : "Automated repayments"}</h3>
      {name ? null : <p className="mt-0.5 text-[0.8125rem] text-faint">Mined on your Sentinel account, whoever sent them.</p>}
      {repays.isPending ? (
        <p className="mt-2 flex items-center gap-2 border-y border-line py-3.5 text-sm text-muted">
          <IconSpinner size={15} /> Reading the account&apos;s events…
        </p>
      ) : repays.isError || !repays.data ? (
        <p className="mt-2 border-y border-line py-3.5 text-sm text-muted">The account&apos;s events could not be read right now. This says nothing about whether a repayment happened.</p>
      ) : (
        <>
          {repays.data.events.length === 0 ? (
            <p className="mt-2 border-y border-line py-3.5 text-sm text-muted">No automated repayment{repays.data.coverage.complete ? " has been executed for this account." : " was found in the blocks that were read."}</p>
          ) : (
            <ul className="mt-2 divide-y divide-line border-y border-line">
              {repays.data.events.map((event) => {
                const url = explorerTxUrl(WRITE_CHAIN_ID, event.hash);
                return (
                  <li key={event.hash} className="flex items-start justify-between gap-4 py-3.5 text-sm" data-account-repay={event.hash}>
                    <div className="min-w-0">
                      <p className="num font-medium">Repaid {token ? tokenAmount(event.amount, token) : `${event.amount.toString()} raw units`}</p>
                      <p className="num mt-0.5 text-[0.8125rem] text-faint">
                        Loan-to-value {formatBps(event.ltvBeforeBps)} → {formatBps(event.ltvAfterBps)} · block {event.blockNumber.toString()} · operator <Mono>{shortAddress(event.operator)}</Mono>
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="inline-flex items-center gap-1.5 text-[0.8125rem] text-muted">
                        <span className="size-1.5 rounded-full bg-success" aria-hidden="true" /> Mined
                      </p>
                      <p className="mt-0.5 text-[0.8125rem]">
                        {url ? (
                          <a href={url} target="_blank" rel="noreferrer" className={TEXT_LINK} data-testid="account-repay-link">
                            {shortHash(event.hash)}
                          </a>
                        ) : (
                          <span className="font-mono text-xs text-faint">{shortHash(event.hash)}</span>
                        )}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {repays.data.coverage.complete ? null : (
            <details className="group mt-1 text-[0.8125rem]">
              <summary className={DISCLOSURE}>
                Blocks read <IconChevronDown size={13} className="transition-transform group-open:rotate-180" />
              </summary>
              <p className="max-w-2xl pb-1 text-muted">
                <LogCoverageText coverage={repays.data.coverage} />
              </p>
            </details>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Sentinel Connect (MCP) as the second execution method. Described, not offered: nothing in this row can be switched
 * on, and it holds no control. Its limits and the recorded run are one tap away; setup lives on /connect.
 */
function ConnectMode() {
  const run = CONNECT.transcript.status === "ok" ? CONNECT.transcript.value : null;
  const tools = CONNECT.tools.status === "ok" ? CONNECT.tools.value.tools : [];
  const txUrl = run ? explorerTxUrl(run.chainId, run.step5.hash) : null;
  const live = CONNECT_AVAILABILITY === "live";
  return (
    <li id="connect" className="scroll-mt-28 py-4" data-mode="connect" data-availability={CONNECT_AVAILABILITY}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <h4 className="text-[0.9375rem] font-medium">Bring your own AI</h4>
        <AvailabilityStatus status={CONNECT_AVAILABILITY} label={live ? CONNECT_STATUS_LABEL : undefined} />
      </div>
      <p className="mt-1 max-w-xl text-sm text-muted">Your own agent acts through Sentinel Connect (MCP) when it calls a tool. It never holds your key.</p>
      {live && run ? (
        <p className="mt-1 max-w-xl text-[0.8125rem] text-faint" data-testid="connect-summary">
          Verified on X Layer testnet with a scripted external MCP client: {tools.length} tools, {tools.filter((tool) => tool.kind === "execute").length} of which can send a transaction.
        </p>
      ) : (
        <p className="mt-1 max-w-xl text-[0.8125rem] text-faint">Sentinel Connect is not shown as available in this build: its recorded testnet run is missing.</p>
      )}
      <details className="group mt-1 text-[0.8125rem]">
        <summary className={DISCLOSURE}>
          Limits{live && run ? " and the recorded run" : ""} <IconChevronDown size={13} className="transition-transform group-open:rotate-180" />
        </summary>
        <div className="max-w-xl space-y-2 pb-1 text-muted">
          <ul className="list-disc space-y-1 pl-5">
            <li>The agent reads the account, its policy and the remaining authorisation, asks for a quote, and simulates.</li>
            <li>It can execute one kind of operation: a repayment from the account&apos;s own funds, under the operator authorisation the owner granted.</li>
            <li>No arbitrary calldata, no owner key, and no tool that withdraws or changes permissions.</li>
            <li>It does not watch the account on its own, and the emergency stop on this page revokes its operator like any other.</li>
          </ul>
          {live && run ? (
            <p>
              In the recorded run the agent repaid{" "}
              <span className="num text-fg">
                {formatAmount(run.step5.amountRaw, run.debt.decimals)} {run.debt.symbol}
              </span>{" "}
              under a repay-only grant
              {txUrl ? (
                <>
                  {" "}
                  (
                  <a href={txUrl} target="_blank" rel="noreferrer" className="font-mono text-fg underline underline-offset-4">
                    {shortHash(run.step5.hash)}
                  </a>
                  )
                </>
              ) : null}
              , and its attempt to borrow was refused by the account contract in a simulation.
            </p>
          ) : null}
        </div>
      </details>
      <Link href="/connect" className={`mt-2 inline-block text-sm ${TEXT_LINK}`} data-testid="connect-open">
        {live ? "Set up Connect" : "What is being built"}
      </Link>
    </li>
  );
}
