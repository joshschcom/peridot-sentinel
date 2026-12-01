export type AppEnvironment = "mainnet" | "testnet";
export const ENVIRONMENT_STORAGE_KEY = "peridot-env";

export function parseAppEnvironment(value: string | null | undefined): AppEnvironment | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === "mainnet" || normalized === "196") return "mainnet";
  if (normalized === "testnet" || normalized === "1952") return "testnet";
  return null;
}

/** Used by both prerender and hydration. Existing demo builds default to testnet. */
export const DEFAULT_ENVIRONMENT: AppEnvironment = parseAppEnvironment(process.env.NEXT_PUBLIC_SENTINEL_ENVIRONMENT) ?? "testnet";

export function resolveInitialEnvironment(url: string | null | undefined, stored: string | null | undefined, deployment = DEFAULT_ENVIRONMENT): AppEnvironment {
  return parseAppEnvironment(url) ?? parseAppEnvironment(stored) ?? deployment;
}

/** Shared by the UI and wallet connector when a browser blocks persistent storage. */
export function createNetworkPreference() {
  let selected: AppEnvironment | null = null;
  return {
    read(query: string | null, getStored: () => string | null): AppEnvironment {
      const explicit = parseAppEnvironment(query);
      if (explicit) return explicit;
      if (selected) return selected;
      try { return resolveInitialEnvironment(null, getStored()); } catch { return DEFAULT_ENVIRONMENT; }
    },
    select(value: AppEnvironment, persist: (env: AppEnvironment) => void) {
      selected = value;
      try { persist(value); } catch { /* retain the selection for this visit */ }
    },
  };
}

export const browserNetwork = createNetworkPreference();
