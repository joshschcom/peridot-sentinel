"use client";
import { NetworkIcon } from "@/components/marks";
import { cx } from "@/components/ui/core";
import { useEnvironment } from "@/hooks/use-environment";
import { IS_PRIVATE_FORK, TARGET_KIND, TARGET_LABEL_SHORT } from "@/lib/chains";

const testnetName = TARGET_KIND === "local" || IS_PRIVATE_FORK ? TARGET_LABEL_SHORT : "Testnet";
const testnetChain = TARGET_KIND === "local" ? 31337 : 1952;

export function EnvironmentSwitcher({ compact = false }: { compact?: boolean }) {
  const { env, setEnv } = useEnvironment();
  const testnet = env === "testnet";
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
  const { env } = useEnvironment();
  return env === "testnet" ? <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted"><span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />{testnetName}</span> : null;
}
