"use client";
import Link from "next/link";
import { consumerStrategy } from "@/lib/consumer-strategies";
import { AssistantStrategyProposal } from "./assistant-strategy-proposal";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/core";
import { IconArrowRight, IconWallet } from "@/components/ui/icons";
import { readDeviceDraft } from "@/lib/portfolio/device-draft";
import { serialiseDraft } from "@/lib/portfolio/plan";
import { OKX_SWITCHES } from "@/lib/okx-switches";
import type { OkxNetworkView } from "@/lib/okx-portfolio";
import { localAssistant, PROMPTS, type Answer, type AssistantPage, type Topic } from "@/lib/intelligence/assistant";
import { readAssistantContext } from "@/lib/intelligence/assistant-context";
import { services } from "@/services";
import { lookupPortfolio, OKX_SOURCE } from "@/services/okx";
import type { WalletState } from "@/services/types";

type Turn={ question:string; result:Answer; routing?:string };
export default function Conversation({page,pathname,template,step,network,wallet,close}:{
  page:AssistantPage;pathname:string;template:string|null;step:string|null;network:"mainnet"|"testnet";wallet:WalletState;close:()=>void;
}) {
  const cache=useQueryClient();
  const detailSlug=pathname.startsWith("/discover/") ? pathname.split("/")[2] ?? null : null;
  const product=consumerStrategy(detailSlug);
  const [text,setText]=useState("");
  const [modelEnabled,setModelEnabled]=useState(false);
  const [useModel,setUseModel]=useState(false);
  useEffect(()=>{
    if(!["localhost","127.0.0.1","[::1]"].includes(location.hostname)) return;
    const controller=new AbortController();
    fetch("/api/intelligence/intent",{cache:"no-store",signal:controller.signal})
      .then(async response=>response.ok && (await response.json()).enabled===true)
      .then(value=>{if(!controller.signal.aborted) setModelEnabled(Boolean(value));})
      .catch(()=>{});
    return ()=>controller.abort();
  },[]);
  const [history,setHistory]=useState<Turn[]>([]);
  const [balance,setBalance]=useState<OkxNetworkView>();
  const [isReading,setReading]=useState(false);
  const [readError,setError]=useState("");
  const [showHistory,setShowHistory]=useState(false);
  const active=useRef<AbortController|null>(null);
  const answerRequest=useRef<AbortController|null>(null);
  const [pending,setPending]=useState(false);
  const response=useRef<HTMLElement>(null);
  useEffect(()=>()=>{active.current?.abort();answerRequest.current?.abort();},[]);
  useEffect(()=>{if(history.length) response.current?.focus({preventScroll:true});},[history]);
  async function ask(question: string, topic: string | Topic=question, walletRead=balance) {
    let draftText=null;
    try { const draft = readDeviceDraft(window.localStorage, network); draftText = draft ? serialiseDraft(draft) : null; } catch { /* Device storage may be disabled. */ }
    answerRequest.current?.abort();
    const controller=new AbortController();
    answerRequest.current=controller;
    setPending(true);
    try {
      const context=readAssistantContext({page,pathname,template,step,network,wallet,draftText,cache,walletRead,
      accountSource:services.account.source,marketSource:services.market.source,okxSource:OKX_SOURCE,now:Date.now()});
      let result=await localAssistant.answer(context,topic,controller.signal);
      let routing:string|undefined;
      if(useModel && modelEnabled && result.unmatched && question===topic) {
        try {
          const response=await fetch("/api/intelligence/intent",{method:"POST",headers:{"content-type":"application/json"},cache:"no-store",signal:controller.signal,body:JSON.stringify({page,question})});
          const selected=response.ok ? (await response.json()).topic : null;
          if(typeof selected==="string" && Object.hasOwn(context.topics,selected)) {
            result=await localAssistant.answer(context,selected,controller.signal);
            routing="Topic matched by local Llama 3.2. Answer drawn from page evidence.";
          } else routing="Local model unavailable or no matching topic. Showing the deterministic response.";
        } catch {
          routing="Local model unavailable. Showing the deterministic response.";
        }
      }
      if(controller.signal.aborted) return;
      setHistory(prior=>[...prior.slice(-7),{question,result,routing}]);
      setShowHistory(false);
      setText("");
    } catch {
      if(!controller.signal.aborted) setHistory(prior=>[...prior.slice(-7),{question,result:{title:"Context unavailable",lines:["The current page data could not be read. Return to the page and refresh its source before asking again."],sources:[]}}]);
    } finally { if(!controller.signal.aborted) setPending(false); }
  }
  async function readBalances() {
    if(wallet.status!=="connected" || !OKX_SWITCHES.portfolio["196"] || isReading) return;
    const controller=new AbortController();
    active.current=controller;
    setReading(true); setError("");
    try {
      const result=await lookupPortfolio([{chainIndex:"196",address:wallet.address}],null,controller.signal);
      if(controller.signal.aborted) return;
      const row=result.networks.find(item=>item.address.toLowerCase()===wallet.address.toLowerCase() && item.chainIndex==="196");
      if(!row) {setError("A matching wallet observation was unavailable.");return;}
      setBalance(row);
      await ask("Read X Layer wallet balances","overview",row);
    } catch { if(!controller.signal.aborted) setError("The wallet lookup did not return an observation."); }
    finally {if(!controller.signal.aborted) setReading(false);}
  }
  const submit=(event:FormEvent)=>{event.preventDefault();if(text.trim()) void ask(text.trim());};
  const latest=history.at(-1);
  return <div data-testid="sentinel-assistant" className="space-y-5">
    <div><p className="text-xs font-medium text-muted">Guided assistant · deterministic answers · read-only</p>
      <h3 className="mt-2 text-2xl font-semibold tracking-tight">{page}</h3>
      <p className="mt-1 text-sm text-muted">Explore this page’s data on X Layer {network}. Answers use verified reads, recorded observations and local drafts where available.</p>
    </div>
    <div className="flex flex-wrap gap-2" aria-label="Suggested questions">{PROMPTS[page].map(([topic,label])=><button type="button" key={topic} onClick={()=>void ask(label,topic)} className="min-h-10 rounded-full border border-line px-3 text-left text-sm hover:bg-subtle" data-assistant-topic={topic}>{label}</button>)}</div>
    {page==="Portfolio" && network==="mainnet" && wallet.status==="connected" && OKX_SWITCHES.portfolio["196"] && <div>
      <button type="button" onClick={()=>void readBalances()} disabled={isReading} className="inline-flex min-h-11 items-center gap-2 text-sm font-medium underline underline-offset-4"><IconWallet size={16}/>{isReading ? "Reading…" : "Read X Layer wallet balances"}</button>
      <p className="text-xs text-muted">{OKX_SOURCE==="example" ? "This build uses example balances." : "This sends your connected public address to the Portfolio lookup."}</p>
      {readError && <p role="status" className="mt-1 text-xs text-muted">{readError}</p>}
    </div>}
    {pending && <p className="text-sm text-muted" role="status">Reading page context…</p>}
    {latest && <section ref={response} tabIndex={-1} aria-live="polite" aria-label="Assistant response" className="rounded-card border border-line bg-subtle p-4 outline-none" data-testid="assistant-response">
      <p className="break-words text-xs text-muted">{latest.question}</p><h4 className="mt-2 font-semibold">{latest.result.title}</h4>
      <div className="mt-2 space-y-2">{latest.result.lines.map((line,i)=><p key={i} className="break-words text-sm leading-relaxed">{line}</p>)}</div>
      {latest.routing && <p className="mt-2 text-xs text-muted">{latest.routing}</p>}
      {latest.result.sources.map(source=><Link key={source.href} href={source.href} onClick={close} className="mt-3 inline-flex min-h-9 items-center gap-1 text-sm font-medium underline underline-offset-4">{source.label}<IconArrowRight size={14}/></Link>)}
    </section>}
    {history.length>1 && <div><button type="button" onClick={()=>setShowHistory(!showHistory)} aria-expanded={showHistory} className="min-h-9 text-xs text-muted underline underline-offset-4">{showHistory ? "Hide" : "Show"} earlier questions ({history.length-1})</button>{showHistory && <ul className="space-y-2">{history.slice(0,-1).map((turn,index)=><li className="text-sm" key={index}><b>{turn.question}</b><p className="text-muted">{turn.result.lines.join(" ")}</p></li>)}</ul>}</div>}
    {(!product || product.profile || product.destination==="workshop") && ["Strategy","Portfolio","Portfolio Builder","Discover","Agent settings"].includes(page) && <AssistantStrategyProposal profile={product?.profile ?? detailSlug ?? template}/>}
    {modelEnabled && <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={useModel} onChange={event=>setUseModel(event.target.checked)}/><span>Use local model for unmatched questions<span className="mt-1 block text-xs text-muted">Only the page name and question are sent to the local development server. Answers still use the same page evidence.</span></span></label>}
    <form onSubmit={submit}><label htmlFor="sentinel-assistant-question" className="block text-sm font-medium">Ask about this page</label>
      <div className="mt-1.5 flex items-center gap-2"><input id="sentinel-assistant-question" type="text" autoComplete="off" maxLength={320} placeholder="What can I review here?" value={text} onChange={event=>setText(event.target.value)} className="h-11 min-w-0 flex-1 rounded-control border border-line-strong bg-bg px-3 text-sm"/><Button type="submit" disabled={!text.trim()}>Ask</Button></div>
    </form>
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
      <Link href="/portfolio/create?assistant=draft" onClick={close} className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold">Build with Sentinel AI <IconArrowRight size={14}/></Link>
      <span className="text-xs text-muted">{useModel && modelEnabled ? "Local intent matching enabled." : "Deterministic question matching."}</span>
    </div>
  </div>;
}
