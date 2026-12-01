"use client";
import { Help } from "@/components/ui/tooltip";
import { useEffect, useMemo, useState } from "react";
import { Button, ExampleTag, Notice, Value, cx } from "@/components/ui/core";
import { IconAlert, IconLock, IconSpinner } from "@/components/ui/icons";
import { useOperationPreview } from "@/hooks/use-data";
import { useChainTx } from "@/hooks/use-chain-tx";
import { useWriteGate } from "@/hooks/use-wallet";
import { formatAmount, formatBps, parseAmount } from "@/lib/amount";
import { WRITE_CHAIN_ID } from "@/lib/chains";
import type { Maybe } from "@/lib/maybe";
import { Op, type OpId } from "@/lib/policy";
import { RUNTIME } from "@/services";
import { mintTestTokensPlan, operationPlan } from "@/services/chain/plans";
import type { ActingPath, Leg, Market, OperationRequest, Position, SentinelAccount } from "@/services/types";
import { TokenGlyph } from "./market-bits";
import { AmountInput } from "./amount-input";
import { LtvMeter, type LtvMarker } from "./ltv-meter";
import { CheckList, OtherLayerNote, PreviewEvidence, RejectionCallout, friendlyFromPreview } from "./policy-checks";
import { TxFeedback, useSimulatedTx } from "./tx-feedback";

export type ActionTab = "supply" | "borrow" | "repay" | "withdraw";
const TABS: Array<{ id: ActionTab; label: string; op: OpId; amount: string }> = [
  { id: "supply", label: "Supply", op: Op.SUPPLY, amount: "You supply" },
  { id: "borrow", label: "Borrow", op: Op.BORROW, amount: "You borrow" },
  { id: "repay", label: "Repay", op: Op.REPAY, amount: "You repay" },
  { id: "withdraw", label: "Withdraw", op: Op.REDEEM, amount: "You withdraw" },
];

/**
 * The transaction widget of a market: four tabs, who acts, the asset and amount, the rate that applies, loan-to-value,
 * and one action. The page draws the frame around it (a bordered widget on desktop, a sheet on phones).
 *
 * `path` is controlled by the page so the position rows and the widget always describe the same holder. `ltv` and
 * `markers` are that holder's current loan-to-value and the limits that govern it, computed by the page.
 */
export function ActionPanel({ market, account, direct, initialTab = "supply", path, onPathChange, ltv, markers }: { market: Market; account: SentinelAccount | null; direct: Position | null; initialTab?: ActionTab; path: ActingPath; onPathChange: (path: ActingPath) => void; ltv: Maybe<number>; markers: LtvMarker[] }) {
  const [tab, setTab] = useState<ActionTab>(initialTab);
  const setPath = onPathChange;
  const [leg, setLeg] = useState<Leg>("collateral");
  const [text, setText] = useState("");
  const gate = useWriteGate("market");
  const simulatedTx = useSimulatedTx();
  const chainTx = useChainTx();
  const tx = gate.allowed ? chainTx : simulatedTx;
  const resetSimulated = simulatedTx.reset;
  const resetChain = chainTx.reset;

  const op = TABS.find((entry) => entry.id === tab)!.op;
  // Borrow and repay are always in the debt asset. Lending the debt asset is a wallet action; the Sentinel account supplies collateral only.
  const effectiveLeg: Leg = tab === "borrow" || tab === "repay" ? "debt" : path === "sentinel" ? "collateral" : leg;
  const token = effectiveLeg === "collateral" ? market.collateral.token : market.debt.token;
  const position = path === "sentinel" ? (account?.position ?? null) : direct;

  useEffect(() => {
    setText("");
    resetSimulated();
    resetChain();
  }, [tab, path, effectiveLeg, resetSimulated, resetChain]);

  const parsed = parseAmount(text, token.decimals);
  const amount = parsed.ok && parsed.value > 0n ? parsed.value : null;
  const request = useMemo<OperationRequest | null>(() => (amount !== null && position ? { marketId: market.id, path, op, leg: effectiveLeg, amount } : null), [amount, position, market.id, path, op, effectiveLeg]);
  const preview = useOperationPreview(request);
  const data = request && preview.data && preview.data.request.amount === request.amount && preview.data.request.op === request.op && preview.data.request.path === request.path ? preview.data : null;
  const rejection = data ? friendlyFromPreview(data) : null;

  const max = !position
    ? undefined
    : tab === "supply"
      ? effectiveLeg === "collateral" ? position.idleCollateral : position.idleDebtAsset
      : tab === "repay"
        ? position.idleDebtAsset < position.debt ? position.idleDebtAsset : position.debt
        : tab === "withdraw"
          ? effectiveLeg === "collateral" ? position.collateralSupplied : position.lent
          : undefined;
  const maxLabel = tab === "supply" ? "Available" : tab === "repay" ? "Repayable" : "Supplied";

  const actionLabel = `${TABS.find((entry) => entry.id === tab)!.label} ${token.symbol}`;
  const needsApproval = path === "direct" && (tab === "supply" || tab === "repay");
  const inactiveBlock = !market.active && tab === "borrow";

  const summary = data ? `${formatAmount(data.request.amount, token.decimals)} ${token.symbol} · ${actionLabel}` : actionLabel;
  const execute = async () => {
    if (!data || !gate.allowed) return;
    const result = await chainTx.run(operationPlan(market, data.request, path === "sentinel" ? account : null), summary);
    if (result.ok) setText("");
  };
  const simulate = () => {
    if (!data) return;
    simulatedTx.run({
      approval: needsApproval ? `Approve ${token.symbol}` : undefined,
      action: `${actionLabel} from ${path === "sentinel" ? "your Sentinel account" : "your wallet"}`,
      simulatedFailure: rejection,
      successSummary: `${formatAmount(data.request.amount, token.decimals)} ${token.symbol} · loan-to-value ${data.ltvBeforeBps.status === "ok" ? formatBps(data.ltvBeforeBps.value) : "n/a"} → ${data.ltvAfterBps.status === "ok" ? formatBps(data.ltvAfterBps.value) : "n/a"}`,
    });
  };

  const percent = (value: Maybe<number>, missing: string) => (value.status === "ok" ? formatBps(value.value) : missing);
  // The rate belongs to the debt asset: lending it earns the supply rate, borrowing it costs the borrow rate.
  // A collateral amount has no rate of its own here, so no rate row is shown for it.
  const rate =
    tab === "borrow" || tab === "repay"
      ? { label: "Borrow rate", value: <Value of={market.debt.borrowAprBps} short>{(v) => `${formatBps(v)} APR · variable`}</Value> }
      : effectiveLeg === "debt"
        ? { label: "Supply rate", value: <Value of={market.debt.supplyAprBps} short>{(v) => `${formatBps(v)} APR · variable`}</Value> }
        : null;

  return (
    <div className="space-y-2" data-testid="action-panel">
      <div role="tablist" aria-label="Action" className="flex gap-1 px-1 pt-1">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            role="tab"
            type="button"
            aria-selected={tab === entry.id}
            onClick={() => setTab(entry.id)}
            className={cx("h-9 min-w-0 flex-1 rounded-full text-sm font-medium whitespace-nowrap transition-colors xs:flex-none xs:px-4 xs:text-[0.9375rem]", tab === entry.id ? "bg-subtle text-fg" : "text-muted hover:text-fg")}
          >
            {entry.label}
          </button>
        ))}
      </div>

      <div className="space-y-1 px-3 py-1 text-[0.8125rem]">
        {/* A phone column is too narrow for the note beside the choice, so there the choice spans the row and the note sits under it. */}
        <div role="group" aria-label="Act as" className="flex flex-col-reverse gap-1.5 xs:min-h-9 xs:flex-row xs:items-center xs:justify-between xs:gap-3">
          <span className="min-w-0 px-1 text-xs leading-snug text-muted xs:px-0 xs:text-[0.8125rem]">{!account ? "No Sentinel account: market policy only" : path === "sentinel" ? "Your policy applies" : "Market policy only"}</span>
          <Segments stretch>
            <Segment active={path === "sentinel"} disabled={!account} onClick={() => setPath("sentinel")}>
              Sentinel account
            </Segment>
            <Segment active={path === "direct"} onClick={() => setPath("direct")}>
              Wallet
            </Segment>
          </Segments>
        </div>
        {path === "direct" && (tab === "supply" || tab === "withdraw") ? (
          <div role="group" aria-label="Asset" className="flex min-h-9 items-center justify-between gap-3">
            <span className="min-w-0 text-muted">Asset</span>
            <Segments>
              {(["collateral", "debt"] as const).map((option) => (
                <Segment key={option} active={leg === option} onClick={() => setLeg(option)}>
                  {option === "collateral" ? `${market.collateral.token.symbol} collateral` : `Lend ${market.debt.token.symbol}`}
                </Segment>
              ))}
            </Segments>
          </div>
        ) : null}
      </div>

      {position ? (
        <AmountInput variant="widget" label={TABS.find((entry) => entry.id === tab)!.amount} token={token} value={text} onChange={setText} max={max} maxLabel={maxLabel} />
      ) : (
        <Notice className="mx-1" icon={<IconAlert size={18} />} title="Nothing to act on">
          {path === "sentinel" ? "You have no Sentinel account for this market yet." : "Position data is unavailable for this wallet."}
        </Notice>
      )}

      {inactiveBlock ? (
        <Notice className="mx-1" tone="warning" icon={<IconAlert size={18} />} title="Market is not active">
          The owner has not activated this market. Borrowing opens after activation; supplying is already possible.
        </Notice>
      ) : null}

      <div className="px-3 pt-1.5">
        <dl className="num text-[0.8125rem]">
          {rate ? <Row label={rate.label}>{rate.value}</Row> : null}
          {position ? (
            <Row label={<>Loan-to-value (estimate)<Help label="Loan-to-value" href="/docs/financial-products#lending">The value of your debt divided by the value of your pledged collateral.</Help></>}>
              {data ? (
                <>
                  {percent(data.ltvBeforeBps, "n/a")} →{" "}
                  <span className="font-semibold" title={data.ltvAfterBps.status === "ok" ? undefined : data.ltvAfterBps.reason}>
                    {percent(data.ltvAfterBps, "n/a")}
                  </span>
                </>
              ) : (
                percent(ltv, "—")
              )}
            </Row>
          ) : null}
        </dl>
        {position ? <LtvMeter compact className="mt-2 mb-1" value={data ? data.ltvBeforeBps : ltv} after={data ? data.ltvAfterBps : undefined} markers={markers} /> : null}
      </div>

      {request ? (
        data ? (
          <div className="space-y-3 px-1 pt-3">
            <div className="px-2">
              <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
                <h3 className="text-sm font-medium">Before you sign</h3>
                {data.source === "fixture" ? <ExampleTag /> : null}
              </div>
              <p className="mt-0.5 text-xs text-faint">{data.method}</p>
              <dl className="num mt-2 text-[0.8125rem]">
                <Row label="Amount"><span className="inline-flex items-center gap-1.5"><TokenGlyph token={token} size={18}/>{formatAmount(data.request.amount, token.decimals)} {token.symbol}</span></Row>
                <Row label="Approval">{needsApproval ? `Exact amount of ${token.symbol}, first` : path === "sentinel" ? "None: uses account funds" : "Not needed"}</Row>
                <Row label="Network fee">
                  <span className="text-faint">{RUNTIME.modes.market.source === "fixture" ? "Unavailable in fixture mode" : "Estimated at signing"}</span>
                </Row>
              </dl>
            </div>
            <CheckList checks={data.checks} />
            {rejection && tx.state.phase === "idle" ? <RejectionCallout error={rejection} marketId={market.id} simulated /> : null}
            {rejection && tx.state.phase === "idle" ? <OtherLayerNote preview={data} /> : null}
            <PreviewEvidence preview={data} />
          </div>
        ) : preview.isError ? (
          <Notice className="mx-1" tone="danger" icon={<IconAlert size={18} />} title="Preview unavailable">
            {preview.error instanceof Error ? preview.error.message : "The preview could not be computed."}
          </Notice>
        ) : (
          <p className="flex items-center gap-2 px-3 py-3 text-[0.8125rem] text-muted">
            <IconSpinner size={15} /> Checking this against the policies…
          </p>
        )
      ) : null}

      <div className="px-1 pt-2 empty:hidden">
        <TxFeedback state={tx.state} chainId={WRITE_CHAIN_ID} marketId={market.id} />
      </div>

      <div className="space-y-2.5 p-1 pt-2">
        <Button className="w-full" size="lg" disabled={!gate.allowed || !data || rejection !== null || inactiveBlock || tx.state.phase === "running"} onClick={execute} data-testid="submit">
          {!gate.allowed ? <IconLock size={17} /> : null}
          {actionLabel}
        </Button>
        {!gate.allowed ? (
          <p className="px-3 text-center text-[0.8125rem] text-muted" data-testid="write-gate-reason">
            {gate.message}
          </p>
        ) : null}
        {gate.allowed === false && gate.reason === "fixture" ? (
          <Button variant="secondary" className="w-full" disabled={!data || tx.state.phase === "running"} onClick={simulate} data-testid="simulate">
            {tx.state.phase === "done" ? "Run simulation again" : "Walk through as a simulation"}
          </Button>
        ) : null}
        {gate.allowed && market.collateral.token.mock ? (
          <p className="pt-0.5 pb-1.5 text-center text-[0.8125rem]">
            <button type="button" className="font-medium text-muted underline underline-offset-4 hover:text-fg disabled:pointer-events-none disabled:opacity-45" disabled={tx.state.phase === "running"} onClick={() => chainTx.run(mintTestTokensPlan(market), "Test tokens minted to your wallet. They have no value.")} data-testid="mint-test-tokens">
              Mint test tokens to my wallet
            </button>
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** A two-option choice inside the widget: a small pill track, the chosen option raised. */
function Segments({ children, stretch = false }: { children: React.ReactNode; stretch?: boolean }) {
  return <div className={cx("flex shrink-0 rounded-full bg-subtle p-0.5 font-medium", stretch && "*:flex-1 xs:*:flex-none")}>{children}</div>;
}

function Segment({ active, disabled, onClick, children }: { active: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={active} disabled={disabled} onClick={onClick} className={cx("h-8 rounded-full px-3 whitespace-nowrap disabled:opacity-45", active ? "bg-bg text-fg ring-1 ring-line" : "text-muted hover:text-fg")}>
      {children}
    </button>
  );
}

function Row({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-right break-words">{children}</dd>
    </div>
  );
}
