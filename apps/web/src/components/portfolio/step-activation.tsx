"use client";
import Link from "next/link";
import { WalletButton } from "@/components/shell/wallet-button";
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
      <section>
        <h3 className="font-semibold">Activation status</h3>
        <dl className={`mt-3 ${ROWS}`} data-testid="builder-activation-status">
          {["Funding confirmation", "Initial allocation"].map((label) => (
            <div key={label} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><dt>{label}</dt><dd className="text-muted">Not tracked for this draft</dd></div>
          ))}
          <div className="flex flex-wrap justify-between gap-2 py-3 text-sm"><dt>Financial authority</dt><dd><Link className="underline underline-offset-4" href="/strategies/agent">Review agent permissions</Link></dd></div>
        </dl>
      </section>
      {view.environment === "mainnet" ? <p className="rounded-card bg-subtle p-5 text-sm">Your plan is available on this device. Public mainnet activation is closed.</p>
        : !fundedByWallet ? <div className="space-y-3"><p className="text-sm text-muted">{draft.funding ? "This funding method is available for planning only." : "Choose a funding method before reviewing actions."}</p><Button variant="secondary" onClick={() => go("6")}>Review funding</Button></div>
        : routes.size === 0 ? <p className="text-sm text-muted">The selected assets and strategies have no public execution route.</p>
        : <section>
          <h3 className="font-semibold">Available testnet actions</h3>
          {!gate.allowed ? <div className="mt-3 space-y-3"><p role="status" className="text-sm text-muted">{gate.message}</p>{gate.reason === "disconnected" && <WalletButton prominent />}</div> :
            <ol className={`mt-3 ${ROWS}`}>{[...routes.values()].map((flow) => <li key={flow.href} className="space-y-3 py-4"><p className="text-sm text-muted">{flow.what}</p><HandoffLink to={flow} /></li>)}</ol>}
        </section>}
    </div>
  );
}
