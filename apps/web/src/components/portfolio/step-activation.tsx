"use client";
import Link from "next/link";
import { WalletButton } from "@/components/shell/wallet-button";
import { IconShield, IconWallet, IconPortfolio } from "@/components/ui/icons";
import { Button } from "@/components/ui/core";
import { useWriteGate } from "@/hooks/use-wallet";
import { handoff, type Handoff } from "@/lib/portfolio/capabilities";
import { HandoffLink, ROWS } from "./bits";
import { allocationStanding, itemOf, type StepProps } from "./model";

export function StepActivation({ draft, plan, view, go, switchToTestnet }: StepProps & { switchToTestnet?: () => void }) {
  const gate = useWriteGate("account");
  if (!plan.ok) {
    return <div className="space-y-4 rounded-card bg-subtle p-5"><p className="font-medium">Finish your plan first</p><p className="text-sm text-muted">{plan.error}</p><Button variant="secondary" onClick={() => go("5")}>Review draft</Button></div>;
  }
  if (view.environment === "mainnet") {
    return <section className="rounded-card border border-line bg-surface p-5" data-testid="builder-mainnet-finish">
      <h2 className="text-lg font-semibold">Mainnet funding is closed</h2>
      <p className="mt-2 text-sm text-muted">Saving records your allocations and preferences. Your funds stay in your wallet and your permissions stay as they are.</p>
      {switchToTestnet && <div className="mt-4 border-t border-line pt-4">
        <p className="mb-3 text-sm text-muted">Review supported actions with test tokens in a separate testnet draft. Your mainnet draft stays on this device.</p>
        <Button variant="secondary" onClick={switchToTestnet} data-testid="builder-try-testnet">Save and try testnet</Button>
      </div>}
      {draft.monitoring && <Link className="mt-4 inline-block text-sm underline underline-offset-4" href="/strategies/agent?builderStep=7#runtime">Review monitoring preferences</Link>}
    </section>;
  }
  const allocations = draft.allocations.map((entry) => allocationStanding(view, entry));
  const fundedByWallet = draft.funding === "wallet" && itemOf(view.funding, "wallet")?.activatable;
  const routes = new Map<string, Handoff>();
  const add = (flow: Handoff | null | undefined) => { if (flow) routes.set(flow.href, flow); };
  if (fundedByWallet && allocations.some(part => part.asset?.activatable)) {
    const lendingAccount = allocations.some(part => part.asset?.activatable && part.asset.underlyingAccount === "SentinelV1Testnet");
    if (lendingAccount) add(handoff("account"));
    for (const part of allocations) {
      add(part.asset?.handoff);
      add(part.strategy);
    }
    if (lendingAccount && draft.automation.debtProtection) add(itemOf(view.automation, "debtProtection")?.handoff);
    if (draft.management.method === "byo-ai") add(itemOf(view.management, "byo-ai")?.handoff);
  }
  return (
    <div className="space-y-7">
      {!fundedByWallet ? <div className="space-y-3"><p className="text-sm text-muted">{draft.funding ? "This funding method is available for planning only." : "Choose wallet funding to review supported testnet actions."}</p><Button variant="secondary" onClick={() => go("6")}>Review funding</Button></div>
        : routes.size === 0 ? <p className="text-sm text-muted">The selected assets and strategies have no public execution route.</p>
        : <section>
          <h3 className="font-semibold">Available testnet actions</h3>
          {!gate.allowed ? <div className="mt-3 space-y-3"><p role="status" className="text-sm text-muted">{gate.message}</p>{(gate.reason === "disconnected" || gate.reason === "wrong-network") && <WalletButton prominent />}</div> :
            <ol className={`mt-3 ${ROWS}`}>{[...routes.values()].map((flow) => <li key={flow.href} className="space-y-3 py-4"><p className="text-sm text-muted">{flow.what}</p><HandoffLink step="7" to={flow} /></li>)}</ol>}
        </section>}
      <section className="rounded-card border border-line bg-surface p-4 sm:p-5">
        <h3 className="text-lg font-semibold">Activation status</h3>
        <dl className="mt-3 divide-y divide-line border-t border-line" data-testid="builder-activation-status">
          {[{label:"Funding confirmation",icon:IconWallet},{label:"Initial allocation",icon:IconPortfolio},{label:"Financial authority",icon:IconShield}].map(({label,icon:Icon}) => <div key={label} className="flex items-center gap-3 py-3.5 text-sm">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-subtle"><Icon size={18}/></span><div><dt className="font-medium">{label}</dt><dd className="mt-0.5 text-muted">{label === "Financial authority" ? <Link className="underline underline-offset-4" href="/strategies/agent?builderStep=7">Review agent permissions</Link> : "Not tracked for this draft"}</dd></div></div>)}
        </dl>
      </section>
      {draft.monitoring && <p className="text-sm text-muted">Monitoring is saved as a preference. <Link className="underline underline-offset-4" href="/strategies/agent?builderStep=7#runtime">Review runtime and enrollment</Link></p>}
    </div>
  );
}
