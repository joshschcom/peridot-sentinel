"use client";
import { useId } from "react";
import { cx } from "@/components/ui/core";
import { formatAmount, parseAmount, parseErrorMessage, toDecimalString } from "@/lib/amount";
import type { TokenInfo } from "@/services/types";
import { TokenChip } from "./market-bits";

/**
 * Text input for token amounts. The string is parsed with the strict bigint parser;
 * there is no <input type="number"> and no float anywhere on this path.
 *
 * `variant="widget"` is the same input drawn as the amount panel of a transaction widget (large figure, token chip,
 * balance in the corner). The default is the plain form field used by sheets and wizards.
 */
export function AmountInput({ label, token, value, onChange, max, maxLabel = "Available", disabled, variant = "field" }: { label: string; token: TokenInfo; value: string; onChange: (next: string) => void; max?: bigint; maxLabel?: string; disabled?: boolean; variant?: "field" | "widget" }) {
  const id = useId();
  const parsed = parseAmount(value, token.decimals);
  const showError = value.trim() !== "" && !parsed.ok;
  const widget = variant === "widget";
  const maxButton =
    max !== undefined ? (
      <button type="button" disabled={disabled} onClick={() => onChange(toDecimalString(max, token.decimals))} className={cx("num rounded text-muted underline-offset-4 hover:text-fg hover:underline", widget && "min-w-0 truncate")}>
        {maxLabel}: {formatAmount(max, token.decimals)} {token.symbol}
      </button>
    ) : null;
  const input = (className: string) => (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      placeholder="0"
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-invalid={showError}
      aria-describedby={showError ? `${id}-error` : undefined}
      className={className}
    />
  );
  const error =
    showError && !parsed.ok ? (
      <p id={`${id}-error`} className={cx("text-danger", widget ? "mt-2 text-[0.8125rem]" : "mt-1.5 text-sm")}>
        {parseErrorMessage(parsed.error, token.decimals, token.symbol)}
      </p>
    ) : null;

  if (widget) {
    return (
      <div className={cx("rounded-[1.25rem] border bg-subtle px-4 pt-3.5 pb-4", showError ? "border-danger" : "border-transparent")}>
        <div className="flex items-center justify-between gap-3 text-[0.8125rem] text-muted">
          <label htmlFor={id} className="shrink-0">
            {label}
          </label>
          {maxButton}
        </div>
        <div className="mt-2 flex items-center gap-3">
          {input("amount-field num h-12 w-full min-w-0 text-[2.25rem] leading-none font-semibold tracking-[-0.04em]")}
          <TokenChip token={token} />
        </div>
        {error}
      </div>
    );
  }
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        {maxButton}
      </div>
      <div className={cx("mt-2 flex h-16 items-center gap-3 rounded-control border bg-bg px-4 focus-within:border-fg", showError ? "border-danger" : "border-line-strong")}>
        {input("num h-full w-full min-w-0 bg-transparent text-2xl font-semibold tracking-tight outline-none placeholder:text-faint")}
        <span className="shrink-0 text-sm font-medium text-muted">{token.symbol}</span>
      </div>
      {error}
    </div>
  );
}
