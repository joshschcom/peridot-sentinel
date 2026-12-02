"use client";
import type { ReactNode } from "react";
import { NetworkIcon } from "@/components/marks";
import { Button, buttonClass, cx } from "@/components/ui/core";
import { IconArrowUpRight } from "@/components/ui/icons";
import { useEnvironment } from "@/hooks/use-environment";
import { IS_PRIVATE_FORK, TARGET_KIND, TARGET_LABEL_SHORT } from "@/lib/chains";
import { TESTNET_APP_URL } from "@/lib/environment";

const testnetName = TARGET_KIND === "local" || IS_PRIVATE_FORK ? TARGET_LABEL_SHORT : "Testnet";
const testnetChain = TARGET_KIND === "local" ? 31337 : 1952;

export function EnvironmentSwitcher({ compact = false }: { compact?: boolean }) {
  const { env, locked, setEnv } = useEnvironment();
  const testnet = env === "testnet";
  if (locked) {
    return (
      <span
        className={cx(
          "inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line text-xs font-medium text-muted",
          compact ? "min-h-6 px-2" : "min-h-8 px-2.5",
        )}
        data-testid={compact ? "env-switcher-mobile" : "env-switcher"}
        data-env={env}
        data-locked="true"
        title={testnet ? `${testnetName} (${testnetChain})` : "X Layer Mainnet (196) · Read-only"}
      >
        <NetworkIcon chainId={testnet ? testnetChain : 196} size={compact ? 14 : 18} />
        <span>{testnet ? testnetName : "Mainnet"}{compact ? "" : ` · ${testnet ? testnetChain : 196}`}</span>
      </span>
    );
  }
  return (
    <label className={cx("relative inline-flex shrink-0 items-center gap-1.5 rounded-full text-xs font-medium text-muted focus-within:ring-2", compact ? "min-h-6" : "min-h-9 px-2")} data-testid={compact ? "env-switcher-mobile" : "env-switcher"} data-env={env}>
      <NetworkIcon chainId={testnet ? testnetChain : 196} size={compact ? 14 : 18} />
      <span aria-hidden="true">{testnet ? testnetName : "Mainnet"}{compact ? "" : ` · ${testnet ? testnetChain : 196}`}</span>
      <svg width="8" height="6" viewBox="0 0 8 6" fill="none" aria-hidden="true"><path d="m1 1 3 3 3-3" stroke="currentColor" strokeLinecap="round" /></svg>
      <select aria-label="Network environment" value={env} onChange={(event) => setEnv(event.target.value === "mainnet" ? "mainnet" : "testnet")} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
        <option value="mainnet">X Layer Mainnet · 196</option>
        <option value="testnet">{testnetName} · {testnetChain}</option>
      </select>
    </label>
  );
}

export function LandingNetworkLabel() {
  const { env, locked } = useEnvironment();
  if (env === "testnet") {
    return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted"><span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />{testnetName}</span>;
  }
  if (locked) {
    return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted"><span className="size-1.5 rounded-full bg-success" aria-hidden="true" />Mainnet · 196</span>;
  }
  return null;
}

export function SwitchToTestnetButton({
  children,
  lockedLabel,
  variant = "secondary",
  size = "md",
  className,
  testId,
}: {
  children: ReactNode;
  lockedLabel?: ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  className?: string;
  testId?: string;
}) {
  const { locked, setEnv } = useEnvironment();
  if (locked) {
    return (
      <a
        href={TESTNET_APP_URL}
        target="_blank"
        rel="noreferrer"
        className={buttonClass(variant, size, className)}
        data-testid={testId}
      >
        {lockedLabel ?? "Open Testnet (1952)"} <IconArrowUpRight size={14} />
      </a>
    );
  }
  return (
    <Button variant={variant} size={size} className={className} onClick={() => setEnv("testnet")} data-testid={testId}>
      {children}
    </Button>
  );
}
