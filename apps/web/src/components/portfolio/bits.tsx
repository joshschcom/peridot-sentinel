"use client";
/**
 * Small shared pieces of the Portfolio Builder: the status mark, an option card, a switch row, a monogram glyph
 * and the link into an existing flow. Presentation only.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { buttonClass, cx } from "@/components/ui/core";
import { IconArrowRight } from "@/components/ui/icons";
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

/**
 * A locally drawn monogram: the first letters of the symbol in a neutral shape. No brand logo is used anywhere.
 * The shape says what kind of thing it is: a filled disc for a token, a square for fiat money, a ring for a token
 * that tracks a security or another real-world asset.
 */
export function Glyph({ symbol, assetClass, size = 36, muted = false }: { symbol: string; assetClass: string; size?: number; muted?: boolean }) {
  const letters = symbol.replace(/^m(?=[A-Z])/, "").replace(/[^A-Za-z0-9]/g, "").slice(0, symbol.length > 4 ? 2 : 3).toUpperCase();
  const fiat = assetClass === "fiat";
  const tracked = assetClass === "tokenized-security" || assetClass === "rwa";
  return (
    <span
      className={cx("grid shrink-0 place-items-center font-semibold tracking-tight", fiat ? "rounded-[0.5rem]" : "rounded-full", tracked ? "border border-line-strong text-muted" : muted ? "bg-raised text-muted" : "bg-inverse text-on-inverse")}
      style={{ width: size, height: size, fontSize: Math.round(size * (letters.length > 2 ? 0.3 : 0.36)) }}
      aria-hidden="true"
      data-glyph={assetClass}
    >
      {letters}
    </span>
  );
}

/** One option of a single choice, as a card. Used inside an element with role="radiogroup". */
export function Choice({ selected, onSelect, title, body, aside, children, testid, quiet = false }: { selected: boolean; onSelect: () => void; title: ReactNode; body?: ReactNode; aside?: ReactNode; children?: ReactNode; testid: string; quiet?: boolean }) {
  return (
    <div className={cx("rounded-control border transition-colors", selected ? "border-fg" : quiet ? "border-dashed border-line-strong" : "border-line hover:border-line-strong")}>
      <button type="button" role="radio" aria-checked={selected} onClick={onSelect} className="block w-full rounded-control p-4 text-left" data-testid={testid}>
        <span className="flex items-start justify-between gap-3">
          <span className={cx("font-medium", quiet && !selected ? "text-muted" : "")}>{title}</span>
          {aside}
        </span>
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
export function HandoffLink({ to, primary = false, label, className }: { to: Handoff; primary?: boolean; label?: string; className?: string }) {
  return (
    <Link href={to.href} className={cx(buttonClass(primary ? "primary" : "secondary", "sm"), className)} data-testid={`builder-handoff-${to.id}`} data-href={to.href}>
      {label ?? to.label} <IconArrowRight size={15} />
    </Link>
  );
}
