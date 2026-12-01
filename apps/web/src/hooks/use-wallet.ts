"use client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { WRITE_CHAIN, WRITE_CHAIN_ID } from "@/lib/chains";
import { RUNTIME, services } from "@/services";
import { verifyDeployment } from "@/services/chain/client";
import type { ServiceName, WalletConnectorInfo, WalletState } from "@/services/types";
import { useOnline } from "./use-online";
import { useEnvironment } from "./use-environment";

const DISCONNECTED: WalletState = { status: "disconnected" };

export function useWallet(): WalletState {
  return useSyncExternalStore(services.wallet.subscribe, services.wallet.getState, () => DISCONNECTED);
}

export type WriteGate =
  | { allowed: true }
  | { allowed: false; reason: "mainnet-readonly" | "fixture" | "disconnected" | "connecting" | "wrong-network" | "unverified" | "offline"; message: string };

/** Chain id, bytecode at every manifest address and the template root, checked against the RPC. */
export function useDeploymentCheck() {
  const enabled = !RUNTIME.fixture || Object.values(RUNTIME.modes).some((mode) => mode.source === "chain");
  return useQuery({ queryKey: ["deployment-check"], queryFn: verifyDeployment, enabled, staleTime: 60_000, retry: false });
}

/**
 * Single source of truth for "may this screen send a transaction?".
 * Order matters: Mainnet read-only mode blocks writes unconditionally, then fixture mode, then connection, then network.
 * Only the target chain passes (testnet 1952 by default); mainnet 196 is always a wrong network for writes.
 */
export function useWriteGate(service: Exclude<ServiceName, "wallet">): WriteGate {
  const { isMainnet } = useEnvironment();
  const wallet = useWallet();
  const check = useDeploymentCheck();
  const mode = RUNTIME.modes[service];
  const online = useOnline();
  if (isMainnet) {
    return { allowed: false, reason: "mainnet-readonly", message: "Mainnet writes are disabled: X Layer Mainnet (196) is read-only here. Switch to Testnet (1952) for interactive flows." };
  }
  if (mode.source === "fixture") {
    return { allowed: false, reason: "fixture", message: "Writes are disabled: this screen shows example data, not a deployed contract." };
  }
  if (!online) return { allowed: false, reason: "offline", message: "Reconnect and review current data before continuing." };
  if (wallet.status === "connecting") return { allowed: false, reason: "connecting", message: "Connecting wallet…" };
  if (wallet.status !== "connected") return { allowed: false, reason: "disconnected", message: "Connect a wallet to continue." };
  if (wallet.chainId !== WRITE_CHAIN_ID) return { allowed: false, reason: "wrong-network", message: `Switch your wallet to ${WRITE_CHAIN.name} to continue.` };
  if (check.isPending) return { allowed: false, reason: "unverified", message: "Verifying the deployment…" };
  if (!check.data?.ok) return { allowed: false, reason: "unverified", message: `Writes are blocked: ${check.data && !check.data.ok ? check.data.reason : "the deployment could not be verified"}.` };
  return { allowed: true };
}

/** Announcements can arrive after the wallet sheet opens, even while the account state is unchanged. */
export function useWalletOptions(open: boolean) {
  const [connectors, setConnectors] = useState<WalletConnectorInfo[]>([]);
  useEffect(() => {
    if (!open) return;
    const update = () => setConnectors(services.wallet.listConnectors());
    const unsubscribe = services.wallet.subscribe(update);
    const events = ["pageshow", "focus", "ethereum#initialized", "eip6963:announceProvider"];
    for (const event of events) window.addEventListener(event, update);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    update();
    // Legacy mobile providers can inject silently after hydration.
    const timers = [350, 1_000, 2_500].map((delay) => window.setTimeout(update, delay));
    return () => {
      unsubscribe();
      timers.forEach(window.clearTimeout);
      for (const event of events) window.removeEventListener(event, update);
    };
  }, [open]);
  return connectors;
}
