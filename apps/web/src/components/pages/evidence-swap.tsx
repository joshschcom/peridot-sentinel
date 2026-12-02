"use client";
/**
 * The testnet swap record on /evidence. It holds testnet reads and mock balances, so it follows the same rule as
 * every other testnet surface: in the Mainnet view it is replaced by a note and a way back to Testnet.
 */
import { SwitchToTestnetButton } from "@/components/shell/environment-switcher";
import { useEnvironment } from "@/hooks/use-environment";
import { V2Evidence } from "./v2-evidence";

export function EvidenceSwap() {
  const { isMainnet } = useEnvironment();
  if (isMainnet) {
    return (
      <div className="flex flex-col gap-4 border-y border-line py-4 text-sm sm:flex-row sm:items-center sm:justify-between" data-testid="evidence-swap-mainnet" data-env="mainnet">
        <p className="max-w-2xl text-muted">These records are testnet reads with mock balances, so they are hidden in the Mainnet view. Mock values are never shown next to mainnet data.</p>
        <SwitchToTestnetButton size="sm" variant="secondary" className="shrink-0 self-start sm:self-auto">
          Switch to Testnet (1952)
        </SwitchToTestnetButton>
      </div>
    );
  }
  return <V2Evidence />;
}
