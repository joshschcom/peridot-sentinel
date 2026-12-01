"use client";
import { useEffect, useMemo, useState } from "react";
import { marketTitle } from "@/components/domain/market-bits";
import { MainnetAreaNotice } from "@/components/domain/mainnet-pilot";
import { PolicyIdentity, PolicyRules } from "@/components/domain/policy-card";
import Link from "next/link";
import { Button, ButtonLink, DefinitionRow, ExampleTag, Mono, Notice, cx } from "@/components/ui/core";
import { IconAlert, IconChevronDown, IconInfo, IconLock, IconSpinner } from "@/components/ui/icons";
import { useAccounts, useMarket, useMarkets } from "@/hooks/use-data";
import { useEnvironment } from "@/hooks/use-environment";
import { useWriteGate } from "@/hooks/use-wallet";
import { formatBps } from "@/lib/amount";
import { services } from "@/services";
import { ACCOUNT_SELECTABLE_OPS, LOCAL_PREVIEW_LABEL, OP_LABEL, Op, type OpId, accountPolicySpec, compileSpec, evaluateLocally } from "@/lib/policy";
import type { PolicyRecord, SentinelAccount } from "@/services/types";
import { SentinelHeader } from "./sentinel-common";

export function SentinelPolicy() {
  const { isMainnet } = useEnvironment();
  if (isMainnet) {
    return (
      <MainnetAreaNotice
        area="strategies"
        eyebrow="Personal · Account policy"
        title="Account policy"
        description="Compiled personal account rules enforced on chain."
        summary="Sentinel account policies are configured and enforced on X Layer Testnet (1952). Mainnet account policy writes are disabled."
        whatIsDisabled={[
          "Attaching or editing mainnet Sentinel account policies.",
        ]}
      />
    );
  }
  return <TestnetSentinelPolicy />;
}

function TestnetSentinelPolicy() {
  const accounts = useAccounts();
  const markets = useMarkets();
  const list = accounts.data?.status === "ok" ? accounts.data.value : [];
  // One account per market. `?market=<id>` selects it; read after mount so the page can still be prerendered.
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    setSelected(new URLSearchParams(window.location.search).get("market"));
  }, []);
  const account = list.find((entry) => selected !== null && entry.marketId.toLowerCase() === selected.toLowerCase()) ?? list[0] ?? null;
  const choose = (marketId: string) => {
    setSelected(marketId);
    window.history.replaceState(null, "", `?market=${marketId}${window.location.hash}`);
  };
  const label = (entry: SentinelAccount) => {
    const market = markets.data?.status === "ok" ? markets.data.value.find((m) => m.id === entry.marketId) : undefined;
    return market ? `${marketTitle(market)}, market #${market.index}${market.policy.identified ? ` (market cap ${formatBps(market.policy.spec.params.maxLtvBps)})` : ""}` : entry.marketId;
  };
  return (
    <div className="space-y-10">
      <SentinelHeader
        title="Account policy"
        description="Your own limits, enforced by the account contract. Only you can change them."
        actions={
          <ButtonLink href="/portfolio" variant="secondary" size="sm">
            Back to Portfolio
          </ButtonLink>
        }
      />
      {accounts.isPending ? (
        <p className="flex items-center gap-2 border-y border-line py-4 text-sm text-muted" data-loading>
          <IconSpinner size={15} /> Reading your accounts…
        </p>
      ) : account ? (
        <>
          {list.length > 1 ? (
            <label className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
              <span className="text-muted">Account</span>
              <select id="account-select" value={account.marketId} onChange={(event) => choose(event.target.value)} className="h-10 w-full max-w-md min-w-0 rounded-control border border-line-strong bg-bg px-3">
                {list.map((entry) => (
                  <option key={entry.marketId} value={entry.marketId}>
                    {label(entry)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <Editor key={account.marketId} account={account} />
        </>
      ) : accounts.data?.status === "unavailable" ? (
        <div className="border-y border-line py-8">
          <h2 className="text-xl font-semibold tracking-tight">Account data unavailable</h2>
          <p className="mt-1.5 max-w-md text-sm text-muted [overflow-wrap:anywhere]">{accounts.data.reason}</p>
        </div>
      ) : (
        <div className="border-y border-line py-8">
          <h2 className="text-xl font-semibold tracking-tight">No Sentinel account yet</h2>
          <p className="mt-1.5 max-w-md text-sm text-muted">Create an account from Portfolio first. A policy is attached when the account is created.</p>
          <Link href="/portfolio#accounts" className="mt-5 inline-block text-sm font-medium underline underline-offset-4">
            Create an account
          </Link>
        </div>
      )}
    </div>
  );
}

function Editor({ account }: { account: SentinelAccount }) {
  const market = useMarket(account.marketId);
  const m = market.data?.status === "ok" ? market.data.value : null;
  const gate = useWriteGate("policy");
  const chain = services.policy.source === "chain";
  const current = account.policy.spec.params;
  const [capBps, setCapBps] = useState(current.maxLtvBps);
  const [ops, setOps] = useState<OpId[]>([...current.allowedOps] as OpId[]);
  const [tryOp, setTryOp] = useState<OpId>(Op.BORROW);
  const [tryLtv, setTryLtv] = useState(current.maxLtvBps + 300);
  const [fresh, setFresh] = useState(true);

  const draft = useMemo<PolicyRecord>(() => {
    const spec = accountPolicySpec(capBps, ops, account.policy.spec.label);
    return { identified: true, spec, compiled: compileSpec(spec), registration: { status: "unavailable", reason: "A changed policy is a new circuit. It must be fabricated and registered before it can be attached. On this deployment only the registry's registrar can register account policies." } };
  }, [capBps, ops, account.policy.spec.label]);
  const changed = capBps !== current.maxLtvBps || [...ops].sort().join() !== [...current.allowedOps].sort().join();
  const shown = changed ? draft : account.policy;
  const marketCap = m?.policy.spec.params.maxLtvBps ?? null;
  const trial = shown.compiled.status === "ok" ? evaluateLocally(shown.compiled.value, { op: tryOp, oracleFresh: fresh, postLtvBps: tryLtv, cashOk: true }) : null;

  const toggle = (op: OpId) => setOps((list) => (list.includes(op) ? list.filter((entry) => entry !== op) : [...list, op]));

  const FIELD = "mt-1.5 h-11 w-full rounded-control border border-line-strong bg-bg px-3";
  return (
    <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_23rem]">
      <div className="min-w-0 space-y-14">
        <section>
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="section-title">Limits</h2>
            <span className="inline-flex items-center gap-1.5 text-[0.8125rem] text-muted">
              <span className={cx("size-1.5 rounded-full", changed ? "bg-warning" : "bg-success")} aria-hidden="true" />
              {changed ? "Unsaved draft" : "Current"}
            </span>
          </div>
          {m ? <p className="mt-1 text-sm text-muted">{`Applies to your account on ${marketTitle(m)}, market #${m.index}.`}</p> : null}
          <div className="mt-6 space-y-8">
            <div>
              <div className="flex items-baseline justify-between gap-4">
                <label htmlFor="cap" className="text-sm font-medium">
                  Maximum loan-to-value
                </label>
                <output htmlFor="cap" className="num text-4xl font-semibold tracking-tight">
                  {formatBps(capBps)}
                </output>
              </div>
              <input id="cap" type="range" min={0} max={10000} step={50} value={capBps} onChange={(event) => setCapBps(Number.parseInt(event.target.value, 10))} className="mt-3 h-11 w-full" />
              <div className="num flex justify-between text-xs text-faint">
                <span>0%</span>
                <span>50%</span>
                <span>100%</span>
              </div>
              {marketCap !== null && capBps > marketCap ? (
                <Notice className="mt-4" tone="warning" icon={<IconAlert size={18} />} title="Looser than the market">
                  This market&apos;s policy caps loan-to-value at {formatBps(marketCap)}. Above that the market rule decides, so your cap would never be the binding limit.
                </Notice>
              ) : marketCap !== null ? (
                <p className="mt-3 text-[0.8125rem] text-muted">
                  The market allows up to <span className="num text-fg">{formatBps(marketCap)}</span>. Your cap is stricter and is checked first.
                </p>
              ) : null}
            </div>

            <fieldset>
              <legend className="text-sm font-medium">Actions this account may take</legend>
              <div className="mt-2 divide-y divide-line border-y border-line">
                {ACCOUNT_SELECTABLE_OPS.map((op) => (
                  <label key={op} className={cx("flex min-h-12 items-center gap-3 text-sm", ops.includes(op) ? "" : "text-muted")}>
                    <input type="checkbox" className="size-4" checked={ops.includes(op)} onChange={() => toggle(op)} />
                    {OP_LABEL[op]}
                  </label>
                ))}
              </div>
              <p className="mt-3 text-[0.8125rem] text-faint">Repaying debt and enabling collateral are always allowed. No policy can block them.</p>
            </fieldset>
          </div>
        </section>

        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="section-title">Try it</h2>
            <span className="text-[0.8125rem] text-faint">{LOCAL_PREVIEW_LABEL}</span>
          </div>
          <p className="mt-1 text-sm text-muted">Runs the compiled circuit in your browser. This is not an on-chain evaluation.</p>
          <div className="mt-5 space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="block text-sm">
                <span className="font-medium">Action</span>
                <select value={tryOp} onChange={(event) => setTryOp(Number(event.target.value) as OpId)} className={FIELD}>
                  {ACCOUNT_SELECTABLE_OPS.map((op) => (
                    <option key={op} value={op}>
                      {OP_LABEL[op]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="font-medium">Loan-to-value after</span>
                <span className="mt-1.5 flex h-11 items-center rounded-control border border-line-strong bg-bg px-3 focus-within:border-fg">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={String(tryLtv)}
                    onChange={(event) => {
                      const digits = event.target.value.replace(/\D/g, "").slice(0, 5);
                      setTryLtv(Math.min(digits === "" ? 0 : Number.parseInt(digits, 10), 10000));
                    }}
                    className="num w-full min-w-0 bg-transparent outline-none"
                    aria-describedby="bps-hint"
                  />
                  <span id="bps-hint" className="shrink-0 text-xs text-muted">
                    bps = {formatBps(tryLtv)}
                  </span>
                </span>
              </label>
              <label className="flex items-center gap-3 self-end text-sm sm:h-11">
                <input type="checkbox" className="size-4" checked={fresh} onChange={(event) => setFresh(event.target.checked)} />
                Price feed is fresh
              </label>
            </div>
            {trial === null ? (
              <Notice tone="danger" icon={<IconAlert size={18} />} title="Policy does not compile">
                {shown.compiled.status === "unavailable" ? shown.compiled.reason : null}
              </Notice>
            ) : trial.status === "ok" ? (
              <div className="border-y border-line py-4" data-testid="trial-result">
                <div className="flex items-center gap-2 text-base font-semibold">
                  <span className={cx("size-2 shrink-0 rounded-full", trial.value.allow ? "bg-success" : "bg-warning")} aria-hidden="true" />
                  {trial.value.allow ? "Allowed" : "Denied by your policy"}
                </div>
                <p className="num mt-0.5 text-[0.8125rem] text-muted">
                  {OP_LABEL[tryOp]} at {formatBps(tryLtv)} loan-to-value, cap {formatBps(shown.spec.params.maxLtvBps)}
                </p>
                <details className="group mt-1 text-[0.8125rem]">
                  <summary className="inline-flex min-h-8 items-center gap-1 text-faint hover:text-fg">
                    Circuit inputs and output <IconChevronDown size={13} className="transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="pb-1 text-muted">
                    inputs <Mono>{trial.value.inputs}</Mono> · output <Mono>{trial.value.output}</Mono>
                  </p>
                </details>
              </div>
            ) : (
              <Notice icon={<IconInfo size={18} />} title="Cannot be evaluated">
                {trial.reason}
              </Notice>
            )}
          </div>
        </section>

        <section id="automation" className="scroll-mt-28">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="section-title">Operators and auto-repay</h2>
            {chain ? null : <ExampleTag />}
          </div>
          <div className="mt-3" data-testid="automation-summary">
            <dl className="divide-y divide-line border-y border-line">
              <DefinitionRow label="Auto-repay trigger">{account.autoRepayTriggerBps > 0 ? `≥ ${formatBps(account.autoRepayTriggerBps)} loan-to-value` : "Disabled"}</DefinitionRow>
              <DefinitionRow label="Authorised operators">{account.operators.filter((entry) => !entry.revoked).length}</DefinitionRow>
            </dl>
            <ButtonLink href={`/strategies?market=${account.marketId}`} variant="secondary" size="sm" className="mt-4" data-testid="open-automate">
              Manage in Strategies
            </ButtonLink>
          </div>
        </section>
      </div>

      <aside>
        <div className="rounded-card bg-subtle p-5 sm:p-7 lg:sticky lg:top-28">
          <h2 className="section-title">{changed ? "Draft policy" : "Active policy"}</h2>
          <div className="mt-5 space-y-5">
            <PolicyRules record={shown} />
            <PolicyIdentity record={shown} />
            <div className="space-y-2.5 border-t border-line pt-5">
              {/* Honest lock: setPolicy only accepts a registered ACCOUNT policy, and registering one is registrar-only here. */}
              <Button className="w-full" size="lg" disabled data-testid="authorise-policy">
                <IconLock size={17} />
                Authorise policy
              </Button>
              <p className="text-[0.8125rem] text-muted" data-testid="write-gate-reason">
                {!gate.allowed
                  ? gate.message
                  : changed
                    ? "This draft cannot be attached from the app: an account policy must first be registered, and on this deployment only the registry's registrar can do that."
                    : "This is the policy your account enforces now. A different limit is a different circuit, which the registrar has to register first."}
              </p>
              {changed ? (
                <Button variant="ghost" className="w-full" onClick={() => { setCapBps(current.maxLtvBps); setOps([...current.allowedOps] as OpId[]); }}>
                  Discard draft
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
