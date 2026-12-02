"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AssetNetworkBadge, NetworkIcon, ProtocolIcon } from "@/components/marks";
import { useQuery } from "@tanstack/react-query";
import { Button, ButtonLink } from "@/components/ui/core";
import type { DiscoveryResponse as Feed } from "@onchainos/discovery.mjs";
import { readDeviceDraft } from "@/lib/portfolio/device-draft";
import { toPortfolioConfig, type PortfolioDraft } from "@/lib/portfolio/plan";
import { useEnvironment } from "@/hooks/use-environment";
import { researchScreen } from "@/lib/portfolio/screen";
import { Help } from "@/components/ui/tooltip";

const CHAINS = { "196": "X Layer", "1": "Ethereum", "501": "Solana", "8453": "Base" };
const CATEGORIES = { trending: "Trending tokens", launches: "New launches", liquidity: "Volume and liquidity", "smart-money": "Smart money", lending: "Lending", vaults: "Vaults", allocation: "Allocation", risk: "Risk events" };
type Category = keyof typeof CATEGORIES;
type Chain = keyof typeof CHAINS;
type Status = Feed["status"];
const STATUS: Record<Exclude<Status, "ok">, string> = {
  empty: "No opportunities matched this feed.",
  unavailable: "This provider feed is unavailable.",
  paid: "This feed requires paid provider access.",
  stale: "The provider observations have expired.",
  unsupported: "Planned on this network. No verified feed is connected for this category.",
  "rate-limited": "The provider request limit was reached. Try again later.",
};
const field = "mt-1.5 h-11 w-full rounded-control border border-line-strong bg-bg px-3 text-fg";

export function Opportunities() {
  const { env } = useEnvironment();
  const [chain, setChain] = useState<Chain>("196");
  const [category, setCategory] = useState<Category>("trending");
  const [saved, setSaved] = useState<PortfolioDraft | null>(null);
  const [compare, setCompare] = useState(false);
  useEffect(() => {
    const load = () => {
      try {
        const draft = readDeviceDraft(localStorage, env);
        const plan = draft && toPortfolioConfig(draft);
        setSaved(plan?.ok && plan.config.alphaAllocation?.enabled ? draft : null);
      } catch { setSaved(null); }
    };
    load();
    window.addEventListener("storage",load);
    return () => window.removeEventListener("storage",load);
  }, [env]);
  const result = useQuery({
    queryKey: ["opportunities", chain, category],
    queryFn: async ({ signal }): Promise<Feed> => {
      const response = await fetch(`/api/onchainos/discovery?chain=${chain}&category=${category}`, { signal, cache: "no-store" });
      const feed: Feed = await response.json();
      if (feed.schema !== "peridot.discovery/v1" || feed.chain !== chain || feed.category !== category || !Array.isArray(feed.items) || (feed.status !== "ok" && !Object.hasOwn(STATUS, feed.status))) throw new Error("Unreadable feed");
      return feed;
    },
    staleTime: 0, retry: false, refetchOnWindowFocus: true,
  });
  const feed = result.data;
  const items = feed?.status === "ok" && !result.isError ? feed.items : [];
  return (
    <div className="space-y-9" data-testid="alpha-discover">
      <header>
        <Link href="/discover" className="text-sm text-muted underline-offset-4 hover:underline">Discover strategies</Link>
        <h1 className="headline mt-4">Opportunities</h1>
        <p className="lede mt-4 max-w-xl">Use Sentinel Signals to explore market observations and check them against your portfolio limits.</p>
      </header>
      <section aria-label="Opportunity filters" className="grid gap-4 sm:max-w-xl sm:grid-cols-2">
        <label className="text-sm font-medium">Network<select className={field} value={chain} onChange={(event) => setChain(event.target.value as Chain)}>{Object.entries(CHAINS).map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select></label>
        <label className="text-sm font-medium">Signal<select className={field} value={category} onChange={(event) => setCategory(event.target.value as Category)}>{Object.entries(CATEGORIES).map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select></label>
      </section>
      {saved?.alpha && <div className="space-y-2 border-y border-line py-4">
        <label className="inline-flex items-center gap-2 font-medium"><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />Compare with {saved.name}</label>
        {compare && <p className="text-sm text-muted">Checks network, address, category, observed trading history and top-ten holder concentration. Reported pool liquidity cannot establish executable depth. Position size, turnover, exit triggers and execution loss require position data and a fresh venue quote.</p>}
      </div>}
      <section aria-live="polite">
        <div className="flex items-center justify-between gap-3">
          <h2 className="section-title">{CATEGORIES[category]}<Help label="Discovery signals" href="/docs/alpha-hunting">A market observation can identify something to research. Execution needs a supported venue, fresh quote and authorization.</Help></h2>
          <Button size="sm" variant="secondary" disabled={result.isFetching} onClick={() => void result.refetch()}>Refresh</Button>
        </div>
        <p className="my-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted"><NetworkIcon chainId={chain} size={16} label="" />{category === "lending" ? "Lending markets" : category === "vaults" ? "Savings vaults" : category === "allocation" ? "Portfolio targets" : "OKX Onchain OS"} · {CHAINS[chain]} · Research only{["launches", "liquidity", "risk"].includes(category) ? " · Among trending tokens" : ""}</p>
        {feed && ["ok", "empty", "stale"].includes(feed.status) && <p className="mb-3 text-xs text-muted">Feed received · {feed.receivedAt}</p>}
        {items.length > 0 ? <ul className="divide-y divide-line border-y border-line">{items.map((item) => {
          const screen = compare && saved?.alpha && feed ? researchScreen(saved.alpha, item, category, feed.receivedAt) : null;
          return (
          <li key={item.id} className="space-y-3 py-5">
            <div className="flex flex-wrap items-baseline justify-between gap-3"><strong className="inline-flex items-center gap-2"><AssetNetworkBadge chainId={item.chain} address={item.address} symbol={item.symbol} size={28} />{item.symbol}</strong><span className="text-xs text-muted">{item.providerAt ? `Provider observation · ${item.providerAt}` : "Provider observation time unavailable"}</span></div>

            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              {([["Price (USD)",item.priceUsd],["Liquidity (USD)",item.liquidityUsd],["1h volume (USD)",item.volumeUsd],["Holders",item.holders]] as const).map(([label, value]) => <div key={label}><dt className="text-muted">{label}</dt><dd className="num">{value ?? "Unavailable"}</dd></div>)}
            </dl>
            <details className="rounded-control border border-line px-3 text-sm">
              <summary className="flex min-h-11 cursor-pointer items-center font-medium">Inspect opportunity</summary>
              <dl className="space-y-2 border-t border-line py-3">
                <div><dt className="text-muted">{CHAINS[chain]} · {chain === "501" ? "Token mint" : "Token contract"}</dt><dd className="break-all font-mono text-xs">{item.address}</dd></div>
                <div><dt className="text-muted">Top ten holders</dt><dd>{item.top10HoldPct === null ? "Concentration unavailable" : item.top10HoldPct + "% of supply"}</dd></div>
                <div><dt className="text-muted">Trading history</dt><dd>{item.firstTradeAt ? "First observed trade · " + item.firstTradeAt : "First trade time unavailable"}</dd></div>
                <div><dt className="text-muted">Source</dt><dd>{feed?.source} · Received {feed?.receivedAt}</dd></div>
              </dl>
              <p className="pb-3 text-muted">Reported liquidity does not establish an executable exit price. <Link className="underline" href="/docs/alpha-hunting">Read about research limits</Link></p>
            </details>
            {category === "launches" && item.firstTradeAt && <p className="text-sm text-muted">First observed trade · {item.firstTradeAt}</p>}
            {category === "liquidity" && item.priorReceivedAt && <p className="text-sm text-muted">Previous snapshot · {item.priorReceivedAt} · Liquidity (USD) {item.priorLiquidityUsd ?? "unavailable"} · 1h volume (USD) {item.priorVolumeUsd ?? "unavailable"}</p>}
            <p className="text-sm text-muted">{item.risk === "flagged" ? `Risk flags: ${item.riskFlags.join(", ")}` : "Risk assessment incomplete."}</p>
            {screen && <div className="text-sm"><strong>{screen.status}</strong>{screen.reasons.length > 0 && <p className="text-muted">{screen.reasons.join(" ")}</p>}</div>}
          </li>
        ); })}</ul> : <div className="border-y border-line py-8 text-muted" role="status">{result.isPending ? "Reading provider observations…" : result.isError || !feed ? "The feed could not be read." : feed.status === "ok" ? STATUS.empty : STATUS[feed.status]}</div>}
        {(category === "lending" || category === "vaults") && chain === "196" && <a className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-medium underline underline-offset-4" href="/markets?view=earn&env=mainnet"><ProtocolIcon protocol={category === "lending" ? "aave" : "spark"} size={20} />{category === "lending" ? "View Aave lending terms on Earn" : "View Spark vault terms on Earn"}</a>}
        {category === "allocation" && <Link className="mt-4 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4" href="/portfolio/create?step=5">Review your portfolio targets</Link>}
      </section>
      <ButtonLink variant="secondary" href="/portfolio/create?step=3">Set Sentinel Signals limits</ButtonLink>
    </div>
  );
}
