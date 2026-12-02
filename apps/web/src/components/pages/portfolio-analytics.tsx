"use client";
import { AssetIcon } from "@/components/marks";
import { useEffect, useState } from "react";
import Link from "next/link";
import { formatBps, formatUsd } from "@/lib/amount";
import { allocationAnalytics, tokenId, type AllocationSnapshot, type TargetWeight } from "@/lib/portfolio/analytics";
import { CAPABILITIES } from "@/lib/portfolio/capabilities";
import { readDeviceDraft } from "@/lib/portfolio/device-draft";
import { allocationProblem } from "@/lib/portfolio/plan";

function savedTargets(chain: AllocationSnapshot["chain"]) {
  const environment = chain === 196 ? "mainnet" : "testnet";
  const assets = CAPABILITIES[environment].assets;
  const draft = readDeviceDraft(window.localStorage, environment);
  if (!draft || allocationProblem(draft) || draft.environment !== environment || draft.reserveBps !== 0) return null;
  const targets: TargetWeight[] = [];
  for (const allocation of draft.allocations) {
    const asset = assets.find(item => item.id === allocation.assetId);
    if (!asset?.address || asset.chainId !== chain || /^0x0{40}$/i.test(asset.address)) return null;
    if (chain === 1952 && asset.underlyingAccount !== "SentinelV1Testnet") return null;
    targets.push({id:tokenId(chain,asset.address),label:asset.symbol,bps:allocation.weightBps});
  }
  return targets;
}

export function PortfolioAnalytics({ snapshot, message }: { snapshot: AllocationSnapshot | null; message: string }) {
  const [targets,setTargets] = useState<TargetWeight[] | null>(null);
  const chain = snapshot?.chain;
  useEffect(() => {
    function refresh() {
      try { setTargets(chain ? savedTargets(chain) : null); } catch { setTargets(null); }
    }
    refresh();
    window.addEventListener("storage",refresh);
    return () => window.removeEventListener("storage",refresh);
  },[chain]);
  const result = snapshot ? allocationAnalytics(snapshot,targets) : null;
  return <section aria-labelledby="allocation-insights-title" data-testid="portfolio-analytics">
    <div className="flex flex-wrap items-end justify-between gap-3"><div>
      <h2 className="section-title" id="allocation-insights-title">Portfolio analytics</h2>
      <p className="mt-1 text-sm text-muted">{snapshot ? snapshot.scope : message}</p></div>
      <Link href="/portfolio/create?step=1" className="text-sm font-medium underline underline-offset-4">Review targets</Link>
    </div>
    {snapshot && result && <div className="mt-5 border-y border-line py-5">
      <dl className="grid gap-4 sm:grid-cols-3">
        <div><dt className="text-sm text-muted">{snapshot.chain === 196 ? "Observed token value" : "Gross assets"}</dt><dd className="num mt-1 text-2xl font-semibold">{formatUsd(result.total)}</dd></div>
        {snapshot.debtUsd !== null ? <div><dt className="text-sm text-muted">Account debt</dt><dd className="num mt-1 text-2xl font-semibold">{formatUsd(snapshot.debtUsd)}</dd></div> : null}
        {result.net !== null ? <div><dt className="text-sm text-muted">Net capital</dt><dd className="num mt-1 text-2xl font-semibold">{formatUsd(result.net)}</dd></div> : null}
      </dl>
      {snapshot.observedAt && <p className="mt-3 text-xs text-muted">{snapshot.chain === 1952 ? "Oldest oracle price" : "Balance observation"} · {snapshot.observedAt.replace("T"," ").replace(/\.\d{3}Z$/," UTC")}{snapshot.stale ? " · Stale" : ""}</p>}
      {result.rows.length > 0 && <div className="mt-5"><h3 className="text-base font-semibold">Asset allocation</h3>
        <ol className="mt-2 divide-y divide-line">{result.rows.map(row => <li key={row.id} className="grid gap-2 py-3 sm:grid-cols-[minmax(8rem,1fr)_1fr]">
          <div className="min-w-0"><span className="inline-flex items-center gap-2 font-medium"><AssetIcon chainId={chain} address={row.id.endsWith(":native") ? undefined : row.id.slice(row.id.indexOf(":") + 1)} isNative={row.id.endsWith(":native")} size={20} />{row.label}</span><span className="num ml-2 text-sm text-muted">{formatUsd(row.usd)}</span><p className="truncate font-mono text-xs text-faint" title={row.id}>{row.id}</p></div>
          <div className="min-w-0"><div className="flex flex-wrap justify-between gap-x-2 text-sm"><span>{formatBps(row.weightBps)}</span>{row.targetBps !== null && row.driftBps !== null && <span className="text-muted">Target {formatBps(row.targetBps)} · {row.driftBps>0 ? "+" : ""}{formatBps(row.driftBps).replace("%","")} pp</span>}</div>
          <div className="mt-2 h-1.5 rounded-full bg-subtle"><div className="h-full rounded-full bg-fg" style={{width:`${row.weightBps / 100}%`}}/></div></div></li>)}</ol>
      </div>}
    </div>}
    <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-3">
      <div><dt className="font-medium">Investment return</dt><dd className="mt-1 text-muted">Unavailable. A return needs dated valuations and deposit and withdrawal history.</dd></div>
      <div><dt className="font-medium">Earnings and fees</dt><dd className="mt-1 text-muted">Unavailable. Verified reward, interest and fee payments are required to attribute earnings.</dd></div>
      <div><dt className="font-medium">Allocation drift</dt><dd className="mt-1 text-muted">{result?.comparable ? "Shown above in percentage points against the saved targets." : snapshot?.stale ? "Unavailable until valuations are refreshed." : "Requires a fully priced observation and matching saved asset targets totaling 100% in the same scope."}</dd></div>
    </dl>
  </section>;
}
