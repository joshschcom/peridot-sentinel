"use client";
/**
 * Prominent Network & Environment Selector (X Layer Mainnet 196 vs X Layer Testnet 1952).
 *
 * Keeps the active environment unmistakable on every screen (desktop header and phone sub-bar)
 * without risking horizontal overflow at 360px or 390px.
 */
import { cx } from "@/components/ui/core";
import { useEnvironment } from "@/hooks/use-environment";
import { IS_PRIVATE_FORK, TARGET_KIND, TARGET_LABEL, TARGET_LABEL_SHORT } from "@/lib/chains";

const TESTNET_DESKTOP = TARGET_KIND === "local" ? `${TARGET_LABEL} · 31337` : IS_PRIVATE_FORK ? `${TARGET_LABEL}` : "X Layer Testnet · 1952";
const TESTNET_COMPACT = TARGET_KIND === "local" ? `${TARGET_LABEL_SHORT} · 31337` : IS_PRIVATE_FORK ? `${TARGET_LABEL_SHORT} · 1952` : "Testnet · 1952";

/**
 * `compact` is the full-width two-column control of the phone header. `labels="short"` keeps the inline control and
 * uses the short network names, for a top bar that also carries the navigation.
 */
export function EnvironmentSwitcher({ compact = false, labels = compact ? "short" : "long", className }: { compact?: boolean; labels?: "short" | "long"; className?: string }) {
  const short = labels === "short";
  const { env, setEnv } = useEnvironment();
  const item = (active: boolean) =>
    cx(
      "inline-flex items-center justify-center gap-1.5 rounded-full font-medium whitespace-nowrap",
      compact ? "h-8 px-2.5 text-xs" : "h-8 px-3.5 text-xs",
      active ? "bg-inverse text-on-inverse" : "text-muted hover:text-fg",
    );

  return (
    <div
      role="group"
      aria-label="Network environment"
      data-testid={compact ? "env-switcher-mobile" : "env-switcher"}
      data-env={env}
      className={cx("items-center rounded-full border border-line bg-subtle p-0.5", compact ? "grid w-full grid-cols-2" : "inline-flex", className)}
    >
      <button type="button" aria-pressed={env === "mainnet"} onClick={() => setEnv("mainnet")} className={item(env === "mainnet")} data-testid="env-option-mainnet">
        <span className="size-1.5 shrink-0 rounded-full bg-success" aria-hidden="true" />
        <span className="truncate">{short ? "Mainnet · 196" : "X Layer Mainnet · 196"}</span>
      </button>
      <button type="button" aria-pressed={env === "testnet"} onClick={() => setEnv("testnet")} className={item(env === "testnet")} data-testid="env-option-testnet">
        <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />
        <span className="truncate">{short ? TESTNET_COMPACT : TESTNET_DESKTOP}</span>
      </button>
    </div>
  );
}
