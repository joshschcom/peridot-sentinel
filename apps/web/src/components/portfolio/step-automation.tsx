"use client";
/**
 * Step 3, Automation: what should happen without the person, kept apart from what is enforced today.
 *
 * Enforced today means: a contract checks it once the person has signed a grant in the strategy wizard. Everything
 * else on this page is a setting of the plan: it is saved, and nothing checks, rebalances or compounds on a
 * schedule. Lending loops and leverage are two separate opt-ins, each with its own risk text and its own
 * acknowledgement, and both remain planned.
 */
import { useSearchParams } from "next/navigation";
import { DraftPriceRules } from "./price-rule-editor";
import { AlphaPreferences } from "./research-preferences";
import type { ReactNode } from "react";
import { Help } from "@/components/ui/tooltip";
import { cx } from "@/components/ui/core";
import { IconAlert, IconChevronDown } from "@/components/ui/icons";
import { type ItemView } from "@/lib/portfolio/capabilities";
import { type DraftAutomation, optInProblem } from "@/lib/portfolio/plan";
import { HandoffLink, ROWS, Segments, StatusMark, Switch } from "./bits";
import { type StepProps, docsHref, itemOf } from "./model";

const PROTOCOLS: Array<{ id: DraftAutomation["approvedProtocols"][number]; label: string; note: string }> = [
  { id: "peridot-v1-testnet", label: "Peridot lending market", note: "X Layer testnet" },
  { id: "uniswap-v3-xlayer", label: "Uniswap v3 pool", note: "X Layer mainnet · closed pilot" },
  { id: "spark-spusdc-xlayer", label: "Spark savings vault", note: "X Layer mainnet · closed founder pilot" },
];

export function StepAutomation(props: StepProps) {
  const { draft, update, view, art } = props;
  const ruleAsset = useSearchParams().get("ruleAsset");
  const source = draft.allocations.find(row=>row.assetId===ruleAsset)?.assetId;
  const a = draft.automation;
  const set = (change: Partial<DraftAutomation>) => update((now) => ({ ...now, automation: { ...now.automation, ...change } }));
  const control = (id: string) => itemOf(view.automation, id);
  const debt = control("debtProtection");
  const rebalancing = control("rebalancing");
  const compounding = control("rewardCompounding");
  const leverage = control("leveragePermissions");
  const loops = itemOf(view.strategyCategories, "lending-loops");
  const problem = optInProblem(a);
  const mark = (item: ItemView | null) => (item ? <StatusMark item={item} /> : null);

  return (
    <div className="space-y-3">
      <AutomationPanel title="Automate" line="Rebalancing, drift and reward preferences" image={art?.["product-automation"]}>
      <section aria-labelledby="builder-planned-automation" data-testid="builder-planned-automation">
        <h3 id="builder-planned-automation" className="text-[0.9375rem] font-semibold">
          Allocation rules
        </h3>
        <p className="mt-1 text-sm text-muted">Saved in your plan. A scheduled allocation rebalancer is unavailable. The testnet monitoring service checks debt protection separately.</p>
        <div className={cx("mt-2", ROWS)}>
          <Switch
            disabled={!rebalancing?.activatable && !a.rebalancingEnabled}
            checked={a.rebalancingEnabled}
            onChange={(rebalancingEnabled) => set({ rebalancingEnabled })}
            label="Rebalance back to my targets"
            aside={mark(rebalancing)}
            sub={rebalancing?.reason}
            testid="builder-rebalancing"
            help={
              <Help label="Rebalancing" topic="rebalancing" href={docsHref("automation")}>
                Bringing the portfolio back to its target shares after prices move. Planned: it will look at real drift, cost and liquidity, never trade on a timer.
              </Help>
            }
          />
          <Setting label="Check" sub="How often the plan asks for a look. Manual means only when you do it.">
            <Segments label="Check cadence" value={a.checkCadence} onChange={(checkCadence) => set({ checkCadence })} options={[{ value: "manual", label: "Manual" }, { value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }]} testid="builder-cadence" />
          </Setting>
          <Setting
            label="Maximum drift"
            sub="How far a share may move from its target before a rebalance is considered."
            help={
              <Help label="Drift" topic="drift" href={docsHref("automation")}>
                The gap between an asset&apos;s share today and its target share. A 5% limit means: consider acting once a share is 5 points off.
              </Help>
            }
          >
            <Segments label="Maximum drift" value={a.maxDriftBps} onChange={(maxDriftBps) => set({ maxDriftBps })} options={[{ value: 100, label: "1%" }, { value: 250, label: "2.5%" }, { value: 500, label: "5%" }, { value: 1000, label: "10%" }]} testid="builder-drift" />
          </Setting>
          <Switch checked={a.rewardCompounding} onChange={(rewardCompounding) => set({ rewardCompounding })} label="Reinvest rewards" aside={mark(compounding)} sub={compounding?.reason} testid="builder-compounding" />
        </div>
      </section>

      </AutomationPanel>
      <AutomationPanel title="Asset price rules" line={draft.priceRules?.length ? `${draft.priceRules.length} planned · review triggers and reservations` : "Plan a take-profit, stop-loss or linked pair"} initial={Boolean(source || draft.priceRules?.length)}>
        <DraftPriceRules draft={draft} initialAssetId={source} onChange={(priceRules) => update(now => ({ ...now, priceRules }))}/>
      </AutomationPanel>
      <AutomationPanel title="Sentinel Signals" line={draft.alpha ? "Research allocation enabled" : "Optional market research allocation"} image={art?.["product-alpha"]} initial={Boolean(draft.alpha)}>
        <AlphaPreferences {...props}/>
      </AutomationPanel>
      <AutomationPanel title="Protect" line="Debt protection, spending limits and reserve" image={art?.["product-protection"]} initial={a.leverageOptIn || a.loopsOptIn}>
      <section aria-labelledby="builder-enforced" data-testid="builder-enforced">
        <h3 id="builder-enforced" className="text-[0.9375rem] font-semibold">
          Debt and operator limits
          <Help label="Enforced" topic="enforced-today" href={docsHref("automation")}>
            Checked by a contract on every action, once you have signed a grant. It does not depend on anyone being online or honest.
          </Help>
        </h3>
        <div className={cx("mt-2", ROWS)}>
          <Switch
            checked={a.debtProtection}
            onChange={(debtProtection) => set({ debtProtection })}
            label="Debt protection"
            aside={mark(debt)}
            sub={debt?.reason}
            testid="builder-debt-protection"
            help={
              <Help label="Debt protection" topic="debt-protection" href={docsHref("automation")}>
                If a loan gets close to liquidation, an operator may repay part of it from the account&apos;s own idle funds. It cannot withdraw.
              </Help>
            }
          />
          {a.debtProtection && debt?.handoff ? (
            <div className="flex flex-wrap items-center justify-between gap-3 py-3.5 text-sm text-muted">
              <span className="min-w-0">Saved in the plan. It starts only when you sign it in the strategy wizard.</span>
              <HandoffLink step="3" to={debt.handoff} label="Review it there" />
            </div>
          ) : null}
          <Fact title="Operation, budget and expiry" body="Fixed in the grant you sign. An operator cannot do another operation, spend more or act after the expiry." />
          <Fact title="Emergency stop" body="You can revoke every operator at any time from Portfolio or Strategies." />
        </div>
      </section>

      <details className="group border-y border-line" data-testid="builder-advanced-panel" open={a.leverageOptIn || a.loopsOptIn || undefined}>
        <summary className="flex min-h-14 items-center justify-between gap-3 text-[0.9375rem] font-semibold" data-testid="builder-advanced">
          <span>
            Advanced
            <span className="ml-2 text-sm font-normal text-muted">Costs, protocols, reserve, leverage</span>
          </span>
          <IconChevronDown size={18} className="shrink-0 text-muted transition-transform group-open:rotate-180" />
        </summary>
        <div className="divide-y divide-line border-t border-line">
          <Setting label="Maximum transaction cost" sub="The most a single action may cost, as a share of its size. Saved in the plan.">
            <Segments label="Maximum transaction cost" value={a.maxTransactionCostBps} onChange={(maxTransactionCostBps) => set({ maxTransactionCostBps })} options={[{ value: 25, label: "0.25%" }, { value: 50, label: "0.5%" }, { value: 100, label: "1%" }, { value: 200, label: "2%" }]} testid="builder-max-cost" />
          </Setting>
          <Setting label="Minimum liquid reserve" sub="The share that should always stay free to withdraw. Saved in the plan; nothing enforces it yet.">
            <ReservePercent bps={a.minLiquidReserveBps} onChange={(minLiquidReserveBps) => set({ minLiquidReserveBps })} />
          </Setting>
          <div className="py-3.5">
            <p className="text-[0.9375rem] font-medium">
              Approved protocols
              <Help label="Approved protocols" topic="approved-protocols" href={docsHref("security-and-risks")}>
                The only places the plan may use. Today a strategy template already fixes the one contract it may call; this list is your own preference.
              </Help>
            </p>
            <p className="mt-0.5 text-sm text-muted">None ticked means no preference is recorded.</p>
            <ul className="mt-2.5 space-y-1">
              {PROTOCOLS.map((protocol) => {
                const checked = a.approvedProtocols.includes(protocol.id);
                return (
                  <li key={protocol.id}>
                    <label className="flex min-h-10 items-center gap-3 text-sm">
                      <input type="checkbox" className="size-4 shrink-0" checked={checked} onChange={() => set({ approvedProtocols: checked ? a.approvedProtocols.filter((id) => id !== protocol.id) : [...a.approvedProtocols, protocol.id] })} data-testid={`builder-protocol-${protocol.id}`} />
                      <span className="min-w-0">
                        <span className="font-medium">{protocol.label}</span> <span className="text-muted">· {protocol.note}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>

          <OptIn
            title="Leverage"
            status={mark(leverage)}
            risk="Leverage means acting with borrowed funds. It multiplies losses as well as gains: a small move against you can wipe out what you put in, and a position can be liquidated before you can react."
            on={a.leverageOptIn}
            ack={a.leverageAck}
            onToggle={(leverageOptIn) => set({ leverageOptIn, leverageAck: false })}
            onAck={(leverageAck) => set({ leverageAck })}
            ackText="I have read this. I want leverage in my plan. It stays planned and permits nothing."
            testid="builder-leverage"
            topic="leverage"
          />
          <OptIn
            title="Lending loops"
            status={mark(loops)}
            risk="A lending loop borrows against a deposit and deposits what it borrowed, again and again. Each round raises both the yield and the debt: a price drop or a rate rise can liquidate the whole position, and unwinding it takes several transactions."
            on={a.loopsOptIn}
            ack={a.loopsAck}
            onToggle={(loopsOptIn) => set({ loopsOptIn, loopsAck: false })}
            onAck={(loopsAck) => set({ loopsAck })}
            ackText="I have read this. I want lending loops in my plan. They stay planned and permit nothing."
            testid="builder-loops"
            topic="lending-loops"
          />
        </div>
      </details>
      </AutomationPanel>
      {problem ? (
        <p className="text-sm text-muted" role="status" data-testid="builder-optin-problem">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

function AutomationPanel({title,line,image,initial,children}:{title:string;line:string;image?:ReactNode;initial?:boolean;children:ReactNode}) {
  return <details className="group/panel overflow-hidden rounded-card border border-line bg-surface" open={initial || undefined}>
    <summary className="flex min-h-20 cursor-pointer items-center gap-3 p-3 sm:gap-4 sm:p-4">
      {image && <span className="flex h-14 w-[4.5rem] shrink-0 items-center justify-center overflow-hidden rounded-control bg-subtle sm:h-16 sm:w-20 [&>*]:w-full">{image}</span>}
      <span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span><span className="mt-1 block text-sm text-muted">{line}</span></span><IconChevronDown size={18} className="shrink-0 text-muted transition-transform group-open/panel:rotate-180"/>
    </summary>
    <div className="border-t border-line px-4 pb-4 pt-3 sm:px-5">{children}</div>
  </details>;
}

function Fact({ title, body }: { title: string; body: string }) {
  return (
    <div className="py-3.5">
      <p className="text-[0.9375rem] font-medium">{title}</p>
      <p className="mt-0.5 text-sm text-muted">{body}</p>
    </div>
  );
}

function Setting({ label, sub, help, children }: { label: string; sub: string; help?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-[0.9375rem] font-medium">
          {label}
          {help}
        </p>
        <p className="mt-0.5 text-sm text-muted">{sub}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function ReservePercent({ bps, onChange }: { bps: number; onChange: (bps: number) => void }) {
  return (
    <Segments label="Minimum liquid reserve" value={bps} onChange={onChange} options={[{ value: 0, label: "None" }, { value: 500, label: "5%" }, { value: 1000, label: "10%" }, { value: 2000, label: "20%" }]} testid="builder-min-reserve" />
  );
}

/** One risky feature: its own switch, its own risk text, its own acknowledgement. Switching it on ticks nothing. */
function OptIn({ title, status, risk, on, ack, onToggle, onAck, ackText, testid, topic }: { title: string; status: ReactNode; risk: string; on: boolean; ack: boolean; onToggle: (next: boolean) => void; onAck: (next: boolean) => void; ackText: string; testid: string; topic: string }) {
  return (
    <div data-testid={`${testid}-block`} data-on={String(on)} data-ack={String(ack)}>
      <Switch
        checked={on}
        onChange={onToggle}
        label={title}
        aside={status}
        sub="Off unless you switch it on here. A separate opt-in."
        testid={`${testid}-optin`}
        help={
          <Help label={title} topic={topic} href={docsHref("security-and-risks")}>
            {risk}
          </Help>
        }
      />
      {on ? (
        <div className="mb-4 rounded-control border border-warning bg-warning-soft p-3.5 text-sm" data-testid={`${testid}-risk`}>
          <p className="flex gap-2.5">
            <IconAlert size={18} className="mt-0.5 shrink-0 text-warning" />
            <span className="min-w-0">{risk}</span>
          </p>
          <label className="mt-3 flex items-start gap-3 font-medium">
            <input type="checkbox" className="mt-1 size-4 shrink-0" checked={ack} onChange={(event) => onAck(event.target.checked)} data-testid={`${testid}-ack`} />
            <span className="min-w-0">{ackText}</span>
          </label>
        </div>
      ) : null}
    </div>
  );
}
