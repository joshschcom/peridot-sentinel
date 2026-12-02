"use client";
import { NetworkIcon } from "@/components/marks";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { withReviewedOwnerChallenge } from "@/lib/reviewed-owner-challenge";
import { signMessage, getAccount } from "wagmi/actions";
import { Button } from "@/components/ui/core";
import { Help } from "@/components/ui/tooltip";
import { useWallet, useWriteGate } from "@/hooks/use-wallet";
import { useAccounts } from "@/hooks/use-data";
import { services } from "@/services";
import { wagmiConfig } from "@/services/chain/wagmi";
import type { Address, SentinelAccount } from "@/services/types";
import { AssistantDecisionExplanation } from "@/components/intelligence/assistant-decision-explanation";
import { explorerTxUrl } from "@/lib/chains";
import { accountJobStatus } from "@/lib/intelligence/account-job-status";
import { readJobHistory, outcomeLabel, type JobHistory } from "@/lib/intelligence/job-history";
import { useNow } from "./other-networks";
import { automationHealth, publicHealth, recentHeartbeat, readSnapshot, validControlChallenge, type MonitorSnapshot } from "@/lib/runner-status";
import { readDeviceDraft } from "@/lib/portfolio/device-draft";
import { toPortfolioConfig } from "@/lib/portfolio/plan";
import { INPUT } from "@/components/portfolio/bits";
import { modeLabels, runtimeLabels } from "@/lib/portfolio/alpha";

type Operation = "status" | "enroll" | "pause" | "resume";
const labels: Record<Operation,string> = { status: "Read account status", enroll: "Enroll this plan", pause: "Pause monitoring", resume: "Resume monitoring" };

export function RuntimeSettings({ mainnet }: { mainnet: boolean }) {
  const wallet = useWallet();
  const health = useQuery({ queryKey: ["runner","aggregate"], enabled: !mainnet, refetchInterval: 30000, retry: false, queryFn: async ({signal}) => {
    const response = await fetch("/api/runner/status", { cache: "no-store", signal });
    const payload = await response.json();
    const controls = payload.ownerControls === true;
    if (payload.state === "disabled" || payload.state === "unavailable") return { state: String(payload.state), controls, health: null };
    const value = publicHealth(payload.health);
    if (!response.ok || !value) throw new Error("Status unavailable");
    return { state: "reported", controls, health: value };
  }});
  const execution = useQuery({ queryKey:["runner","execution-health"], enabled:!mainnet, refetchInterval:30000, retry:false, queryFn:async ({signal})=>{
    const response=await fetch("/api/runner/health",{cache:"no-store",signal});
    const result=await response.json();
    if(result.state==="disabled") return null;
    const value=automationHealth(result.health);
    if(!response.ok || !value) throw new Error("Status unavailable");
    return value;
  }});
  const data = health.isError ? null : health.data?.health;
  const reported = execution.isError ? null : execution.data;
  const now=useNow(Boolean(reported || data));
  return <section id="runtime" className="space-y-5 border-t border-line pt-6" data-testid="agent-runtime">
    <h2 className="section-title">Monitoring runtime<Help label="Runtime status" href="/docs/continuous-automation">A heartbeat reports the scheduler’s health. Your account also needs its own enrollment.</Help></h2>
    <p className="text-sm text-muted">The proposal monitor checks debt protection. The automation runner separately evaluates enrolled jobs under their onchain permissions.</p>
    {mainnet ? <p className="text-sm">Public mainnet monitoring is unavailable.</p> : <>
      <div className="rounded-control bg-subtle p-4" role="status">
        <h3 className="font-medium">Proposal monitor</h3>
        <p className="mt-1 text-sm">{data ? (recentHeartbeat(data, now) ? "Runner heartbeat received" : "No fresh runner heartbeat") : health.isPaused ? "Offline · status unavailable" : health.isPending ? "Checking runner availability…" : health.isError || health.data?.state === "unavailable" ? "Runner status unavailable" : "Runtime connection disabled"}</p>
        {data && <p className="mt-1 text-sm text-muted">Last heartbeat {data.heartbeatAt ?? "unavailable"} · {data.enrolled} enrollments · {data.paused} paused · {data.pendingProposals} proposals awaiting review</p>}
      </div>
      <div className="rounded-control bg-subtle p-4 text-sm" role="status" data-testid="automation-runner-health">
        <h3 className="font-medium">Automation runner</h3>
        {reported ? <div className="mt-1 space-y-1">
          <p>Last reported heartbeat · {new Date(reported.heartbeatAt).toLocaleString()}
            {now-Date.parse(reported.heartbeatAt)>300_000 && " · over five minutes old"}</p>
          <p>{reported.execute ? "Bounded execution mode" : "Observation mode"} · {reported.activeJobs} jobs reported active</p>
          <p className="text-muted">Last evaluation attempt · {reported.lastEvaluatedAt ? new Date(reported.lastEvaluatedAt).toLocaleString() : "None reported"}</p>
          <p className="text-muted">Last successful evaluation · Unavailable from the runner</p>
          <p className="text-muted">Next scheduled evaluation · {reported.nextRunAt ? new Date(reported.nextRunAt).toLocaleString() : "None reported"}</p>
        </div> : <p className="mt-1 text-muted">{execution.isPaused ? "Offline · status unavailable" : execution.isPending ? "Checking runner availability…" : execution.isError ? "Runner status unavailable" : "No automation runner connected to this deployment."}</p>}
      </div>
      {health.isError || health.data?.controls !== true ? <div className="space-y-1 text-sm">
        <h3 className="font-semibold">Your account activity</h3>
        <p className="text-muted">Account enrollment, last and next evaluations, and decision history are unavailable until an owner-verified status is returned.</p>
        <p className="text-muted">{health.isPaused ? "Reconnect to check owner controls." : health.isPending ? "Checking owner controls…" : "Browser enrollment is unavailable. An operator can enroll, inspect and pause monitoring with the local runner CLI."}</p></div> : wallet.status === "connected" && wallet.chainId === 1952 && services.account.source === "chain" ?
        <OwnerMonitoring key={wallet.address} owner={wallet.address} /> :
        <p className="text-sm text-muted">Connect the account owner’s wallet on X Layer testnet to manage enrollment.</p>}
    </>}
    {!mainnet && <LocalSnapshot />}
    <Link className="text-sm font-medium underline underline-offset-4" href="/docs/continuous-automation">Runner setup and operator commands</Link>
  </section>;
}

function OwnerMonitoring({owner}:{owner:Address}) {
  const accounts = useAccounts();
  const [picked,setPicked] = useState("");
  const owned = accounts.data?.status === "ok" ? accounts.data.value.filter((a) => a.owner.status === "ok" && a.owner.value.toLowerCase() === owner.toLowerCase() && a.address.status === "ok") : [];
  const selected = owned.find((a) => a.address.status === "ok" && a.address.value === picked) ?? owned[0];
  if (!selected || selected.address.status !== "ok") return <p className="text-sm text-muted">{accounts.isPending ? "Reading your Sentinel accounts…" : accounts.data?.status === "ok" ? "No verified Sentinel lending account was found for this wallet." : "Your accounts could not be verified."}</p>;
  return <div className="space-y-4">
    <label className="block text-sm">Lending account<select className={INPUT + " mt-1"} value={selected.address.value} onChange={(e) => setPicked(e.target.value)}>{owned.map((a) => a.address.status === "ok" && <option key={a.address.value} value={a.address.value}>{a.address.value}</option>)}</select></label>
    <AccountMonitor key={selected.address.value} owner={owner} account={selected.address.value} info={selected} />
  </div>;
}

function savedPlan() {
  try {
    const draft = readDeviceDraft(localStorage, "testnet");
    if (!draft || draft.environment !== "testnet" || !draft.monitoring) return null;
    const plan = toPortfolioConfig(draft);
    return plan.ok ? { hash: plan.hash, name: draft.name, monitoring: draft.monitoring } : null;
  } catch { return null; }
}

async function control(body: Record<string,unknown>) {
  const response = await fetch("/api/runner/control", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(body), cache: "no-store" });
  const result = await response.json();
  if (!response.ok || result.error) throw new Error(typeof result.error === "string" ? result.error : "Runner controls are unavailable.");
  return result;
}

function AccountMonitor({ owner, account, info }: { owner: Address; account: Address; info: SentinelAccount }) {
  const gate = useWriteGate("account");
  const [plan,setPlan] = useState<ReturnType<typeof savedPlan>>(null);
  const [selectedOperator,setOperator] = useState("");
  const [snapshot,setSnapshot] = useState<MonitorSnapshot | null>(null);
  const [history,setHistory] = useState<JobHistory | null>(null);
  const [feedback,setFeedback] = useState("");
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { setPlan(savedPlan()); }, []);
  const operators = info.operators.flatMap((grant) => grant.operator.status === "ok" && grant.operator.value.toLowerCase() !== owner.toLowerCase() && !grant.revoked && !grant.expired && grant.remaining > 0n && grant.opsMask === 8 ? [grant.operator.value] : []);
  const operator = operators.find((address) => address === selectedOperator) ?? operators[0];
  const enrollable = plan?.monitoring.runtime === "deterministic" && plan.monitoring.mode !== "bounded-independent" && Boolean(operator);
  const verifyWallet = () => {
    const current = getAccount(wagmiConfig);
    if (!mounted.current || current.chainId !== 1952 || current.address?.toLowerCase() !== owner.toLowerCase()) throw new Error("Wallet or network changed. Request a new challenge.");
  };
  const run = async (operation: Operation) => {
    if (lock.current || !gate.allowed || (operation === "enroll" && !enrollable)) return;
    lock.current = true;
    setBusy(true);
    setSnapshot(null);
    setHistory(null);
    setFeedback("Preparing owner verification…");
    try {
      const scope = { operation, owner, account, ...(operation === "enroll" && plan ? {
        operator, mode: plan.monitoring.mode, intervalMinutes: plan.monitoring.intervalMinutes, portfolioHash: plan.hash,
      } : {}) };
      const challenge = await control({action:"challenge", ...scope});
      verifyWallet();
      if (!validControlChallenge(challenge, scope, window.location.origin, Date.now())) {
        throw new Error("The control challenge does not match the requested scope.");
      }
      setFeedback("Review the monitoring request in your wallet.");
      const signature = await withReviewedOwnerChallenge(challenge,scope,window.location.origin,() => signMessage(wagmiConfig, {account:owner,message:challenge.message}));
      verifyWallet();
      const answer = await control({action:"confirm",challengeId:challenge.challengeId,signature});
      verifyWallet();
      const next = readSnapshot(answer.snapshot);
      if (!next || next.account.toLowerCase() !== account.toLowerCase() || next.owner.toLowerCase() !== owner.toLowerCase()) throw new Error("Account status could not be verified. Read its status before retrying.");
      if (operation === "enroll" && next.portfolioHash !== plan?.hash) throw new Error("The runner reported a different portfolio. Read its status before retrying.");
      setSnapshot(next);
      setHistory(readJobHistory(answer.jobHistory,next));
      setFeedback("Runner account status received.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "The request could not be completed.");
    } finally { lock.current = false; setBusy(false); }
  };
  return <div className="space-y-4">
    {plan ? <p className="text-sm">{plan.name} · {runtimeLabels[plan.monitoring.runtime]} · {modeLabels[plan.monitoring.mode]} · every {plan.monitoring.intervalMinutes} minutes</p> :
      <p className="text-sm text-muted">For a new enrollment, <Link className="underline" href="/portfolio/create?step=4">save a testnet plan with monitoring preferences</Link>.</p>}
    {operators.length > 0 ? <label className="block text-sm">Repayment operator<select className={INPUT + " mt-1"} value={operator} onChange={(e) => setOperator(e.target.value)}>{operators.map((id) => <option key={id}>{id}</option>)}</select></label> : <p className="text-sm text-muted">Enrollment requires an eligible repayment operator on this account.</p>}
    <p className="text-sm text-muted">Sign a wallet message to authenticate each request. Pausing stops scheduled checks. Revoke financial access separately using the account’s emergency stop.</p>
    <div className="flex flex-wrap gap-2">{(["status","enroll","pause","resume"] as const).map((op) =>
      <Button key={op} size="sm" variant="secondary" disabled={busy || !gate.allowed || (op === "enroll" && !enrollable) || (op === "pause" && snapshot?.status !== "monitoring") || (op === "resume" && snapshot?.status !== "paused")} onClick={() => void run(op)}>{labels[op]}</Button>)}</div>
    {!gate.allowed && <p className="text-sm text-muted">{gate.message}</p>}
    {feedback && <p role="status" className="break-words text-sm">{feedback}</p>}
    {history ? <JobDecisions history={history} /> : snapshot && <p className="text-sm text-muted">The proposal monitor returned its account snapshot. Executed transactions and bounded job history are unavailable for this account.</p>}
    {snapshot ? <><AssistantDecisionExplanation snapshot={snapshot} history={history}/><SnapshotView snapshot={snapshot} /></> : <p className="text-sm text-muted">Read this account’s status to see its schedule and recent decisions.</p>}
  </div>;
}


function JobDecisions({history}:{history:JobHistory}) {
  const {job,decisions} = history;
  const counts=accountJobStatus(history);
  return <section className="space-y-2 rounded-card border border-line p-4 text-sm">
    <h3 className="flex items-center gap-2 font-semibold"><NetworkIcon chainId={job.chainId} size={18} />Automation job history</h3>
    <p className="break-all text-muted">Account {job.account} · Job {job.jobId}</p>
    <p>Reported job status · {job.state}</p>
    <dl className="grid grid-cols-3 gap-3 border-y border-line py-3">
      {([["Decision records",counts.records],["Skipped",counts.skipped],["Executed",counts.executed]] as const).map(([label,count])=><div key={label}><dt className="text-xs text-muted">{label}</dt><dd className="num text-lg font-semibold">{count}</dd></div>)}
    </dl>
    <p className="text-xs text-muted">Counts cover the returned decisions for this job. Executions require a distinct successful transaction receipt.</p>
    <p>Last evaluation attempt · {job.lastEvaluatedAt ? new Date(job.lastEvaluatedAt).toLocaleString() : "Unavailable"}</p>
    <p className="text-muted">Last successful evaluation · Unavailable from the runner</p>
    <p>Next evaluation · {job.state === "active" && job.nextRunAt ? new Date(job.nextRunAt).toLocaleString() : "None scheduled"}</p>
    {decisions.length ? <ul className="divide-y divide-line">{decisions.map(d => <li key={d.decisionId} className="space-y-1 py-2">
      <strong>{outcomeLabel(d.outcome)}</strong> · {new Date(d.evaluatedAt).toLocaleString()}
      <p className="text-muted">{d.outcome.replaceAll("-"," ")}{d.blockNumber && " · Block " + d.blockNumber}</p>
      {d.txHash && d.receiptStatus && explorerTxUrl(history.job.chainId,d.txHash) && <a className="inline-flex min-h-11 items-center underline underline-offset-4" href={explorerTxUrl(history.job.chainId,d.txHash)!} target="_blank" rel="noreferrer">View {d.receiptStatus === "success" ? "successful" : "reverted"} transaction receipt</a>}
    </li>)}</ul> : <p>No decisions recorded for this job.</p>}
  </section>;
}

function SnapshotView({snapshot}:{snapshot:MonitorSnapshot}) {
  return <div className="space-y-2 border-y border-line py-4 text-sm">
      <p>Enrollment reported as <strong>{snapshot.status}</strong> · {snapshot.managementMode ?? "proposal-only"}</p>
      <p>Last evaluation attempt · {snapshot.observedAt ?? "No evaluation recorded yet"}</p>
      <p className="text-muted">Last successful evaluation · Unavailable from the monitor</p>
      <p>Next scheduled evaluation · {snapshot.nextEvaluationAt ?? "None reported"}</p>
      <p className="flex items-center gap-2 font-medium"><NetworkIcon chainId={snapshot.chainId} size={18} />Recent decisions</p>
      {snapshot.decisions.length > 0 ? <ul className="divide-y divide-line">{snapshot.decisions.map((decision,i) => <li key={i} className="py-2"><strong>{decision.state === "revoked" ? "No active permission" : decision.state === "proposal" ? "Proposed" : decision.state === "no-action" ? "Skipped" : decision.state}</strong> · {decision.observedAt}<p>{decision.state === "revoked" ? `No active repayment permission observed${decision.blockNumber ? " at block " + decision.blockNumber : ""}.` : decision.reason}</p>{decision.proposalId && <p className="break-all text-xs">Proposal {decision.proposalId}</p>}</li>)}</ul> : <p>No decisions recorded.</p>}
    </div>;
}

function LocalSnapshot() {
  const [snapshot,setSnapshot] = useState<MonitorSnapshot | null>(null);
  const [error,setError] = useState("");
  const request = useRef(0);
  const load = async (file?:File) => {
    const current = ++request.current;
    setError("");
    setSnapshot(null);
    if (!file) return;
    if (file.size > 65536) { setError("Choose a runner snapshot smaller than 64 KiB."); return; }
    try {
      const parsed = readSnapshot(JSON.parse(await file.text()));
      if (!parsed) throw new Error();
      if (current === request.current) setSnapshot(parsed);
    } catch { if (current === request.current) setError("This file is not a supported testnet runner snapshot."); }
  };
  return <details className="rounded-control border border-line p-4">
    <summary className="cursor-pointer text-sm font-medium">Inspect a local runner snapshot</summary>
    <p className="my-3 text-sm text-muted">Open a JSON file exported with the runner’s snapshot command. It stays in this browser session and shows the state recorded in the file.</p>
    <input type="file" accept=".json,application/json" aria-label="Local runner snapshot" className="block max-w-full text-sm" onChange={(e) => {
      const file = e.target.files?.[0]; e.target.value = ""; void load(file);
    }} />
    {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    {snapshot && <div className="mt-4"><p className="break-all text-xs text-muted">Local snapshot · X Layer testnet · {snapshot.account}</p><SnapshotView snapshot={snapshot} /></div>}
  </details>;
}
