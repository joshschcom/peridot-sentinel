"use client";
import { useQuery } from "@tanstack/react-query";
import { getPublicClient } from "wagmi/actions";
import { Button } from "@/components/ui/core";
import { IconArrowUpRight } from "@/components/ui/icons";
import { explorerTxUrl, xLayerMainnet } from "@/lib/chains";
import { PILOT_RECEIPTS, readVenuePreview, recordedVenuePreview, type Venue } from "@/services/chain/venue-preview";
import { wagmiConfig } from "@/services/chain/wagmi";
import { FORCE_FIXTURE } from "@/services/runtime";

const DETAILS = {
  uniswap: { name: "Uniswap V3", label: "Quote for 1 WOKB", description: "Preview the founder pilot’s WOKB to USDC route." },
  spark: { name: "Spark Savings", label: "Shares per 1 USDC", description: "Preview the vault’s share conversion. The pilot adapter is deployed. Public deposits are disabled." },
  aave: { name: "Aave V3", label: "USDC reserve liquidity", description: "Inspect the pool’s USDC reserve. Sentinel supply and withdrawal are planned." },
} as const;

// Gemini release 78d559b, P1B_TX2_DEPLOY_SPARK_VAULT_ADAPTER, chain 196.
const sparkDeployment = explorerTxUrl(196, "0x8c381210f2e9f3b11dc53888a0ccdeb67b0908c48ad39ae0ceb08d65a05f5db7");

export function VenuePreview({ venue }: { venue: Venue }) {
  const { name, label, description } = DETAILS[venue];
  const query = useQuery({
    queryKey: ["venue-preview", 196, venue],
    enabled: false,
    retry: false,
    queryFn: async () => {
      const rpc = getPublicClient(wagmiConfig, { chainId: xLayerMainnet.id });
      if (!rpc || FORCE_FIXTURE) throw new Error("Live mainnet reads are unavailable in this build.");
      return readVenuePreview(rpc, venue);
    },
  });
  const snapshot = recordedVenuePreview(venue);
  const result = query.data ?? snapshot;
  const receipts = {
    uniswap: { label: "Founder pilot swap receipt", href: PILOT_RECEIPTS.find((item) => item.id === "boundedSwap")?.href },
    spark: { label: "Pilot adapter deployment", href: sparkDeployment },
    aave: null,
  };
  const receipt = receipts[venue];
  return (
    <section className="rounded-card border border-line p-5 sm:p-6" data-testid={`venue-preview-${venue}`}>
      <h2 className="section-title">{name}</h2>
      <p className="mt-1 text-sm text-muted">{description}</p>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-line pt-4">
        <div aria-live="polite">
          <p className="text-xs text-muted">{query.data ? label : snapshot?.label ?? label}</p>
          {result && <>
            <p className="num mt-1 text-lg font-semibold">{result.amount} {result.symbol}</p>
            <p className="text-xs text-muted">{query.data ? "Last read" : "Recorded snapshot"} · Block {result.blockNumber.toLocaleString("en-US")}</p>
          </>}
          {query.isError && <p className="mt-1 text-sm">Current read unavailable. Try again.</p>}
        </div>
        <Button size="sm" variant="secondary" disabled={query.isFetching || FORCE_FIXTURE} onClick={() => void query.refetch()}>
          {query.isFetching ? "Reading…" : query.data ? "Refresh" : "Read from chain"}
        </Button>
      </div>
      {receipt?.href && <a className="mt-4 inline-flex items-center gap-1 text-sm underline underline-offset-4" href={receipt.href} target="_blank" rel="noreferrer">{receipt.label} <IconArrowUpRight size={13} /></a>}
    </section>
  );
}
