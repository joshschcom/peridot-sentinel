"use client";
/**
 * Client-side environment context: lets users and judges switch seamlessly between
 *   - "testnet" (default): X Layer Testnet (1952) interactive lending, swaps, strategies, Studio, Connect
 *   - "mainnet": X Layer Mainnet (196) read-only OKX portfolio, TapeOut native circuit evaluator, and pilot availability
 *
 * Syncs with `?env=mainnet` / `?env=testnet` on mount/navigation and persists explicit user selections in
 * `localStorage["peridot-env"]`. SSR always renders `"testnet"` initially so prerendering stays deterministic
 * and hydration never diverges before mount.
 */
import { type ReactNode, createContext, useCallback, useContext, useEffect, useState } from "react";
import { type AppEnvironment, DEFAULT_ENVIRONMENT, ENVIRONMENT_STORAGE_KEY, LOCKED_ENVIRONMENT, parseAppEnvironment, resolveInitialEnvironment } from "@/lib/environment";

interface EnvironmentContextValue {
  env: AppEnvironment;
  isMainnet: boolean;
  locked: boolean;
  setEnv: (next: AppEnvironment) => void;
}

const EnvironmentContext = createContext<EnvironmentContextValue>({
  env: DEFAULT_ENVIRONMENT,
  isMainnet: DEFAULT_ENVIRONMENT === "mainnet",
  locked: LOCKED_ENVIRONMENT !== null,
  setEnv: () => {},
});

function readStoredEnvironment(): string | null {
  try {
    return window.localStorage.getItem(ENVIRONMENT_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredEnvironment(value: AppEnvironment): void {
  try {
    window.localStorage.setItem(ENVIRONMENT_STORAGE_KEY, value);
  } catch {
    // Storage may be blocked in restricted browser contexts; in-memory state still works.
  }
}

export function EnvironmentProvider({ children }: { children: ReactNode }) {
  const [env, setEnvState] = useState<AppEnvironment>(DEFAULT_ENVIRONMENT);

  useEffect(() => {
    if (LOCKED_ENVIRONMENT) {
      setEnvState(LOCKED_ENVIRONMENT);
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const fromUrl = parseAppEnvironment(params.get("env"));
    const resolved = resolveInitialEnvironment(fromUrl, readStoredEnvironment());
    setEnvState(resolved);
    if (fromUrl) writeStoredEnvironment(fromUrl);
  }, []);

  const setEnv = useCallback((next: AppEnvironment) => {
    if (LOCKED_ENVIRONMENT) return;
    setEnvState(next);
    writeStoredEnvironment(next);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("env")) {
        url.searchParams.set("env", next);
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      // Ignore history errors in restricted frames.
    }
  }, []);

  return <EnvironmentContext.Provider value={{ env, isMainnet: env === "mainnet", locked: LOCKED_ENVIRONMENT !== null, setEnv }}>{children}</EnvironmentContext.Provider>;
}

export function useEnvironment(): EnvironmentContextValue {
  return useContext(EnvironmentContext);
}
