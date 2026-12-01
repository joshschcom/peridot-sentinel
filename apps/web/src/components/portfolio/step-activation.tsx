"use client";
import Link from "next/link";
import { WalletButton } from "@/components/shell/wallet-button";
import { IconShield, IconWallet, IconPortfolio } from "@/components/ui/icons";
import { Button } from "@/components/ui/core";
import { useWriteGate } from "@/hooks/use-wallet";
import { handoff, type Handoff } from "@/lib/portfolio/capabilities";
import { HandoffLink, ROWS } from "./bits";
import { allocationStanding, itemOf, type StepProps } from "./model";

export function StepActivation({ draft, plan, view, go }: StepProps) {
  const gate = useWriteGate("account");
  if (!plan.ok) {
    return <div className="space-y-4 rounded-card bg-subtle p-5"><p className="font-medium">Finish your plan first</p><p className="text-sm text-muted">{plan.error}</p><Button variant="secondary" onClick={() => go("5")}>Review draft</Button></div>;
  }
  const allocations = draft.allocations.map((entry) => allocationStanding(view, entry));
  const fundedByWallet = draft.funding === "wallet" && itemOf(view.funding, "wallet")?.activatable;
  const routes = new Map<string, Handoff>();
  const add = (flow: Handoff | null | undefined) => { if (flow) routes.set(flow.href, flow); };
  if (fundedByWallet) {
    if (allocations.some((part) => part.asset?.activatable && part.asset.underlyingAccount === "SentinelV1Testnet")) add(handoff("account"));
    for (const part of allocations) {
      add(part.asset?.handoff);
      add(part.strategy);
    }
    if (draft.automation.debtProtection) add(itemOf(view.automation, "debtProtection")?.handoff);
    if (draft.management.method === "byo-ai") add(itemOf(view.management, "byo-ai")?.handoff);
  }
  return (
    <div className="space-y-7">
      <section className="rounded-card border border-line bg-surface p-4 sm:p-5">
        <h3 className="text-lg font-semibold">Activation status</h3>
        <dl className="mt-3 divide-y divide-line border-t border-line" data-testid="builder-activation-status">
          {[{label:"Funding confirmation",icon:IconWallet},{label:"Initial allocation",icon:IconPortfolio},{label:"Financial authority",icon:IconShield}].map(({label,icon:Icon}) => <div key={label} className="flex items-center gap-3 py-3.5 text-sm">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-subtle"><Icon size={18}/></span><div><dt className="font-medium">{label}</dt><dd className="mt-0.5 text-muted">{label === "Financial authority" ? <Link className="underline underline-offset-4" href="/strategies/agent?builderStep=7">Review agent permissions</Link> : "Not tracked for this draft"}</dd></div></div>)}
        </dl>
      </section>
      {draft.monitoring && <p className="text-sm text-muted">Monitoring is saved as a preference. <Link className="underline underline-offset-4" href="/strategies/agent?builderStep=7#runtime">Review runtime and enrollment</Link></p>}
      {view.environment === "mainnet" ? <p className="rounded-card bg-subtle p-5 text-sm">Your plan is available on this device. Public mainnet activation is closed.</p>
        : !fundedByWallet ? <div className="space-y-3"><p className="text-sm text-muted">{draft.funding ? "This funding method is available for planning only." : "Choose a funding method before reviewing actions."}</p><Button variant="secondary" onClick={() => go("6")}>Review funding</Button></div>
        : routes.size === 0 ? <p className="text-sm text-muted">The selected assets and strategies have no public execution route.</p>
        : <section>
          <h3 className="font-semibold">Available testnet actions</h3>
          {!gate.allowed ? <div className="mt-3 space-y-3"><p role="status" className="text-sm text-muted">{gate.message}</p>{gate.reason === "disconnected" && <WalletButton prominent />}</div> :
            <ol className={`mt-3 ${ROWS}`}>{[...routes.values()].map((flow) => <li key={flow.href} className="space-y-3 py-4"><p className="text-sm text-muted">{flow.what}</p><HandoffLink step="7" to={flow} /></li>)}</ol>}
        </section>}
    </div>
  );
}
