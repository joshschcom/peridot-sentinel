"use client";
/**
 * Small shared pieces of the Portfolio Builder: the status mark, an option card, a switch row, a monogram glyph
 * and the link into an existing flow. Presentation only.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { buttonClass, cx } from "@/components/ui/core";
import { IconArrowRight, IconCheck, IconCircuit, IconMarkets, IconPortfolio } from "@/components/ui/icons";
import type { BuilderStepId } from "./model";
import type { CapabilityStatus, Handoff, ItemView } from "@/lib/portfolio/capabilities";

export const INPUT = "h-11 w-full min-w-0 rounded-control border border-line-strong bg-bg px-3 text-[0.9375rem] outline-none focus:border-fg";
export const ROWS = "divide-y divide-line border-y border-line";
export const TEXT_LINK = "font-medium underline underline-offset-4";

const DOT: Record<CapabilityStatus, string> = {
  "executable-testnet-demo": "bg-success",
  "executable-mainnet-closed-pilot": "bg-warning",
  "read-only": "bg-line-strong",
  planned: "border border-line-strong",
};

/**
 * A dot and the status in words. Green only where the person can really do it through an existing page of this app;
 * something the matrix lists for testnet without such a page gets the neutral dot.
 */
export function StatusMark({ item, className }: { item: Pick<ItemView, "status" | "statusLabel" | "activatable" | "canExecutePublic">; className?: string }) {
  const stuck = item.canExecutePublic && !item.activatable;
  return (
    <span className={cx("inline-flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap text-muted", className)} data-status={item.status} data-activatable={String(item.activatable)}>
      <span className={cx("size-1.5 shrink-0 rounded-full", stuck ? DOT["read-only"] : DOT[item.status])} aria-hidden="true" />
      {stuck ? "Not in this app yet" : item.statusLabel}
    </span>
  );
}

/** Mock assets retain a small test marker. Fund, equity and collateral icons describe the asset class. */
export function Glyph({ symbol, assetClass, size = 36 }: { symbol: string; assetClass: string; size?: number; muted?: boolean }) {
  const mock = /^m[A-Z]/.test(symbol);
  const code = mock ? symbol.slice(1) : symbol;
  const logo = (paths: ReactNode) => <svg width="66%" height="66%" viewBox="0 0 24 24" fill="currentColor">{paths}</svg>;
  let mark: ReactNode;
  switch (code) {
    case "ETH": mark = logo(<><path d="M12 1 5 12l7 4 7-4Z" /><path opacity=".6" d="m5 14 7 9 7-9-7 4Z" /></>); break;
    case "SOL": mark = logo(<path d="M6 4h16l-4 4H2zm-4 6h16l4 4H6zm4 6h16l-4 4H2z" />); break;
    case "WOKB": mark = logo(<><circle cx="7" cy="12" r="5"/><circle cx="13" cy="6" r="5" opacity=".8"/><circle cx="18" cy="14" r="5" opacity=".65"/><circle cx="11" cy="18" r="5" opacity=".78"/></>); break;
    case "USDC": mark = logo(<><path d="M7.4 3.8a9 9 0 0 0 0 16.4m9.2-16.4a9 9 0 0 1 0 16.4m-1.6-12c-1-2.8-7-2.4-7 .6 0 3.6 8 1.8 8 5.7 0 3.1-6.7 3.6-8 .4m4-11v2.3m0 9.8v2.4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></>); break;
    case "BTC": mark = <b className="rotate-12">₿</b>; break;
    case "EUR": mark = "€"; break;
    case "spUSDC": mark = logo(<path d="m14 1-12 13h8l-1 9L22 9h-9z"/>); break;
    case "COL": mark = <IconCircuit size={Math.round(size*.6)}/>; break;
    case "NVDAx": mark = <IconMarkets size={Math.round(size*.6)}/>; break;
    default: mark = <IconPortfolio size={Math.round(size*.6)}/>;
  }
  return <span aria-hidden="true" data-glyph={assetClass} className="relative grid shrink-0 place-items-center rounded-full border border-line-strong bg-inverse font-medium text-on-inverse" style={{width:size,height:size,fontSize:size*.62}}>
    {mark}{mock && <span className="absolute -right-1 -bottom-0.5 rounded-full border border-line-strong bg-surface px-1 text-[8px] font-semibold leading-3 text-fg">T</span>}
  </span>;
}

/** One option of a single choice, as a card. Used inside an element with role="radiogroup". */
export function Choice({ selected, onSelect, title, body, aside, image, children, testid, quiet = false }: { selected: boolean; onSelect: () => void; title: ReactNode; body?: ReactNode; image?: ReactNode; aside?: ReactNode; children?: ReactNode; testid: string; quiet?: boolean }) {
  return (
    <div className={cx("overflow-hidden rounded-card border bg-surface transition-colors", selected ? "border-fg" : "border-line hover:border-line-strong")}>
      <button type="button" role="radio" aria-checked={selected} onClick={onSelect} className="block w-full rounded-control p-4 text-left" data-testid={testid}>
        {image && <span className="mb-4 flex h-24 items-center justify-center overflow-hidden rounded-control bg-subtle [&>*]:w-28">{image}</span>}
        <span className="flex flex-wrap items-start justify-between gap-2">
          <span className={cx("font-medium", quiet && !selected ? "text-muted" : "")}>{title}</span>
          <span aria-hidden="true" className={cx("ml-auto grid size-5 shrink-0 place-items-center rounded-full border", selected ? "border-fg bg-inverse text-on-inverse" : "border-line-strong")}>{selected && <IconCheck size={12}/>}</span>
        </span>
        {aside && <span className="mt-1.5 block">{aside}</span>}
        {body ? <span className="mt-1 block text-sm text-muted">{body}</span> : null}
      </button>
      {children ? <div className="border-t border-line px-4 pt-3.5 pb-4">{children}</div> : null}
    </div>
  );
}

/** A setting that is on or off: a row with a real switch. */
export function Switch({ checked, onChange, label, sub, aside, testid, help, disabled = false }: { disabled?: boolean; checked: boolean; onChange: (next: boolean) => void; label: ReactNode; sub?: ReactNode; aside?: ReactNode; testid: string; help?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3.5">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.9375rem] font-medium">
          <span>
            {label}
            {help}
          </span>
          {aside}
        </p>
        {sub ? <p className="mt-0.5 text-sm text-muted">{sub}</p> : null}
      </div>
      <button type="button" role="switch" disabled={disabled} aria-checked={checked} aria-label={typeof label === "string" ? label : undefined} onClick={() => onChange(!checked)} className={cx("relative mt-0.5 h-7 w-12 shrink-0 rounded-full border transition-colors", checked ? "border-fg bg-inverse" : "border-line-strong bg-raised")} data-testid={testid}>
        <span className={cx("absolute top-0.5 left-0.5 size-[1.375rem] rounded-full transition-transform", checked ? "translate-x-5 bg-on-inverse" : "bg-fg")} aria-hidden="true" />
      </button>
    </div>
  );
}

/** A few fixed values to pick one from. */
export function Segments<T extends string | number>({ value, options, onChange, label, testid }: { value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (next: T) => void; label: string; testid: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full flex-wrap gap-1 rounded-full border border-line p-1" data-testid={testid}>
      {options.map((option) => (
        <button key={String(option.value)} type="button" role="radio" aria-checked={value === option.value} onClick={() => onChange(option.value)} className={cx("h-8 rounded-full px-3 text-[0.8125rem] font-medium transition-colors", value === option.value ? "bg-inverse text-on-inverse" : "text-muted hover:text-fg")} data-value={String(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The way out of the Builder into an existing page, where the person reviews and signs. A link, nothing more:
 * the Builder builds no transaction and asks no wallet for anything.
 */
export function HandoffLink({ to, step, primary = false, label, className }: { to: Handoff; step: BuilderStepId; primary?: boolean; label?: string; className?: string }) {
  const url = new URL(to.href, "https://sentinel.local");
  url.searchParams.set("builderStep", step);
  const href = url.pathname + url.search + url.hash;
  return (
    <Link href={href} className={cx(buttonClass(primary ? "primary" : "secondary", "sm"), className)} data-testid={`builder-handoff-${to.id}`} data-href={href}>
      {label ?? to.label} <IconArrowRight size={15} />
    </Link>
  );
}
