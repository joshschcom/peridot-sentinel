"use client";
import { type ReactNode, Suspense, createContext, useCallback, useContext, useEffect, useState } from "react";
import { type AppEnvironment, DEFAULT_ENVIRONMENT, ENVIRONMENT_STORAGE_KEY, browserNetwork, parseAppEnvironment } from "@/lib/network-selection";

import { readDeviceStep } from "@/lib/portfolio/device-draft";
import { useSearchParams } from "next/navigation";

interface EnvironmentContextValue {
  env: AppEnvironment;
  isMainnet: boolean;
  setEnv: (next: AppEnvironment) => void;
}

const EnvironmentContext = createContext<EnvironmentContextValue>({
  env: DEFAULT_ENVIRONMENT,
  isMainnet: DEFAULT_ENVIRONMENT === "mainnet",
  setEnv: () => {},
});

const stored = () => window.localStorage.getItem(ENVIRONMENT_STORAGE_KEY);
const persist = (value: AppEnvironment) => window.localStorage.setItem(ENVIRONMENT_STORAGE_KEY, value);

function SyncEnvironment({ select }: { select: (value: AppEnvironment) => void }) {
  const params = useSearchParams();
  const fromUrl = parseAppEnvironment(params.get("env"));
  useEffect(() => {
    if (fromUrl) browserNetwork.select(fromUrl, persist);
    select(browserNetwork.read(fromUrl, stored));
  }, [fromUrl, select]);
  return null;
}

export function EnvironmentProvider({ children }: { children: ReactNode }) {
  const [env, setEnvState] = useState<AppEnvironment>(DEFAULT_ENVIRONMENT);

  const setEnv = useCallback((next: AppEnvironment) => {
    setEnvState(next);
    browserNetwork.select(next, persist);
    try {
      const url = new URL(window.location.href);
      if (url.pathname === "/portfolio/create") {
        let savedStep: string | null = null;
        try { savedStep = readDeviceStep(window.localStorage, next); } catch { /* start at Assets */ }
        url.searchParams.set("step", savedStep && /^[1-7]$/.test(savedStep) ? savedStep : "1");
      }
      url.searchParams.set("env", next);
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // Ignore history errors in restricted frames.
    }
  }, []);

  return <EnvironmentContext.Provider value={{ env, isMainnet: env === "mainnet", setEnv }}><Suspense fallback={null}><SyncEnvironment select={setEnvState} /></Suspense>{children}</EnvironmentContext.Provider>;
}

export function useEnvironment(): EnvironmentContextValue {
  return useContext(EnvironmentContext);
}
