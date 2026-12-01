"use client";
/**
 * Trade, "Indicative X Layer mainnet price (OKX)": what 1 WOKB fetches in USDC on X Layer MAINNET, as OKX Onchain OS
 * quotes it through this app's own server route (DECISIONS D25).
 *
 * It is information next to a testnet page, and says so: not an offer, nothing here can execute it, and the testnet
 * swaps on the same page use the testnet venue's mock price, which this number does not touch. A number is shown
 * only for a complete answer to exactly that question (src/lib/okx-portfolio.ts); otherwise a status in words.
 *
 * Behind the committed QUOTE switch (src/lib/okx-switches.ts): off, this component renders nothing and asks nothing.
 * The request names no address, so it is made when the card appears; it is not repeated on a timer or on focus.
 * A build pinned to example data never calls the route and shows a labelled example only for `?okx=<scenario>`.
 */
import { ProtocolIcon } from "@/components/marks";
import { useQuery } from "@tanstack/react-query";
import { Badge, ExampleTag, Skeleton, cx } from "@/components/ui/core";
import { STALE_AFTER_MS, statusWords } from "@/lib/okx-portfolio";
import { OKX_SWITCHES } from "@/lib/okx-switches";
import { OKX_SOURCE, readIndicativeQuote } from "@/services/okx";
import { useNow, useOkxScenario } from "./other-networks";

export const OKX_QUOTE_TITLE = "Indicative X Layer mainnet price (OKX)";
export const OKX_QUOTE_CAVEAT = "Informational, not an offer, does not affect testnet swaps.";
/** True when this build shows the card without an example scenario. Trade words its "not yet" list by it. */
export const OKX_QUOTE_ON = OKX_SOURCE === "route" && OKX_SWITCHES.quote;
const utc = (iso: string) => `${iso.slice(0, 19).replace("T", " ")} UTC`;

/**
 * `reference` (default): a quiet, separate block under the testnet swap widget. `widget`: the main panel of the
 * mainnet Trade page. Same request, same words, same data attributes in both.
 */
export function OkxQuote({ variant = "reference" }: { variant?: "reference" | "widget" }) {
  const scenario = useOkxScenario();
  const example = OKX_SOURCE === "example";
  const shown = example ? scenario !== null || OKX_SWITCHES.quote : OKX_SWITCHES.quote;
  const quote = useQuery({ queryKey: ["okx-quote", OKX_SOURCE, scenario], queryFn: ({ signal }) => readIndicativeQuote(scenario, signal), enabled: shown, staleTime: Number.POSITIVE_INFINITY, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, refetchInterval: false, retry: false });
  const now = useNow(shown && quote.data?.status === "ok");
  if (!shown) return null;
  const data = quote.data;
  const stale = data?.status === "ok" && now - Date.parse(data.observedAt) > STALE_AFTER_MS;
  const words = data && data.status !== "ok" ? statusWords(data.status, data.reason, "quotes") : null;
  const widget = variant === "widget";
  const loading = quote.isPending || quote.isFetching;
  return (
    <section aria-label={OKX_QUOTE_TITLE} className={cx("text-sm", widget ? "rounded-widget border border-line bg-surface p-5 sm:p-6" : "border-t border-line px-1 pt-4")} data-testid="okx-quote" data-variant={variant} data-state={loading ? "loading" : (data?.status ?? "unavailable")} data-reason={data && data.status !== "ok" ? (data.reason ?? "") : ""} data-source={OKX_SOURCE} data-stale={String(stale)}>
      {/* Label, then the price or "unavailable", then that it is information only. Everything else is one tap away. */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h2 className="inline-flex items-center gap-2 text-[0.8125rem] font-medium text-muted"><ProtocolIcon protocol="onchainos" size={18} label="" />{OKX_QUOTE_TITLE}</h2>
        {example ? <ExampleTag /> : <span className="text-xs text-faint">Mainnet · information only</span>}
      </div>
      <div className={widget ? "mt-3" : "mt-1"}>
        {loading ? (
          <Skeleton className={widget ? "h-12" : "h-6 w-40"} data-loading />
        ) : data?.status === "ok" ? (
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <span className={cx("num font-semibold", widget ? "text-[2rem] leading-tight tracking-[-0.04em] sm:text-[2.25rem]" : "text-base tracking-tight")} data-testid="okx-quote-amount">
              {data.amountIn} <span className="font-normal text-muted">≈</span> {data.amountOut}
            </span>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-faint" data-testid="okx-quote-observed">
              Observed {utc(data.observedAt)}
              {stale ? <Badge tone="warning">Stale · more than 5 min old</Badge> : null}
            </span>
          </p>
        ) : (
          <p className={cx("text-muted", widget ? "text-base" : "")} data-testid="okx-quote-status" data-label={words?.label ?? ""}>
            <span className="font-medium text-fg">{words?.label ?? "Not available right now"}.</span> No number is shown.
          </p>
        )}
      </div>
      <details className="group mt-1.5 text-xs text-faint" data-testid="okx-quote-details">
        <summary className="flex items-start justify-between gap-3 hover:text-fg">
          <span data-testid="okx-quote-caveat">{OKX_QUOTE_CAVEAT}</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 shrink-0 transition-transform group-open:rotate-180">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </summary>
        <div className="mt-1.5 space-y-1.5">
          {!loading && data?.status !== "ok" ? <p data-testid="okx-quote-status-detail">{words?.detail ?? "The price could not be read."}</p> : null}
          <p>Swaps on this page use the testnet venue&apos;s mock price, which is unrelated to this number, and this app cannot execute a mainnet swap.</p>
          {example ? (
            <p className="text-warning">Example data: the number is invented and this build asks no server for it.</p>
          ) : (
            <button type="button" disabled={quote.isFetching} onClick={() => void quote.refetch()} className="inline-flex min-h-8 items-center font-medium text-muted underline underline-offset-4 hover:text-fg disabled:opacity-45" data-testid="okx-quote-refresh">
              Ask again
            </button>
          )}
        </div>
      </details>
    </section>
  );
}
