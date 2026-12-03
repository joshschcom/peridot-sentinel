"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { TemplateFacts } from "@/components/domain/strategy-bits";
import { Button, ButtonLink } from "@/components/ui/core";
import { useEnvironment } from "@/hooks/use-environment";
import { toDecimalString } from "@/lib/amount";
import { shortHash } from "@/lib/format";
import { CURATED, type CheckedStrategy, budgetAsset, editStrategy, parseStrategy, rawFromText } from "@/lib/strategy";
import { REGISTRY_PIN, REGISTRY_PUBLISH_ON } from "@/lib/strategy-context";
import { parsePublicationKey } from "@/lib/strategy-registry";
import { listRevisions, saveRevision, type StrategyRevision } from "@/lib/strategy-revisions";
import { readPublication } from "@/services/chain/registry";
import { ExportPanel, ImportCard } from "./strategy-builder";
import { WorkshopPlan } from "@/components/portfolio/workshop-plan";
import { PublishPanel } from "./strategy-publish";

interface WorkingCopy { base: CheckedStrategy; source: string; local: StrategyRevision | null; key: string }
const field = "mt-1.5 w-full rounded-control border border-line-strong bg-bg px-3 py-2.5 text-sm text-fg";

export function StrategyCreator({ art }: { art: ReactNode }) {
  const params = useSearchParams();
  const { isMainnet } = useEnvironment();
  const initial = CURATED.find(entry => entry.template.profile === params.get("template")) ?? CURATED[0];
  const [planning, setPlanning] = useState(false);
  const [copy,setCopy] = useState<WorkingCopy | null>(() => initial ? {base:initial,source:"Curated template",local:null,key:initial.hash} : null);
  const [saved,setSaved] = useState<StrategyRevision[]>([]);
  const [storageError,setStorageError] = useState("");
  useEffect(() => { let current = true; listRevisions().then(rows => { if (current) setSaved(rows); }).catch(() => { if (current) setStorageError("Saved versions are unavailable in this browser. You can still export a validated template."); }); return () => { current = false; }; }, []);
  const publicationKey = parsePublicationKey(params.get("published"),params.get("at"));
  const publication = useQuery({queryKey:["creator-fork",publicationKey?.creator,publicationKey?.seriesId,publicationKey?.version,publicationKey?.block.toString()],
    queryFn:() => readPublication(REGISTRY_PIN!,publicationKey!),enabled:!isMainnet && !!REGISTRY_PIN && !!publicationKey,retry:0});
  function open(base: CheckedStrategy,source: string,local: StrategyRevision | null = null) {
    setPlanning(false);
    setCopy({base,source,local,key:crypto.randomUUID()});
  }
  function onSaved(revision: StrategyRevision) {
    setSaved(rows => [revision,...rows.filter(row => row.series !== revision.series || row.version !== revision.version)]);
    setStorageError("");
  }
  const verified = publication.data?.state === "verified" ? publication.data.item : null;
  return <article className="space-y-10" data-testid="strategy-workshop">
    <header className="grid items-center gap-6 sm:grid-cols-[1.4fr_.6fr]">
      <div><Link href="/studio" className="text-sm text-muted hover:underline">Studio</Link>
        <h1 className="headline mt-3">Strategy workshop</h1>
        <p className="lede mt-4 max-w-xl">Define one operation, set its limits and share a version others can inspect.</p></div>
      <div className="hidden max-w-xs sm:block">{art}</div>
    </header>
    {params.has("published") && <section className="space-y-3 rounded-card bg-subtle p-5"><h2 className="section-title">Published source</h2>
      {verified && !isMainnet ? <><p className="text-sm">{verified.template.name} · registry version {verified.version}</p><p className="text-sm text-muted break-all">Publisher {verified.creator}</p><Button variant="secondary" onClick={() => open(verified,`Registry version ${verified.version} from ${verified.creator}`)}>Fork verified publication</Button></> :
        <p role="status" className="text-sm text-muted">{!isMainnet && publication.isFetching ? "Checking the registry and content hash…" : "The public testnet publication is unavailable for verification in this environment."}</p>}</section>}
    <section aria-label="Strategy sources"><h2 className="section-title">Choose a starting point</h2>
      <div className="mt-4 flex flex-wrap gap-2"><Button variant={planning ? "primary" : "secondary"} onClick={() => setPlanning(true)}>Yield and price rules</Button>{CURATED.map(entry => <Button key={entry.hash} variant="secondary" onClick={() => open(entry,"Curated template")}>{entry.template.name}</Button>)}</div>
      <details className="mt-4 border-y border-line py-3"><summary className="cursor-pointer text-sm font-medium">Import strategy JSON</summary><div className="mt-4"><ImportCard current={null} onImported={base => open(base,"Imported JSON · authorship unverified")} /></div></details>
    </section>
    {planning && <WorkshopPlan />}
    {!planning && copy && <Editor key={copy.key} copy={copy} onSaved={onSaved} isMainnet={isMainnet} />}
    <section className="border-t border-line pt-6" aria-labelledby="saved-versions"><h2 id="saved-versions" className="section-title">Saved on this device</h2>
      {storageError && <p role="status" className="mt-2 text-sm text-warning">{storageError}</p>}
      {saved.length === 0 && !storageError && <p className="mt-2 text-sm text-muted">Saved versions appear here.</p>}
      <ol className="mt-3 divide-y divide-line">{saved.map(row => {
        const parsed = parseStrategy(row.canonical);
        if (!parsed.ok) return null;
        return <li key={row.series+row.version} className="flex flex-wrap items-center justify-between gap-3 py-3.5"><div><p className="font-medium">{parsed.strategy.template.name}</p><p className="mt-1 text-xs text-muted">Local v{row.version} · {row.savedAt.slice(0,10)} · {shortHash(row.hash)}</p></div>
          <div className="flex gap-2"><Button size="sm" variant="secondary" onClick={() => open(parsed.strategy,`Local v${row.version}`,row)}>Open</Button><Button size="sm" variant="ghost" onClick={() => open(parsed.strategy,`Fork of local v${row.version}`)}>Fork</Button></div></li>;
      })}</ol>
    </section>
  </article>;
}

function Editor({copy,onSaved,isMainnet}:{copy:WorkingCopy;onSaved:(row:StrategyRevision)=>void;isMainnet:boolean}) {
  const {template} = copy.base;
  const asset = budgetAsset(template);
  const [name,setName] = useState(template.name);
  const [description,setDescription] = useState(template.description);
  const [objective,setObjective] = useState(template.objective);
  const [instructions,setInstructions] = useState(template.agentInstructions);
  const [budget,setBudget] = useState(toDecimalString(BigInt(template.budget.cumulativeRaw),asset.decimals));
  const [rule,setRule] = useState(template.profile === "debt-protection-v1" ? toDecimalString(BigInt(template.risk.triggerLtvBps),2) : toDecimalString(BigInt(template.budget.perCallRaw),asset.decimals));
  const [seconds,setSeconds] = useState(String(template.expirySeconds));
  const [local,setLocal] = useState(copy.local);
  const [busy,setBusy] = useState(false);
  const [saveError,setSaveError] = useState("");
  const rawBudget = rawFromText(budget,asset.decimals);
  const ruleRaw = rawFromText(rule,template.profile === "debt-protection-v1" ? 2 : asset.decimals);
  const result = rawBudget !== null && ruleRaw !== null && /^[1-9]\d{0,6}$/.test(seconds) ? editStrategy(template,{
    name,description,objective,agentInstructions:instructions,cumulativeRaw:rawBudget,expirySeconds:Number(seconds),
    ...(template.profile === "debt-protection-v1" ? {triggerLtvBps:Number(ruleRaw)} : {perCallRaw:ruleRaw})
  }) : {ok:false as const,error:"Enter valid permission amounts and a duration in whole seconds."};
  const referenceHash = local?.hash ?? copy.base.hash;
  const matchesReference = result.ok && result.strategy.hash === referenceHash;
  const referenceLabel = local ? `Local version ${local.version}` : copy.source;
  let reviewState = "Unsaved edits. Fix the validation errors to review or export this working copy.";
  if (result.ok) {
    if (!matchesReference) reviewState = "Unsaved edits. Review and export use the edited working copy.";
    else if (local) reviewState = `Saved local version ${local.version}. Review and export use its immutable contents.`;
    else reviewState = "Review and export match the source. Save a local version to add it to this device.";
  }
  async function save(fork:boolean) {
    if (!result.ok || busy) return;
    setBusy(true); setSaveError("");
    try {
      const row = await saveRevision(result.strategy,(!fork && local?.series) || crypto.randomUUID(),fork ? 0 : (local?.version ?? 0),local?.hash ?? copy.base.hash);
      setLocal(row); onSaved(row);
    } catch (e) {setSaveError(e instanceof Error ? e.message : "Local storage unavailable. Export the JSON to keep this version.");}
    finally {setBusy(false);}
  }
  return <section className="space-y-6" aria-labelledby="workshop-edit"><div><h2 id="workshop-edit" className="section-title">Edit your strategy</h2><p className="mt-2 text-sm text-muted break-words">{copy.source} · X Layer Testnet (1952)</p></div>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="text-sm font-medium">Strategy name<input className={field} value={name} onChange={e=>setName(e.target.value)} maxLength={80}/></label>
      <label className="text-sm font-medium">Objective<input className={field} value={objective} onChange={e=>setObjective(e.target.value)} maxLength={200}/></label>
      <label className="text-sm font-medium">Description<textarea className={field} value={description} onChange={e=>setDescription(e.target.value)} maxLength={320}/></label>
      <label className="text-sm font-medium">Operator instructions<textarea className={field} value={instructions} onChange={e=>setInstructions(e.target.value)} maxLength={500}/></label>
    </div>
    <div><h3 className="text-lg font-semibold">Permission limits</h3><div className="mt-3 grid gap-3 sm:grid-cols-3">
      <label className="text-sm">Total budget ({asset.symbol})<input inputMode="decimal" className={field} value={budget} onChange={e=>setBudget(e.target.value)}/></label>
      <label className="text-sm">{template.profile === "debt-protection-v1" ? "Loan-to-value trigger (%)" : `Per swap (${asset.symbol})`}<input inputMode="decimal" className={field} value={rule} onChange={e=>setRule(e.target.value)}/></label>
      <label className="text-sm">Expiry (seconds)<input inputMode="numeric" className={field} value={seconds} onChange={e=>setSeconds(e.target.value)}/></label></div></div>
    {!result.ok && <p role="alert" className="text-sm text-warning">{result.error}</p>}
    <div className="space-y-1 rounded-control bg-subtle p-3 text-sm" data-testid="workshop-version-review">
      <p className="font-medium" role="status">{reviewState}</p>
      <p className="text-xs text-muted break-words">{referenceLabel} · source hash <code title={referenceHash}>{shortHash(referenceHash)}</code></p>
      {result.ok && !matchesReference && <p className="text-xs text-muted">Edited hash <code title={result.strategy.hash}>{shortHash(result.strategy.hash)}</code></p>}
    </div>
    <div className="flex flex-wrap gap-2"><Button disabled={!result.ok || busy || (!!local && matchesReference)} onClick={()=>void save(false)}>Save local version</Button>{local && <Button variant="secondary" disabled={!result.ok || busy} onClick={()=>void save(true)}>Save as a fork</Button>}</div>
    {saveError && <p role="alert" className="text-sm text-warning">{saveError}</p>}
    {result.ok && <div className="space-y-5"><details className="border-y border-line py-3"><summary className="cursor-pointer text-sm font-medium">Review assets, contracts and permissions</summary><TemplateFacts template={result.strategy.template}/></details>
      <section className="rounded-card bg-subtle p-5"><h3 className="text-lg font-semibold">Prepare for publication</h3><p className="mt-2 text-sm text-muted">The registry identifies a creator by the wallet that publishes. It charges no listing fee. The publisher pays testnet gas. Creator royalties and trading revenue are unavailable.</p>
        <p className="mt-2 text-sm text-muted">Importing, saving or downloading this template grants no account permissions.</p>
        <div className="mt-3 divide-y divide-line"><ExportPanel strategy={result.strategy}/>{!isMainnet && REGISTRY_PUBLISH_ON && REGISTRY_PIN ? <PublishPanel strategy={result.strategy}/> : <p className="py-3 text-sm text-muted">Local publication preparation only. A verified, enabled testnet registry is required to publish.</p>}</div>
      </section><ButtonLink href="/discover" variant="secondary">Browse published strategies</ButtonLink></div>}
  </section>;
}
