"use client";
import { type ReactNode, Suspense, createContext, useCallback, useContext, useEffect, useState } from "react";
import { LOCKED_ENVIRONMENT } from "@/lib/environment";
import { type AppEnvironment, DEFAULT_ENVIRONMENT, ENVIRONMENT_STORAGE_KEY, browserNetwork, parseAppEnvironment } from "@/lib/network-selection";
import { readDeviceStep } from "@/lib/portfolio/device-draft";
import { useSearchParams } from "next/navigation";

interface EnvironmentContextValue {
  env: AppEnvironment;
  isMainnet: boolean;
  locked: boolean;
  setEnv: (next: AppEnvironment) => void;
}

const INITIAL_ENV: AppEnvironment = LOCKED_ENVIRONMENT ?? DEFAULT_ENVIRONMENT;

const EnvironmentContext = createContext<EnvironmentContextValue>({
  env: INITIAL_ENV,
  isMainnet: INITIAL_ENV === "mainnet",
  locked: LOCKED_ENVIRONMENT !== null,
  setEnv: () => {},
});

const stored = () => window.localStorage.getItem(ENVIRONMENT_STORAGE_KEY);
const persist = (value: AppEnvironment) => window.localStorage.setItem(ENVIRONMENT_STORAGE_KEY, value);

function SyncEnvironment({ select }: { select: (value: AppEnvironment) => void }) {
  const params = useSearchParams();
  const fromUrl = parseAppEnvironment(params.get("env"));
  useEffect(() => {
    if (LOCKED_ENVIRONMENT) {
      select(LOCKED_ENVIRONMENT);
      return;
    }
    if (fromUrl) browserNetwork.select(fromUrl, persist);
    select(browserNetwork.read(fromUrl, stored));
  }, [fromUrl, select]);
  return null;
}

export function EnvironmentProvider({ children }: { children: ReactNode }) {
  const [env, setEnvState] = useState<AppEnvironment>(INITIAL_ENV);

  const setEnv = useCallback((next: AppEnvironment) => {
    if (LOCKED_ENVIRONMENT) return;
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
      // Next's patched History API publishes the new search parameters for app navigation.
      // Passing its internal history state here bypasses that publication.
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // Ignore history errors in restricted frames.
    }
  }, []);

  return (
    <EnvironmentContext.Provider value={{ env, isMainnet: env === "mainnet", locked: LOCKED_ENVIRONMENT !== null, setEnv }}>
      <Suspense fallback={null}>
        <SyncEnvironment select={setEnvState} />
      </Suspense>
      {children}
    </EnvironmentContext.Provider>
  );
}

export function useEnvironment(): EnvironmentContextValue {
  return useContext(EnvironmentContext);
}
