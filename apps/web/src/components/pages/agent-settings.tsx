"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Button, ButtonLink, cx } from "@/components/ui/core";
import { Help } from "@/components/ui/tooltip";
import { useEnvironment } from "@/hooks/use-environment";
import { CURATED, type CheckedStrategy } from "@/lib/strategy";
import { parseAmount } from "@/lib/amount";
import { GrantEditor, type StrategyStep } from "./strategy-builder";
import { useWallet } from "@/hooks/use-wallet";
import { useAccounts } from "@/hooks/use-data";
import type { Address } from "@/services/types";
import { services } from "@/services";
import { WalletButton } from "@/components/shell/wallet-button";
import { EmergencyStop } from "./strategies";
import { V2EmergencyStop } from "./v2-stop";
import { RuntimeSettings } from "./runtime-settings";
import { WRITE_CHAIN_ID } from "@/lib/chains";
import { AgentPermissionsStatus } from "./agent-permissions-status";
import { ActiveStrategies } from "./strategy-active";

const MODES = [
  ["read", "Read and recommend", "Your agent can inspect balances and suggest actions."],
  ["approval", "Ask me first", "You review and sign each financial action."],
  ["bounded", "Act within limits", "Choose each operation and set its spending limit and expiry."],
] as const;
const PILOT_OPERATIONS = [
  { title: "Swap WOKB for USDC", venue: "Uniswap V3", token: "WOKB", decimals: 18, account: "Swap account" },
  { title: "Swap USDC for WOKB", venue: "Uniswap V3", token: "USDC", decimals: 6, account: "Swap account" },
  { title: "Deposit USDC", venue: "Spark Savings", token: "USDC", decimals: 6, account: "Vault account" },
  { title: "Redeem spUSDC", venue: "Spark Savings", token: "spUSDC", decimals: 6, account: "Vault account" },
] as const;

export function AgentSettings({ art }: { art: ReactNode }) {
  const { isMainnet } = useEnvironment();
  return <Settings key={String(isMainnet)} mainnet={isMainnet} art={art} />;
}

function Settings({ mainnet, art }: { mainnet: boolean; art: ReactNode }) {
  const [mode, setMode] = useState<(typeof MODES)[number][0]>("read");
  const wallet = useWallet();
  const [pilotSelections, setPilotSelections] = useState<string[]>([]);
  return (
    <div className="space-y-12">
      <header className="flex items-center justify-between gap-6">
        <div>
          <Link className="text-sm text-muted underline-offset-4 hover:underline" href="/strategies">Strategies</Link>
          <h1 className="headline mt-4">Agent permissions</h1>
          <p className="lede mt-3 max-w-xl">Choose what your agent can do across your accounts.</p>
        </div>
        <div className="hidden w-40 shrink-0 sm:block">{art}</div>
      </header>
      <div className="grid items-start gap-12 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-10">
          <fieldset>
            <legend className="section-title mb-3">How may it act?</legend>
            {MODES.map(([id, title, description]) => (
              <label key={id} className="flex cursor-pointer items-start gap-4 border-t border-line py-4">
                <input className="mt-1 size-4 accent-fg" type="radio" name="agent-mode" value={id} checked={mode === id} onChange={() => setMode(id)} />
                <span><span className="block font-medium">{title}</span><span className="mt-1 block text-sm text-muted">{description}</span></span>
              </label>
            ))}
          </fieldset>
          <section hidden={mode !== "bounded"}>
              <h2 className="section-title">Operations<Help label="Operation permissions" href="/docs/sentinel-connect#agent-permissions">Each signed grant applies to one account and a specific operation.</Help></h2>
              <p className="mt-2 mb-4 text-sm text-muted">{mainnet ? "Explore limits for the closed pilot. Public signing is disabled." : "Review each account separately. Editing a limit takes effect only after you sign."}</p>
              {mainnet ? PILOT_OPERATIONS.map(op => <PilotOperation key={op.title} operation={op} enabled={pilotSelections.includes(op.title)}
                onToggle={checked => setPilotSelections(selected => checked ? [...selected, op.title] : selected.filter(title => title !== op.title))} />) : CURATED.map(entry => <TestnetOperation key={entry.hash} entry={entry} />)}
            </section>
          {mode !== "bounded" && (
            <ButtonLink href={mode === "read" ? "/connect" : "/trade"} variant="secondary">{mode === "read" ? "View Connect setup" : "Open Trade"}</ButtonLink>
          )}
        </div>
        <aside id="current-grants" className="scroll-mt-24 min-w-0 space-y-6 border-t border-line pt-5">
          <h2 className="section-title">Current access</h2>
          <p className="text-sm text-muted">Choosing a mode on this page leaves existing grants in force. Each account has its own permissions and revocation.</p>
          {mainnet ? <>
            <p className="text-sm">Public mainnet signing is closed. Only the founder can change the pilot accounts’ grants.</p>
            {mode === "bounded" && pilotSelections.length > 0 && (
              <div>
                <h3 className="font-medium">Accounts in this preview</h3>
                <ol className="mt-2 list-decimal space-y-3 pl-5 text-sm">
                  {["Swap account", "Vault account"].map(account => {
                    const chosen = PILOT_OPERATIONS.filter(op => op.account === account && pilotSelections.includes(op.title));
                    return chosen.length > 0 && <li key={account}>{account}<span className="block text-muted">{chosen.map(op => op.title).join(" · ")}</span></li>;
                  })}
                </ol>
                <p className="mt-3 text-xs text-muted">Each grant needs its own review. Stopping both accounts would require a confirmed revocation on each.</p>
              </div>
            )}
            <ButtonLink href="/evidence#mainnet-pilot" variant="secondary">View pilot evidence</ButtonLink>
          </> : wallet.status === "connected" && wallet.chainId === 1952 ? <AccountPermissions key={wallet.address} owner={wallet.address} /> : <>
            <p className="text-sm text-muted">Connect the owner wallet on X Layer testnet to see its grants, budgets and emergency stops.</p>
            <WalletButton />
          </>}
        </aside>
      </div>
      <RuntimeSettings mainnet={mainnet} />
    </div>
  );
}

function AccountPermissions({owner}:{owner:Address}) {
  const accounts = useAccounts();
  const stoppable = accounts.data?.status === "ok" && services.account.source === "chain"
    ? accounts.data.value.filter(account => account.owner.status === "ok" && account.owner.value.toLowerCase() === owner.toLowerCase() && (account.autoRepayTriggerBps > 0 || account.operators.some(grant => !grant.revoked)))
    : [];
  return <>
    {services.account.source === "chain" && WRITE_CHAIN_ID === 1952 && <AgentPermissionsStatus owner={owner} />}
    <ActiveStrategies compact onAgentPage />
    <section id="account-stops" className="scroll-mt-24">
      <h3 className="font-semibold">Emergency stops</h3>
      <p className="mt-1 text-sm text-muted">Review and sign each account’s stop separately. A stop takes effect when the onchain transaction confirms.</p>
      {accounts.isPaused || accounts.isError || accounts.data?.status==="unavailable" ? <p className="mt-2 text-sm text-muted">Lending account permissions could not be verified.</p> : null}
      <Link href="#runtime" className="inline-flex min-h-11 items-center text-sm underline underline-offset-4">Account monitoring and decisions</Link>
      {stoppable.map(account => <EmergencyStop key={account.marketId} account={account} compact />)}
      <V2EmergencyStop compact />
      <Link href="/strategies#stop" className="mt-3 inline-block text-sm underline underline-offset-4">Full account status</Link>
    </section>
  </>;
}

function TestnetOperation({ entry }: { entry: CheckedStrategy }) {
  const [open, setOpen] = useState(false);
  const [visited, setVisited] = useState(false);
  const [step, setStep] = useState<StrategyStep>("2");
  return (
    <div className="border-t border-line">
      <button type="button" aria-expanded={open} onClick={() => { setVisited(true); setOpen(!open); }} className="flex w-full items-center justify-between gap-4 py-4 text-left font-medium">
        <span>{entry.template.name}<small className="mt-1 block font-normal text-muted">{entry.template.allowedAssets.map(asset => asset.symbol).join(" / ")} · Sentinel {entry.template.deployment.accountVersion}</small></span><span aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
      {visited && <div hidden={!open} className="space-y-4 pb-6">
        <GrantEditor base={entry} untrusted={false} step={step} onStep={setStep} />
        {step === "2" && <Button onClick={() => setStep("4")}>Review this grant</Button>}
      </div>}
    </div>
  );
}

function PilotOperation({ operation, enabled, onToggle }: { operation: (typeof PILOT_OPERATIONS)[number]; enabled: boolean; onToggle: (checked: boolean) => void }) {
  const [perCall, setPerCall] = useState("");
  const [total, setTotal] = useState("");
  const each = parseAmount(perCall, operation.decimals);
  const cap = parseAmount(total, operation.decimals);
  const invalid = (perCall !== "" && (!each.ok || each.value <= 0n)) || (total !== "" && (!cap.ok || cap.value <= 0n)) || (each.ok && cap.ok && each.value > cap.value);
  const field = "mt-1 block h-11 w-full rounded-control border border-line bg-bg px-3 text-fg";
  return (
    <div className="border-t border-line">
      <label className="flex cursor-pointer items-center justify-between gap-3 py-4">
        <span><span className="block font-medium">{operation.title}</span><small className="text-muted">{operation.venue} · {operation.account} · Preview only</small></span>
        <input type="checkbox" className="size-4 accent-fg" checked={enabled} onChange={event => onToggle(event.target.checked)} />
      </label>
      <div hidden={!enabled} className="pb-5">
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <label>Per call ({operation.token})<input className={field} inputMode="decimal" value={perCall} onChange={event => setPerCall(event.target.value)} /></label>
          <label>Total ({operation.token})<input className={field} inputMode="decimal" value={total} onChange={event => setTotal(event.target.value)} /></label>
          <label>Valid for<select className={field} defaultValue="24h"><option>1h</option><option>24h</option><option>7d</option></select></label>
        </div>
        <p aria-live="polite" className={cx("mt-3 text-xs", invalid ? "text-danger" : "text-muted")}>{invalid ? "Enter positive token amounts with a per-call limit within the total budget." : "This preview grants no authority."}</p>
      </div>
    </div>
  );
}
