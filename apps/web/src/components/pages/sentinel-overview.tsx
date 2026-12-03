"use client";
import { AssetIcon } from "@/components/marks";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { getPublicClient } from "wagmi/actions";
import { wagmiConfig } from "@/services/chain/wagmi";
import { APPROVED_MAINNET_USER_FACTORY, readMainnetPortfolioAccount } from "@/services/chain/mainnet-portfolio-account";
import { useOnline } from "@/hooks/use-online";
import { readPortfolioBalances } from "@/services/chain/portfolio-balances";
import { PortfolioDraftLink } from "@/components/portfolio/draft-link";
import { useEffect, useState } from "react";
import { AmountInput } from "@/components/domain/amount-input";
import { Sheet } from "@/components/ui/sheet";
import { LtvMeter } from "@/components/domain/ltv-meter";
import { Amount, marketTitle, tokenAmount, usdOf } from "@/components/domain/market-bits";
import { PolicyRules } from "@/components/domain/policy-card";
import { LogCoverageText, MergedCoverageText } from "@/components/domain/log-coverage";
import { useActiveStrategies } from "@/components/domain/strategy-bits";
import { Badge, Button, ButtonLink, DefinitionRow, EmptyState, ExampleTag, Notice, Skeleton, Value, cx } from "@/components/ui/core";
import { IconArrowRight, IconBot, IconCheck, IconChevronDown, IconLock, IconShield, IconSpinner } from "@/components/ui/icons";
import { TxFeedback } from "@/components/domain/tx-feedback";
import { useChainTx } from "@/hooks/use-chain-tx";
import { usePortfolioAccountDetails, useActivity, useMarket, useMarkets } from "@/hooks/use-data";
import { PortfolioGettingStarted } from "@/components/portfolio/getting-started";
import { useEnvironment } from "@/hooks/use-environment";
import { MainnetPilotNotice } from "@/components/domain/mainnet-pilot";
import { SwitchToTestnetButton } from "@/components/shell/environment-switcher";
import { FAUCET_URL, WRITE_CHAIN_ID, xLayerMainnet } from "@/lib/chains";
import { services } from "@/services";
import { createAccountPlan, withdrawPlan } from "@/services/chain/plans";
import { useWallet, useWriteGate } from "@/hooks/use-wallet";
import { formatAmount, formatBps, formatUsd, parseAmount } from "@/lib/amount";
import { formatDay, formatTime, shortAddress } from "@/lib/format";
import { type Maybe, all2, mapMaybe, ok, unavailable } from "@/lib/maybe";
import { Op } from "@/lib/policy";
import type { Market, SentinelAccount } from "@/services/types";
import { positionLtv } from "./market-detail";
import { OkxQuote } from "./okx-quote";
import { OtherNetworks } from "./other-networks";
import { Portfolio } from "./portfolio";
import { PortfolioAnalytics } from "./portfolio-analytics";
import { accountSnapshot, walletSnapshot } from "@/lib/portfolio/analytics";
import { EmergencyStop } from "./strategies";
import { ActiveStrategies } from "./strategy-active";
import { V2EmergencyStop } from "./v2-stop";

/**
 * Portfolio: the primary dashboard (DECISIONS D23; hierarchy per the run-10 redesign spec §9).
 * In Mainnet (196) mode, shows ONLY real read-only mainnet wallet portfolio via OKX Onchain OS, indicative mainnet
 * quote, and the closed-pilot disclosure — never testnet mock balances.
 * In Testnet (1952) mode (default): the balance, the account actions, active strategies, positions, recent activity,
 * the emergency stop and the accounts. Grant-by-grant budgets and policy text live on Strategies and behind each
 * account's "Limits, policy and automation".
 */
export function PortfolioHome({ introduction }: { introduction: React.ReactNode }) {
  const { isMainnet } = useEnvironment();
  if (isMainnet) return <MainnetPortfolio introduction={introduction} />;
  return <TestnetPortfolio introduction={introduction} />;
}

const PAGE_LABEL = "text-[0.9375rem] font-medium text-muted";

function MainnetPortfolio({ introduction }: { introduction: React.ReactNode }) {
  const wallet = useWallet();
  return (
    <div className="space-y-10" data-testid="mainnet-portfolio" data-env="mainnet" data-writes-enabled="false">
      {wallet.status !== "connected" ? introduction : <header className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className={PAGE_LABEL}>Portfolio</h1>
          <p className="title mt-3">Mainnet wallet balances</p>
          <p className="mt-2 max-w-xl text-[0.9375rem] text-muted">Read-only, through OKX Onchain OS. Testnet mock balances are never shown in this view.</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <PortfolioDraftLink />
          <ButtonLink href="/strategies" variant="secondary">My strategies</ButtonLink>
          <ButtonLink href="/circuits" variant="secondary">
            TapeOut Circuits (196)
          </ButtonLink>
          <SwitchToTestnetButton variant="secondary" testId="mainnet-portfolio-switch-testnet">
            Switch to Testnet (1952)
          </SwitchToTestnetButton>
        </div>
      </header>}
      {wallet.status === "connected" && <PortfolioGettingStarted />}
      <OtherNetworks mode="mainnet" renderSnapshot={(view,now) => <PortfolioAnalytics snapshot={walletSnapshot(view,now)} message="Look up a fully priced X Layer wallet to inspect its allocation." />} />
      {services.wallet.source === "chain" && wallet.status === "connected" && wallet.chainId === xLayerMainnet.id && <MainnetAccountLookup key={wallet.address} owner={wallet.address} />}
      <div className="grid gap-4 lg:grid-cols-2">
        <OkxQuote />
        <MainnetPilotNotice />
      </div>
    </div>
  );
}

function MainnetAccountLookup({ owner }: { owner: `0x${string}` }) {
  const query = useQuery({
    queryKey: ["mainnet-user-account", xLayerMainnet.id, APPROVED_MAINNET_USER_FACTORY, owner],
    enabled: Boolean(APPROVED_MAINNET_USER_FACTORY),
    retry: false,
    queryFn: async () => {
      const client = getPublicClient(wagmiConfig, { chainId: xLayerMainnet.id });
      if (!client) throw new Error("Mainnet reads are unavailable.");
      return readMainnetPortfolioAccount(client, owner);
    },
  });
  const result = query.data;
  let message = "Account lookup awaits a verified mainnet factory deployment.";
  if (APPROVED_MAINNET_USER_FACTORY) {
    if (query.isError) message = "The account lookup could not be verified.";
    else if (result?.status === "found") message = `Account ${result.account} belonged to your wallet at block ${result.blockNumber}.`;
    else if (result?.status === "absent") {
      const { access, accountCount, maxAccounts } = result.beta;
      const accessMessage = {
        public: "The factory’s allowlist requirement was off.",
        allowlisted: "Your wallet was on the beta allowlist.",
        unlisted: "Your wallet was outside the required beta allowlist.",
      }[access];
      const capacityMessage = accountCount === maxAccounts
        ? `The factory had reached its ${maxAccounts}-account cap.`
        : `${maxAccounts - accountCount} of ${maxAccounts} account slots were available.`;
      message = `The factory had no account for your wallet at block ${result.blockNumber}. ${accessMessage} ${capacityMessage} Account creation and funding remain disabled in Sentinel.`;
    }
    else message = "Checking your wallet’s account on X Layer mainnet…";
  }
  return <section aria-labelledby="mainnet-personal-account" data-testid="mainnet-user-account">
    <h2 id="mainnet-personal-account" className="section-title">Your Sentinel account</h2>
    <p role="status" className="mt-2 text-sm text-muted [overflow-wrap:anywhere]">{message}</p>
  </section>;
}

function TestnetPortfolio({ introduction }: { introduction: React.ReactNode }) {
  const wallet = useWallet();
  if (services.account.source === "chain" && wallet.status !== "connected") return <div data-testid="portfolio-home">{introduction}</div>;
  const owner = wallet.status === "connected" ? wallet.address : null;
  return <div className="space-y-8"><ConnectedPortfolio key={owner} owner={owner} /><PortfolioGettingStarted /></div>;
}

function ConnectedPortfolio({ owner }: { owner: `0x${string}` | null }) {
  const online = useOnline();
  const accounts = usePortfolioAccountDetails();
  const chain = services.account.source === "chain";
  const list = accounts.data?.status === "ok" ? accounts.data.value : null;
  const snapshot = useQuery({
    queryKey: ["portfolio-balances", WRITE_CHAIN_ID, owner],
    enabled: chain && owner !== null,
    queryFn: ({ signal }) => readPortfolioBalances(owner!, signal),
    retry: false,
  });
  const retryBalances = chain && owner !== null && snapshot.isError && !snapshot.isFetching;
  const retryDetails = !accounts.isFetching && (accounts.isError || accounts.data?.status === "unavailable");
  const retry = () => {
    if (retryBalances) void snapshot.refetch();
    if (retryDetails) void accounts.refetch();
  };
  const observations = snapshot.data ? <ObservedBalances snapshot={snapshot.data} /> : null;
  if (!list || (chain && !online)) {
    const waiting = online && accounts.isPending && (!chain || snapshot.isPending) && accounts.fetchStatus !== "paused";
    return <div className="space-y-7" data-testid="portfolio-home">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="title">Portfolio</h1>
        <div className="flex flex-wrap items-center gap-2"><PortfolioDraftLink existing={Boolean(snapshot.data?.accounts.length)} /><ButtonLink href="/strategies" variant="secondary" size="sm">My strategies</ButtonLink></div>
      </header>
      {observations}
      <section aria-live="polite" data-testid="portfolio-read-status" className="space-y-3 border-t border-line pt-5">
        <h2 className="section-title">{!online ? "Portfolio offline" : waiting ? "Reading your portfolio" : observations ? "Account details" : "Balances unavailable"}</h2>
        <p className="text-sm text-muted">{!online ? "Reconnect to refresh your testnet balances." : waiting ? "Checking your accounts and token balances on the selected network." : accounts.data?.status === "unavailable" ? accounts.data.reason : observations && accounts.isFetching ? "Checking your strategies and account history." : "The testnet balance read could not finish. You can try it again."}</p>
        {waiting && <Skeleton className="h-20 max-w-sm" />}
        {online && (retryBalances || retryDetails) && <Button size="sm" variant="secondary" onClick={retry}>{retryBalances && retryDetails ? "Retry portfolio reads" : retryBalances ? "Retry balances" : "Retry account details"}</Button>}
      </section>
    </div>;
  }
  return <AccountDashboard list={list} observations={observations} />;
}

function ObservedBalances({ snapshot }: { snapshot: Awaited<ReturnType<typeof readPortfolioBalances>> }) {
  return <section aria-labelledby="observed-balance-heading" data-testid="portfolio-observed-balances" data-block={snapshot.block.toString()}>
    <h2 id="observed-balance-heading" className="section-title">Testnet account balances</h2>
    <p className="mt-1 text-xs text-muted">V1 lending accounts · Wallet <span title={snapshot.owner}>{shortAddress(snapshot.owner)}</span> · Block {snapshot.block.toLocaleString("en-US")} · {new Date(snapshot.timestamp).toISOString().replace("T", " ").replace(".000Z", " UTC")}</p>
    {snapshot.accounts.length === 0 ? <p className="mt-4 text-sm">The market registry returned no v1 lending accounts for this wallet at this block.</p> :
      <ul className="mt-4 divide-y divide-line border-y border-line">{snapshot.accounts.map(row => {
        const {collateral, debtAsset} = row;
        const amount = (quantity: bigint, token: typeof collateral) => (
          <span className="inline-flex items-center gap-1.5"><AssetIcon chainId={WRITE_CHAIN_ID} address={token.address} size={22} />{formatAmount(quantity, token.decimals)} {token.symbol}</span>
        );
        return <li key={row.account} className="py-4">
          <h3 className="font-medium">Market #{row.index} <span title={row.account} className="ml-1 font-mono text-xs font-normal text-muted">{shortAddress(row.account)}</span></h3>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <Fact label="Supplied collateral" value={amount(collateral.supplied, collateral)} />
            <Fact label="Supplied lending asset" value={amount(debtAsset.supplied, debtAsset)} />
            <Fact label="Debt" value={amount(row.borrowed, debtAsset)} />
            <Fact label="Idle balance" value={amount(debtAsset.idle, debtAsset)} sub={collateral.idle > 0n ? amount(collateral.idle, collateral) : undefined} />
          </dl>
        </li>;
      })}</ul>}
  </section>;
}

function AccountDashboard({ list, observations }: { list: SentinelAccount[]; observations: React.ReactNode }) {
  const wallet = useWallet();
  const markets = useMarkets();
  const chain = services.account.source === "chain";
  const active = useActiveStrategies();
  const connected = wallet.status === "connected";
  const discoveryIncomplete = Boolean(active.v1Partial || active.unavailable || active.v2 === "error");
  const stoppable = (list ?? []).filter((account) => account.autoRepayTriggerBps > 0 || account.operators.some((grant) => !grant.revoked));

  return (
    <div className="space-y-14" data-testid="portfolio-home">
      <Summary accounts={list} />
      {observations}
      {!active.loading && !discoveryIncomplete && active.strategies.length === 0 ? <Onboarding connected={connected || !chain} accounts={active.hasAccount ? Math.max(1, list.length) : list.length} strategies={active.loading || discoveryIncomplete ? null : active.strategies.length} supplied={list.some((account) => account.position.collateralSupplied > 0n || account.position.debt > 0n)} /> : null}
      <ActiveStrategies compact />
      <Portfolio accounts={list} />
      <PortfolioAnalytics snapshot={chain && connected && wallet.chainId === 1952 && markets.data?.status === "ok" ? accountSnapshot(list,markets.data.value) : null} message="Connect a testnet account with observed balances to inspect its allocation." />
      <RecentOperations />
      <section id="stop" className="scroll-mt-28" data-testid="portfolio-stop">
        <h2 className="section-title">Emergency stop</h2>
        {chain && stoppable.length === 0 ? <p className="mt-2 text-sm text-muted" data-testid="portfolio-stop-empty">{list.length === 0 ? "No v1 lending account was found for this wallet." : list.some(account => account.operatorDiscovery && !account.operatorDiscovery.complete) ? "Grant discovery is incomplete. Additional operators may exist." : "No v1 operator or trigger was found."} A stop is always one page away on <Link href="/strategies#stop" className="text-fg underline underline-offset-4">Strategies</Link>.</p> : null}
        {chain ? null : <p className="mt-2 text-sm text-muted">Example data: the emergency stop sends real transactions and is available once the app reads a deployment. See <Link href="/strategies#stop" className="text-fg underline underline-offset-4">Strategies</Link>.</p>}
        {/* One group, one row per account: the control is always on the overview, the explanation one tap away. */}
        <div className="mt-2 divide-y divide-line border-y border-line empty:hidden" data-testid="portfolio-stop-controls">
          {chain ? stoppable.map((account) => <EmergencyStop key={account.marketId} account={account} compact />) : null}
          <V2EmergencyStop compact />
        </div>
      </section>
      <section id="accounts" className="scroll-mt-28 space-y-6">
        <h2 className="section-title">Accounts</h2>
        {list.length === 0 && !chain ? <p className="text-sm text-muted">No example account.</p> : null}
        {list.map((account) => (
          <AccountView key={account.marketId} account={account} />
        ))}
        {chain ? <CreateAccounts existing={list.map((account) => account.marketId)} /> : null}
      </section>

      <OtherNetworks />
    </div>
  );
}

/**
 * First steps, each marked done only from state the app has actually read. A visitor without a wallet gets one
 * action (connect); after that the next open step is offered on its own, never four cards at once.
 */
function Onboarding({ connected, accounts, strategies, supplied }: { connected: boolean; accounts: number; strategies: number | null; supplied: boolean }) {
  const gate = useWriteGate("account");
  const steps: Array<{ title: string; short: string; body: React.ReactNode; done: boolean; action?: React.ReactNode }> = [
    {
      title: "Connect a wallet on X Layer testnet",
      short: "Connect",
      body: (
        <>
          Transactions need a little test OKB for fees{FAUCET_URL ? <> (<a href={FAUCET_URL} target="_blank" rel="noreferrer" className="text-fg underline underline-offset-4">faucet</a>)</> : null}. Test tokens have no value.
        </>
      ),
      done: connected,
    },
    { title: "Create a Sentinel account", short: "Create account", body: "A smart account you own, one per lending market. It enforces your policy on every risk-increasing action.", done: accounts > 0, action: <ButtonLink href="#accounts">Create an account</ButtonLink> },
    { title: "Fund it and open a position", short: "Fund", body: "Supply collateral or lend through Earn, or borrow through Borrow. Withdrawals always pay you.", done: supplied, action: <ButtonLink href="/markets?view=earn">Open Earn</ButtonLink> },
    { title: "Put a strategy on it", short: "Add a strategy", body: "Adopt a template by signing a bounded, expiring grant for an operator you choose.", done: (strategies ?? 0) > 0, action: <ButtonLink href="/strategies#create">Create a strategy</ButtonLink> },
  ];
  const next = steps.findIndex((step) => !step.done);
  const progress = (
    <ol className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[0.8125rem] sm:justify-start" data-testid="onboarding-steps">
      {steps.map((step, index) => (
        <li key={step.title} className={cx("flex items-center gap-2", step.done ? "text-muted" : index === next ? "font-medium text-fg" : "text-faint")} data-step={index} data-done={String(step.done)} title={step.title}>
          <span className={cx("grid size-5 shrink-0 place-items-center rounded-full text-[0.6875rem]", step.done ? "bg-success-soft text-success" : index === next ? "bg-inverse text-on-inverse" : "bg-raised text-muted")}>{step.done ? <IconCheck size={12} strokeWidth={2.6} /> : index + 1}</span>
          {step.short}
        </li>
      ))}
    </ol>
  );
  const step = steps[next];
  if (!step) return null;
  return (
    <section className="rounded-card bg-subtle p-5 sm:p-7" data-testid="portfolio-onboarding" data-next={next}>
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-[0.8125rem] text-muted">
            Step {next + 1} of {steps.length}
          </p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight">{step.title}</h2>
          <p className="mt-1.5 max-w-xl text-sm text-muted">{step.body}</p>
        </div>
        {step.action ? <div className="shrink-0">{step.action}</div> : null}
      </div>
      <div className="mt-6 border-t border-line pt-4">{progress}</div>
      {gate.allowed || gate.reason === "disconnected" ? null : <p className="mt-4 text-[0.8125rem] text-muted">{gate.message}</p>}
    </section>
  );
}

/**
 * The balance, its accurate name, an allocation bar and the account actions. The value covers v1 Sentinel accounts
 * only, at the markets' mock prices; the line under the figure says so.
 */
function Summary({ accounts }: { accounts: SentinelAccount[] }) {
  const markets = useMarkets();
  const active = useActiveStrategies();
  const chain = services.account.source === "chain";
  const list = markets.data?.status === "ok" ? markets.data.value : null;
  let net: Maybe<bigint> = accounts.length === 0 ? unavailable("No Sentinel account") : list ? ok(0n) : unavailable("Market prices are not loaded");
  // The same three sums the net figure is made of, kept apart for the allocation bar.
  let parts: Maybe<[bigint, bigint, bigint]> = accounts.length === 0 ? unavailable("No Sentinel account") : list ? ok([0n, 0n, 0n]) : unavailable("Market prices are not loaded");
  for (const account of accounts) {
    const m = list?.find((entry) => entry.id === account.marketId);
    if (!m) {
      net = unavailable("A market of one account could not be read");
      parts = unavailable("A market of one account could not be read");
      break;
    }
    const p = account.position;
    const each = all2(all2(usdOf(ok(p.collateralSupplied + p.idleCollateral), m.collateral.token, m.collateral.price), usdOf(ok(p.idleDebtAsset + p.lent), m.debt.token, m.debt.price)), usdOf(ok(p.debt), m.debt.token, m.debt.price));
    const value = mapMaybe(each, ([[c, i], d]) => c + i - d);
    net = mapMaybe(all2(net, value), ([sum, v]) => sum + v);
    parts = mapMaybe(all2(parts, each), ([[sc, si, sd], [[c, i], d]]) => [sc + c, si + i, sd + d] as [bigint, bigint, bigint]);
  }
  const running = active.strategies.filter((entry) => entry.status === "active");
  const incomplete = Boolean(active.v1Partial || active.unavailable || active.v2 === "error");
  const operators = new Set(active.strategies.map((entry) => entry.operator ?? entry.id)).size;
  const assets = parts.status === "ok" ? parts.value[0] + parts.value[1] : 0n;
  const share = (part: bigint) => `${Number((part * 10_000n) / assets) / 100}%`;
  return (
    <section data-testid="portfolio-summary" data-accounts={accounts.length} data-strategies={active.loading || incomplete ? "" : active.strategies.length} data-active={active.loading || incomplete ? "" : running.length}>
      <div className="flex items-center justify-between gap-4">
        <h1 className={PAGE_LABEL}>Portfolio</h1>
        <PortfolioDraftLink existing={accounts.length > 0} />
      </div>
      <div className="figure mt-3" data-testid="portfolio-value">
        {accounts.length === 0 ? <span className="text-faint">—</span> : <Value of={net}>{(v) => formatUsd(v)}</Value>}
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted" data-testid="portfolio-value-name">
        {accounts.length === 0 ? "No v1 lending account was found for this wallet." : "Sentinel lending accounts, net of debt, at mock test prices."} Test tokens have no real value. {chain ? null : <ExampleTag />}
      </p>
      {accounts.length > 0 ? (
        <details className="group mt-1 text-[0.8125rem]" data-testid="portfolio-value-details">
          <summary className="inline-flex min-h-7 items-center gap-1 text-faint hover:text-fg">
            What this includes <IconChevronDown size={13} className="transition-transform group-open:rotate-180" />
          </summary>
          <p className="max-w-xl text-muted">The net of your v1 Sentinel accounts: collateral, lent and idle funds minus debt, at each market&apos;s mock test price. A v2 account&apos;s tokens are listed under Positions and are not part of it.</p>
        </details>
      ) : null}

      {parts.status === "ok" && assets > 0n ? (
        <div className="mt-7 max-w-xl" data-testid="portfolio-allocation">
          <div className="flex h-2 gap-1 overflow-hidden rounded-full" aria-hidden="true">
            {parts.value[0] > 0n ? <span className="rounded-full bg-fg" style={{ width: share(parts.value[0]) }} /> : null}
            {parts.value[1] > 0n ? <span className="rounded-full bg-line-strong" style={{ width: share(parts.value[1]) }} /> : null}
          </div>
          <dl className="num mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-[0.8125rem] text-muted">
            <div className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-fg" aria-hidden="true" />
              <dt>Collateral</dt>
              <dd className="text-fg">{formatUsd(parts.value[0])}</dd>
            </div>
            <div className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-line-strong" aria-hidden="true" />
              <dt>Idle and lent</dt>
              <dd className="text-fg">{formatUsd(parts.value[1])}</dd>
            </div>
            <div className="flex items-center gap-2">
              <dt>Debt</dt>
              <dd className="text-fg">{formatUsd(parts.value[2])}</dd>
            </div>
          </dl>
        </div>
      ) : null}

      <div className="mt-8 grid grid-cols-3 gap-2 sm:flex sm:flex-wrap" data-testid="portfolio-actions">
        <ButtonLink href="/strategies#create" className="col-span-3" data-testid="portfolio-create">
          Create strategy
        </ButtonLink>
        <ButtonLink href="/markets?view=earn" variant="secondary">
          Earn
        </ButtonLink>
        <ButtonLink href="/markets?view=borrow" variant="secondary">
          Borrow
        </ButtonLink>
        <ButtonLink href="/trade" variant="secondary">
          Trade
        </ButtonLink>
      </div>

      <dl className="mt-10 grid grid-cols-2 gap-x-8 gap-y-6 border-t border-line pt-6 md:grid-cols-4">
        <Fact label="Accounts" value={accounts.length} />
        <Fact label="Active strategies" value={active.loading ? "…" : incomplete ? (running.length ? `At least ${running.length}` : "Unavailable") : running.length} sub={active.loading || active.strategies.length <= running.length ? undefined : `${active.strategies.length - running.length} expired, spent or without a trigger`} />
        <Fact label="Automation" value={active.loading ? "…" : incomplete && operators === 0 ? "Unavailable" : operators === 0 ? "Off" : `${operators} operator${operators === 1 ? "" : "s"}`} />
        <Fact label="Withdrawals" value="Only you" />
      </dl>

    </section>
  );
}

function Fact({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.8125rem] text-muted">{label}</dt>
      <dd className="num mt-1 text-xl font-semibold tracking-tight">{value}</dd>
      {sub ? <dd className="mt-0.5 text-xs text-faint">{sub}</dd> : null}
    </div>
  );
}

function RecentOperations() {
  const activity = useActivity();
  const feed = activity.data?.status === "ok" ? activity.data.value : null;
  const fixture = services.activity.source === "fixture";
  const entries = (feed?.entries ?? []).slice(0, 5);
  return (
    <section className="space-y-4" data-testid="portfolio-recent" data-count={activity.isPending ? "" : entries.length}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="section-title">Recent activity</h2>
        <Link href="/activity" className="text-[0.8125rem] font-medium text-muted underline underline-offset-4 hover:text-fg">
          All activity
        </Link>
      </div>
      {activity.isPending ? (
        <p className="flex items-center gap-2 border-y border-line py-4 text-sm text-muted" data-testid="portfolio-recent-loading">
          <IconSpinner size={15} /> Reading recent activity from the chain…
        </p>
      ) : feed === null ? (
        <p className="text-sm text-muted">{activity.data?.status === "unavailable" ? activity.data.reason : "Activity could not be loaded."}</p>
      ) : entries.length === 0 ? (
        <p className="border-y border-line py-4 text-sm text-muted">No operation{feed.coverage && !feed.coverage.complete ? " was found in the blocks that were read" : " yet"}.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {entries.map((entry) => (
            <li key={entry.id} className="flex items-center justify-between gap-4 py-3.5 text-sm" data-recent={entry.id}>
              <span className="flex min-w-0 items-center gap-3">
                <span className={cx("size-2 shrink-0 rounded-full", entry.result === "allowed" ? "bg-success" : "bg-danger")} aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{entry.title}</span>
                  <span className="block text-xs text-faint">
                    {entry.result === "allowed" ? "Allowed" : entry.result === "rejected" ? "Rejected" : "Failed"} · {entry.actor === "operator" ? "Operator" : "You"}
                    {fixture ? <ExampleTag className="ml-2" /> : null}
                  </span>
                </span>
              </span>
              <span className="num shrink-0 text-right text-[0.8125rem] text-muted">
                {entry.amount ? <span className="block text-fg">{tokenAmount(entry.amount.value, entry.amount.token)}</span> : null}
                {formatTime(entry.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {feed?.coverage && !feed.coverage.complete ? <p className="text-xs text-faint">{feed.snapshot ? <MergedCoverageText feed={feed} /> : <LogCoverageText coverage={feed.coverage} />}</p> : null}
    </section>
  );
}

function AccountView({ account }: { account: SentinelAccount }) {
  const market = useMarket(account.marketId);
  const gate = useWriteGate("account");
  const [withdrawing, setWithdrawing] = useState(false);
  const m = market.data?.status === "ok" ? market.data.value : null;
  // A line, not a grey block: a block that size reads as a broken page while the market is being read.
  if (market.isPending) {
    return (
      <p className="flex items-center gap-2 border-t border-line pt-6 text-sm text-muted" data-loading>
        <IconSpinner size={15} /> Reading account…
      </p>
    );
  }
  if (!m) return <EmptyState title="Market data unavailable">The market for this account could not be loaded.</EmptyState>;

  const p = account.position;
  const ltv = positionLtv(m, p);
  const collateralUsd = usdOf(ok(p.collateralSupplied + p.idleCollateral), m.collateral.token, m.collateral.price);
  const debtAssetUsd = usdOf(ok(p.idleDebtAsset), m.debt.token, m.debt.price);
  const debtUsd = usdOf(ok(p.debt), m.debt.token, m.debt.price);
  const net = mapMaybe(all2(all2(collateralUsd, debtAssetUsd), debtUsd), ([[c, i], d]) => c + i - d);
  const operator = account.operators.find((grant) => !grant.revoked) ?? null;
  const marketHref = `/markets/${m.id}`;
  const policyHref = `/sentinel/policy?market=${m.id}`;
  const automateHref = `/strategies?market=${m.id}`;
  const chain = services.account.source === "chain";

  return (
    <div className="border-t border-line pt-6" data-testid="sentinel-account" data-market={m.id} data-account={account.address.status === "ok" ? account.address.value : undefined}>
      <div>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
              <IconShield size={16} className="text-fg" />
              <span className="font-medium text-fg">Sentinel account</span>
              <Link href={marketHref} className="rounded underline-offset-4 hover:text-fg hover:underline">
                {marketTitle(m)}, market #{m.index}
              </Link>
            </div>
            <div className="num mt-2 text-2xl font-semibold tracking-tight sm:text-[1.75rem]">
              <Value of={net}>{(v) => formatUsd(v)}</Value>
            </div>
            <p className="mt-1 text-xs text-faint">Net value at the market&apos;s mock test prices.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={marketHref} size="sm" variant="secondary">
              Supply or borrow <IconArrowRight size={15} />
            </ButtonLink>
            <ButtonLink href={marketHref} size="sm" variant="secondary">
              Repay
            </ButtonLink>
            <Button size="sm" variant="secondary" disabled={!gate.allowed || !chain} title={gate.allowed ? undefined : gate.message} onClick={() => setWithdrawing(true)} data-testid="withdraw-open">
              {!gate.allowed ? <IconLock size={14} /> : null} Withdraw to owner
            </Button>
          </div>
        </div>

        <dl className="num mt-5 grid grid-cols-2 gap-x-8 gap-y-3 text-sm md:grid-cols-4">
          <Small label="Collateral" value={<Amount value={p.collateralSupplied} token={m.collateral.token} />} sub={p.collateralEntered ? "Enabled as collateral" : "Not enabled"} />
          <Small label="Debt" value={<Amount value={p.debt} token={m.debt.token} />} sub="Includes accrued interest" />
          <Small label="Idle funds" value={<Amount value={p.idleDebtAsset} token={m.debt.token} />} sub={tokenAmount(p.idleCollateral, m.collateral.token)} />
          <Small label="Loan-to-value" value={<Value of={ltv}>{(v) => formatBps(v)}</Value>} sub="Estimate" />
        </dl>
        {chain ? <WithdrawSheet account={account} market={m} open={withdrawing} onClose={() => setWithdrawing(false)} /> : null}
        {!gate.allowed ? <p className="mt-4 text-[0.8125rem] text-muted">{gate.message}</p> : null}
      </div>

      {/* The account's own detail view: what bounds it and who may act on it. Collapsed on the overview. */}
      <details className="group mt-3" data-testid="account-details">
        <summary className="flex min-h-11 items-center justify-between gap-3 text-sm text-muted hover:text-fg">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            Limits, policy and automation
            {operator ? operator.expired ? <Badge tone="warning">Grant expired</Badge> : <Badge tone="success">Operator authorised</Badge> : null}
          </span>
          <IconChevronDown size={16} className="shrink-0 transition-transform group-open:rotate-180" />
        </summary>
        <div className="space-y-8 pt-2 pb-6">
          <LtvMeter
            value={ltv}
            markers={[
              ...(account.autoRepayTriggerBps > 0 ? [{ bps: account.autoRepayTriggerBps, label: "Auto-repay trigger" }] : []),
              ...(account.policy.identified ? [{ bps: account.policy.spec.params.maxLtvBps, label: "Your cap" }] : []),
              ...(m.policy.identified ? [{ bps: m.policy.spec.params.maxLtvBps, label: "Market policy cap" }] : []),
              { bps: m.limits.liquidationLtvBps, label: "Liquidation", tone: "danger" as const },
            ]}
          />
          <div className="grid gap-8 lg:grid-cols-2">
            <section>
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="text-sm font-semibold">Your policy</h3>
                <Link href={policyHref} className="text-sm font-medium underline underline-offset-4">
                  Edit
                </Link>
              </div>
              <p className="mt-1 text-[0.8125rem] text-muted">Checked inside the contract before the market is asked.</p>
              <div className="mt-4">
                <PolicyRules record={account.policy} />
              </div>
            </section>
            <section>
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="text-sm font-semibold">Auto-repay</h3>
                {operator ? operator.expired ? <Badge tone="warning">Expired</Badge> : <Badge tone="success">Authorised</Badge> : <Badge>Off</Badge>}
              </div>
              <p className="mt-1 text-[0.8125rem] text-muted">A keeper may repay debt from this account&apos;s idle funds when your trigger is reached.</p>
              <dl className="mt-3 divide-y divide-line">
                <DefinitionRow label="Trigger">{account.autoRepayTriggerBps > 0 ? `Loan-to-value ≥ ${formatBps(account.autoRepayTriggerBps)}` : "Disabled"}</DefinitionRow>
                {operator ? (
                  <>
                    <DefinitionRow label="Operator">{operator.operator.status === "ok" ? <span className="font-mono text-[0.8125rem]">{shortAddress(operator.operator.value)}</span> : operator.label}</DefinitionRow>
                    <DefinitionRow label="May">
                      {[(operator.opsMask & (1 << Op.REPAY)) !== 0 ? "Repay" : null, (operator.opsMask & (1 << Op.BORROW)) !== 0 ? "Borrow" : null].filter(Boolean).join(", ") || "Nothing"}
                    </DefinitionRow>
                    <DefinitionRow label="Budget left">
                      {tokenAmount(operator.remaining, m.debt.token)}
                      {operator.granted.status === "ok" ? ` of ${tokenAmount(operator.granted.value, m.debt.token, 0)}` : ""}
                    </DefinitionRow>
                    <DefinitionRow label="Expires">
                      {formatDay(operator.expiresAt)}
                      {operator.expired ? " (expired)" : ""}
                    </DefinitionRow>
                  </>
                ) : null}
              </dl>
              <Notice className="mt-4" icon={<IconBot size={18} />} title="An operator can never withdraw">
                Withdrawals always pay the owner, and only the owner can change the policy or permissions. Automation is not a guarantee: prices, liquidity and network conditions can prevent a repayment in time.
              </Notice>
              <Link href={automateHref} className="mt-4 inline-block text-sm font-medium underline underline-offset-4">
                Manage, check or revoke
              </Link>
            </section>
          </div>
        </div>
      </details>
    </div>
  );
}

/** A secondary figure on an account: small, so the net value stays the only large number. */
function Small({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 font-medium break-words">{value}</dd>
      {sub ? <dd className="text-xs text-faint">{sub}</dd> : null}
    </div>
  );
}

/**
 * Owner-only withdrawal of IDLE funds: `withdraw(asset, amount)` on the account always pays the immutable owner.
 * It is not a redeem. Supplied collateral stays in the market until it is withdrawn there first.
 */
function WithdrawSheet({ account, market, open, onClose }: { account: SentinelAccount; market: Market; open: boolean; onClose: () => void }) {
  const gate = useWriteGate("account");
  const tx = useChainTx();
  const [asset, setAsset] = useState<"debt" | "collateral">("debt");
  const [text, setText] = useState("");
  const reset = tx.reset;
  useEffect(() => {
    if (!open) {
      setText("");
      reset();
    }
  }, [open, reset]);
  const token = asset === "debt" ? market.debt.token : market.collateral.token;
  const idle = asset === "debt" ? account.position.idleDebtAsset : account.position.idleCollateral;
  const parsed = parseAmount(text, token.decimals);
  const amount = parsed.ok && parsed.value > 0n ? parsed.value : null;
  const tooMuch = amount !== null && amount > idle;
  const ready = gate.allowed && amount !== null && !tooMuch && account.address.status === "ok" && token.address.status === "ok" && tx.state.phase !== "running";
  const submit = async () => {
    if (!ready || account.address.status !== "ok" || token.address.status !== "ok" || amount === null) return;
    const result = await tx.run(withdrawPlan(account.address.value, token.address.value, amount, token.symbol), `${tokenAmount(amount, token)} sent from your Sentinel account to your wallet.`);
    if (result.ok) setText("");
  };
  return (
    <Sheet open={open} onClose={onClose} title="Withdraw to owner">
      <div className="space-y-5" data-testid="withdraw-sheet">
        <p className="text-sm text-muted">
          Sends idle funds from this account to its owner: your wallet{account.owner.status === "ok" ? <> (<span className="font-mono text-[0.8125rem]">{shortAddress(account.owner.value)}</span>)</> : null}. No other destination exists, and only the owner can call it.
        </p>
        <div className="grid grid-cols-2 gap-2 text-sm">
          {(["debt", "collateral"] as const).map((option) => {
            const t = option === "debt" ? market.debt.token : market.collateral.token;
            return (
              <button key={option} type="button" aria-pressed={asset === option} onClick={() => { setAsset(option); setText(""); }} className={`min-h-11 rounded-control border px-3 py-2 text-left font-medium ${asset === option ? "border-fg" : "border-line text-muted hover:text-fg"}`} data-testid={`withdraw-asset-${option}`}>
                <span className="inline-flex items-center gap-2"><AssetIcon chainId={WRITE_CHAIN_ID} address={t.address.status === "ok" ? t.address.value : undefined} size={20} />{t.symbol}</span>
                <span className="num block text-xs font-normal text-muted">Idle: {tokenAmount(option === "debt" ? account.position.idleDebtAsset : account.position.idleCollateral, t)}</span>
              </button>
            );
          })}
        </div>
        <AmountInput label="Amount" token={token} value={text} onChange={setText} max={idle} maxLabel="Idle in account" />
        {tooMuch ? <p className="text-sm text-danger">Only {tokenAmount(idle, token)} is idle in the account.</p> : null}
        {account.position.debt > 0n && asset === "debt" ? (
          <Notice tone="warning" title="You still have debt">
            Idle {market.debt.token.symbol} is what you, or an authorised operator, can repay with. Withdrawing it leaves less for a repayment.
          </Notice>
        ) : null}
        <p className="text-[0.8125rem] text-muted">Supplied collateral is not idle. To take it out, withdraw it on the market page first; it then becomes idle in this account.</p>
        <TxFeedback state={tx.state} chainId={WRITE_CHAIN_ID} marketId={market.id} />
        <Button className="w-full" size="lg" disabled={!ready} onClick={submit} data-testid="withdraw-submit">
          {!gate.allowed ? <IconLock size={17} /> : null} Withdraw {token.symbol} to my wallet
        </Button>
        {!gate.allowed ? <p className="text-center text-[0.8125rem] text-muted">{gate.message}</p> : null}
      </div>
    </Sheet>
  );
}

/** Chain mode: one Sentinel account per market, created from the owner's wallet with the published account policy. */
function CreateAccounts({ existing }: { existing: string[] }) {
  const markets = useMarkets();
  const gate = useWriteGate("account");
  const tx = useChainTx();
  const open = markets.data?.status === "ok" ? markets.data.value.filter((market) => !existing.includes(market.id)) : [];
  if (open.length === 0 && tx.state.phase === "idle") return null;
  return (
    <section className="border-t border-line pt-6" data-testid="create-accounts">
      <h3 className="text-sm font-medium">Create a Sentinel account</h3>
      <p className="mt-0.5 text-[0.8125rem] text-muted">One account per market, with the published account policy attached.</p>
      <ul className="mt-2 divide-y divide-line">
        {open.map((market) => (
          <li key={market.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="text-sm">
              <span className="font-medium">{marketTitle(market)}</span> <span className="text-muted">· market #{market.index}{market.active ? "" : " · inactive"}</span>
            </div>
            <Button size="sm" variant="secondary" disabled={!gate.allowed || tx.state.phase === "running" || market.controller.status !== "ok"} onClick={() => market.controller.status === "ok" && tx.run(createAccountPlan(market.controller.value), `Sentinel account created for market #${market.index}.`)} data-testid={`create-account-${market.id}`}>
              {!gate.allowed ? <IconLock size={15} /> : null} Create account
            </Button>
          </li>
        ))}
      </ul>
      <div className="space-y-3 pt-2">
        {!gate.allowed ? <p className="text-[0.8125rem] text-muted">{gate.message}</p> : null}
        <TxFeedback state={tx.state} chainId={WRITE_CHAIN_ID} />
      </div>
    </section>
  );
}
