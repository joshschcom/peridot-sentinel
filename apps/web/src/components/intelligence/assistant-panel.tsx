"use client";
import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { IconBot } from "@/components/ui/icons";
import { Sheet } from "@/components/ui/sheet";
import { useWallet } from "@/hooks/use-wallet";
import { useEnvironment } from "@/hooks/use-environment";
import { assistantPage } from "@/lib/intelligence/assistant";

const Conversation = dynamic(() => import("./assistant-conversation"), {
  ssr: false,
  loading: () => <p role="status" className="text-sm text-muted">Opening page context…</p>,
});

export function AssistantEntry() {
  const pathname=usePathname();
  const search=useSearchParams();
  const {env}=useEnvironment();
  const wallet=useWallet();
  const page=assistantPage(pathname,search.get("view"));
  const [open,setOpen]=useState(false);
  const scope=[pathname,search.toString(),env,wallet.status,wallet.status==="connected" ? wallet.address+wallet.chainId : ""].join("|");
  useEffect(()=>setOpen(false),[scope]);
  if(!page) return null;
  return <>
    <button type="button" aria-label="Ask Sentinel AI" title="Ask Sentinel AI" aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)} data-testid="sentinel-assistant-open" className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line px-2.5 text-sm font-medium hover:border-line-strong sm:px-3">
      <IconBot size={17}/><span className="hidden sm:inline">Sentinel AI</span><span className="sm:hidden">Ask</span>
    </button>
    <Sheet open={open} onClose={()=>setOpen(false)} title="Sentinel AI" wide>
      {open && <Conversation key={scope} page={page} pathname={pathname} template={search.get("template")} step={search.get("step")} network={env} wallet={wallet} close={()=>setOpen(false)}/>}
    </Sheet>
  </>;
}
