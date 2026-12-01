"use client";
import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { getPublicClient } from "wagmi/actions";
import { ProtocolIcon } from "@/components/marks";
import { Button } from "@/components/ui/core";
import { IconArrowUpRight } from "@/components/ui/icons";
import { xLayerMainnet } from "@/lib/chains";
import { AAVE_RECEIPTS, PILOT_RECEIPTS, SPARK_PILOT_VERIFIED, SPARK_RECEIPTS, readVenuePreview, recordedVenuePreview, type Venue } from "@/services/chain/venue-preview";
import { wagmiConfig } from "@/services/chain/wagmi";
import { FORCE_FIXTURE } from "@/services/runtime";

const DETAILS = {
  uniswap: { name: "Swap quote · Uniswap", label: "Quote for 1 WOKB", description: "See how much USDC you could receive for 1 WOKB on Uniswap V3." },
  spark: {
    name: "Spark Savings",
    label: "Shares per 100 USDC",
    description: SPARK_PILOT_VERIFIED
      ? "The founder pilot deposited USDC and redeemed vault shares. Public access is read-only."
      : "Preview the vault’s share conversion. Public access is read-only.",
  },
  aave: { name: "Lending pool · Aave", label: "USDC in the reserve", description: "Inspect USDC reserve liquidity and recorded pilot evidence. Public mainnet access is read-only." },
} as const;

export function VenuePreview({ venue }: { venue: Venue }) {
  const headingId = useId();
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
  const readLabel = query.isFetching ? "Reading…" : query.data ? "Refresh" : "Read from chain";
  const snapshot = recordedVenuePreview(venue);
  const result = query.data ?? snapshot;
  const receipts = venue === "spark"
    ? SPARK_RECEIPTS.filter(({ id }) => id === "boundedDeposit" || id === "boundedRedeem")
    : venue === "uniswap" ? PILOT_RECEIPTS.filter(({ id }) => id === "boundedSwap") : AAVE_RECEIPTS;
  return (
    <section aria-labelledby={headingId} className="rounded-card border border-line p-5 sm:p-6" data-testid={`venue-preview-${venue}`}>
      <h2 id={headingId} className="section-title flex items-center gap-2"><ProtocolIcon protocol={venue} size={24} />{name}</h2>
      <p className="mt-1 text-sm text-muted">{description}</p>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-line pt-4">
        <div aria-live="polite" aria-busy={query.isFetching}>
          <p className="text-xs text-muted">{query.data ? label : snapshot?.label ?? label}</p>
          {result && <>
            <p className="num mt-1 text-lg font-semibold">{result.amount} {result.symbol}</p>
            <p className="text-xs text-muted">{query.data ? "Last read" : "Recorded snapshot"} · Block {result.blockNumber.toLocaleString("en-US")}</p>
          </>}
          {query.isError && <p className="mt-1 text-sm">Current read unavailable. Try again.</p>}
        </div>
        <Button size="sm" variant="secondary" aria-label={`${readLabel} · ${name}`} disabled={query.isFetching || FORCE_FIXTURE} onClick={() => void query.refetch()}>
          {readLabel}
        </Button>
      </div>
      {venue === "uniswap" && <p className="mt-3 text-xs text-muted">Uniswap is a trademark of Uniswap Labs.</p>}
      {receipts.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <p className="text-xs font-medium text-muted">Founder pilot receipts</p>
          <ul className="mt-1">
            {receipts.map((receipt) => (
              <li key={receipt.id}>
                <a className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 text-sm underline-offset-4 hover:underline" href={receipt.href} target="_blank" rel="noreferrer">
                  <span>{receipt.label} <IconArrowUpRight size={12} className="inline" /></span>
                  {receipt.amounts && <span className="num text-xs text-muted">{receipt.amounts}</span>}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
