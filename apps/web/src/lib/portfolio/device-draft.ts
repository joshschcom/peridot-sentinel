import { PORTFOLIO_CAPABILITIES } from "../../../../../packages/strategy-sdk/portfolio.ts";
import { DRAFT_STEP_KEY, DRAFT_STORAGE_KEY, readDraft, serialiseDraft, type EnvironmentKey, type PortfolioDraft } from "./plan.ts";

type DeviceStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const all = PORTFOLIO_CAPABILITIES.assets;
const known = all.map(asset => asset.id);
const mainnetAssets = all.filter(asset => asset.chainId !== 1952 && asset.assetClass !== "testnet-mock").map(asset => asset.id);
const draftKey = (env: EnvironmentKey) => `${DRAFT_STORAGE_KEY}:${env}`;
const stepKey = (env: EnvironmentKey) => `${DRAFT_STEP_KEY}:${env}`;

export function readDeviceDraft(storage: DeviceStorage, env: EnvironmentKey): PortfolioDraft | null {
  const scoped = storage.getItem(draftKey(env));
  const text = scoped ?? storage.getItem(DRAFT_STORAGE_KEY);
  if (!text) return null;
  const draft = readDraft(text, known);
  if (!draft) return null;
  if (draft.environment !== env) {
    // Older versions relabelled the same draft when the user switched networks.
    // Recover that complete allocation on testnet while leaving the original record intact.
    if (scoped !== null || env !== "testnet" || !draft.allocations.some(row => !mainnetAssets.includes(row.assetId))) return null;
    return { ...draft, environment: env };
  }
  return env === "mainnet" ? readDraft(text, mainnetAssets) : draft;
}

export function readDeviceStep(storage: DeviceStorage, env: EnvironmentKey): string | null {
  const scoped = storage.getItem(stepKey(env));
  if (scoped !== null) return scoped;
  if (storage.getItem(draftKey(env)) !== null) return null;
  return readDeviceDraft(storage, env) ? storage.getItem(DRAFT_STEP_KEY) : null;
}
export function saveDeviceDraft(storage: DeviceStorage, draft: PortfolioDraft) {
  storage.setItem(draftKey(draft.environment), serialiseDraft(draft));
}
export function saveDeviceStep(storage: DeviceStorage, env: EnvironmentKey, step: string) {
  storage.setItem(stepKey(env), step);
}
export function clearDeviceDraft(storage: DeviceStorage, env: EnvironmentKey) {
  // A cleared environment must not restore its legacy draft again.
  storage.setItem(draftKey(env), "");
  storage.removeItem(stepKey(env));
}
