import { DEFAULT_ENVIRONMENT, LOCKED_ENVIRONMENT, type AppEnvironment } from "./environment.ts";
import { TAPEOUT } from "./tapeout.ts";

export interface BuildInfo {
  schema: "peridot.build/v1";
  commitSha: string;
  shortSha: string;
  environment: AppEnvironment;
  lockedEnvironment: AppEnvironment | null;
  chainId: 196 | 1952;
  writesEnabled: false;
  tapeoutCircuitsPublished: number;
  builtAt: string;
}

const SHA_PATTERN = /^[0-9a-f]{7,40}$/i;

export function getBuildInfo(env: Record<string, string | undefined> = process.env): BuildInfo {
  const candidate =
    env.VERCEL_GIT_COMMIT_SHA?.trim() ||
    env.NEXT_PUBLIC_PERIDOT_GIT_SHA?.trim() ||
    env.GIT_COMMIT_SHA?.trim() ||
    "";
  const commitSha = SHA_PATTERN.test(candidate) ? candidate : "unknown";
  const shortSha = commitSha === "unknown" ? "unknown" : commitSha.slice(0, 7);
  const environment = LOCKED_ENVIRONMENT ?? DEFAULT_ENVIRONMENT;
  const chainId = environment === "mainnet" ? 196 : 1952;
  const tapeoutCircuitsPublished =
    TAPEOUT.status === "ok"
      ? TAPEOUT.value.circuits.filter((circuit) => circuit.publication.state === "published").length
      : 0;
  const builtAt = env.NEXT_PUBLIC_PERIDOT_BUILT_AT?.trim() || "unknown";
  return {
    schema: "peridot.build/v1",
    commitSha,
    shortSha,
    environment,
    lockedEnvironment: LOCKED_ENVIRONMENT,
    chainId,
    writesEnabled: false,
    tapeoutCircuitsPublished,
    builtAt,
  };
}
