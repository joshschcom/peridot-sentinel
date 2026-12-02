"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AssetNetworkBadge } from "@/components/marks";
import { Help } from "@/components/ui/tooltip";
import { useEnvironment } from "@/hooks/use-environment";
import { CAPABILITIES } from "@/lib/portfolio/capabilities";
import { readDeviceDraft } from "@/lib/portfolio/device-draft";
import type { EnvironmentKey, PortfolioDraft } from "@/lib/portfolio/plan";
import { assetOf, docsHref, strategyLabel } from "./model";

const link = "inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4";

function Guide({ env }: { env: EnvironmentKey }) {
  const view = CAPABILITIES[env];
  const preference = "sentinel:portfolio-intro:" + env;
  const [open, setOpen] = useState(true);
  const [draft, setDraft] = useState<PortfolioDraft | null>(null);
  useEffect(() => {
    function restore() {
      try {
        setOpen(localStorage.getItem(preference) !== "dismissed");
        setDraft(readDeviceDraft(localStorage, env));
      } catch { /* The guide also works without device storage. */ }
    }
    restore();
    window.addEventListener("pageshow", restore);
    window.addEventListener("storage", restore);
    return () => {
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("storage", restore);
    };
  }, [env, preference]);
  const test = env === "testnet";
  const steps = [
    { title: "Choose your investments", body: "Pick assets, set their target shares and add a strategy. You can edit the plan before connecting a wallet.", href: "/discover", action: "Explore strategies" },
    test
      ? { title: "Fund your test account", body: "Connect your wallet on X Layer Testnet. Get test OKB for network fees, then choose the practice tokens for your strategy. Review the destination before signing.", href: "/portfolio/create?step=6", action: "See funding options" }
      : { title: "Review mainnet availability", body: "Save a plan and explore the financial products. Public account funding is closed. The published transactions show what the founder pilot demonstrated.", href: "/evidence", action: "View pilot transactions" },
    test
      ? { title: "Manage your agent", body: "Review the spending limit and expiry before signing a grant. Monitoring requires separate enrollment. Check its status, revoke permission or review owner recovery from your strategy.", href: "/strategies", action: "Open my strategies" }
      : { title: "Choose who can act", body: "You can plan spending limits and decide which actions need your approval. Saving these preferences grants no financial permission.", href: "/strategies/agent", action: "Review agent settings" },
  ];
  return <section className="scroll-mt-24 space-y-4" aria-label="Portfolio guide and saved plan" data-testid="portfolio-guide">
    {draft && draft.allocations.length > 0 && <div className="rounded-card border border-line p-4 sm:p-5" data-testid="portfolio-device-plan">
      <p className="text-xs text-muted">Saved on this device · {test ? "Testnet" : "Mainnet"}</p>
      <h2 className="mt-1 text-lg font-semibold">{draft.name || "Your portfolio plan"}</h2>
      <ul className="mt-3 flex flex-wrap gap-2" aria-label="Assets and selected strategies">{draft.allocations.map(row => <li key={row.assetId} className="inline-flex items-center gap-2 rounded-full bg-subtle px-3 py-1.5 text-sm">
        <AssetNetworkBadge assetId={row.assetId} size={20} />{assetOf(view, row.assetId)?.symbol ?? row.assetId} · {strategyLabel(view, row.strategy)}
      </li>)}</ul>
      <p className="mt-3 text-sm text-muted">These are your selections. Funding, signed permissions and agent activity are confirmed separately.</p>
      <Link href="/portfolio/create?step=5" className={link}>Review saved plan</Link>
    </div>}
    <div className="border-y border-line py-2">
      <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">Getting started</h2>
        <button type="button" className={link} aria-expanded={open} aria-controls="portfolio-guide-steps" onClick={() => {
          setOpen(!open);
          try { localStorage.setItem(preference, open ? "dismissed" : "open"); } catch { /* Session-only choice. */ }
        }}>{open ? "Hide guide" : "Show guide"}</button></div>
      {open && <div id="portfolio-guide-steps">
        <p className="text-sm text-muted">{test ? "Practice with test assets on X Layer Testnet." : "Plan your investments on X Layer Mainnet."}
          <Help label="Portfolio permissions" href={docsHref("continuous-automation")}>Saving a plan, funding it and giving an agent permission are separate decisions.</Help></p>
        <ol className="grid gap-x-6 sm:grid-cols-3">{steps.map(step => <li key={step.title} className="mt-4"><h3 className="text-sm font-semibold">{step.title}</h3>
          <p className="mt-1 text-sm leading-5 text-muted">{step.body}</p><Link className={link} href={step.href}>{step.action}</Link></li>)}</ol>
      </div>}
    </div>
  </section>;
}

export function PortfolioGettingStarted() {
  const { env } = useEnvironment();
  return <Guide key={env} env={env} />;
}
