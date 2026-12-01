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
