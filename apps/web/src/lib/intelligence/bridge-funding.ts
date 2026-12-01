/** A future authenticated same-origin adapter supplies one portfolio's read-only funding observation. */
export type FundingScope = { portfolioHash: string; chainId: number; account: string; settlementAsset: string };
export type BridgeStage = "identity-required" | "verification-pending" | "eligible" | "iban-issued" | "transfer-pending" | "stablecoin-settled" | "funded" | "support-required";
export const bridgeStages: Record<BridgeStage,string> = {
  "identity-required":"Identity verification required", "verification-pending":"Verification in review",
  eligible:"Eligible for bank funding", "iban-issued":"Virtual deposit IBAN issued",
  "transfer-pending":"Bank transfer pending", "stablecoin-settled":"Stablecoin settlement confirmed",
  funded:"Portfolio funding confirmed", "support-required":"Recovery or support required",
};
export type BridgeFunding = {state:"planned"|"unavailable"} | {
  state:"reported"; stage:BridgeStage; observedAt:string; ibanEnding:string|null; transactionHash:string|null;
};
export interface BridgeFundingReader {
  read(scope:FundingScope, signal:AbortSignal):Promise<BridgeFunding>;
}

const obj = (v:unknown): v is Record<string,unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const addr = (v:unknown): v is string => typeof v === "string" && /^0x[0-9a-f]{40}$/i.test(v);
const hash = (v:unknown): v is string => typeof v === "string" && /^0x[0-9a-f]{64}$/i.test(v);
const unavailable = ():BridgeFunding => ({state:"unavailable"});

/** Never forward customer identity, raw bank details, deposit instructions or support messages to the draft. */
export function readBridgeObservation(raw:unknown, scope:FundingScope):BridgeFunding {
  if (!obj(raw) || raw.schema !== "sentinel.bridge-funding/v1" || !hash(scope.portfolioHash) || !addr(scope.account) || !addr(scope.settlementAsset) ||
    !Number.isSafeInteger(scope.chainId) || scope.chainId <= 0 ||
    raw.portfolioHash !== scope.portfolioHash || raw.chainId !== scope.chainId || !addr(raw.account) || raw.account.toLowerCase() !== scope.account.toLowerCase() ||
    !addr(raw.settlementAsset) || raw.settlementAsset.toLowerCase() !== scope.settlementAsset.toLowerCase() ||
    typeof raw.observedAt !== "string" || !/^\d{4}-\d\d-\d\dT/.test(raw.observedAt) || !Number.isFinite(Date.parse(raw.observedAt)) ||
    typeof raw.stage !== "string" || !Object.hasOwn(bridgeStages,raw.stage)) return unavailable();
  const stage = raw.stage as BridgeStage;
  const ibanEnding = stage === "iban-issued" && typeof raw.ibanEnding === "string" && /^[A-Z0-9]{4}$/.test(raw.ibanEnding) ? raw.ibanEnding : null;
  if (stage === "iban-issued" && !ibanEnding) return unavailable();
  let transactionHash:string|null = null;
  if (stage === "funded" || stage === "stablecoin-settled") {
    const receipt = raw.receipt;
    if (!obj(receipt) || receipt.chainId !== scope.chainId || !hash(receipt.transactionHash) || receipt.status !== "success" ||
      !addr(receipt.asset) || receipt.asset.toLowerCase() !== scope.settlementAsset.toLowerCase() || typeof receipt.amountRaw !== "string" ||
      !/^[1-9][0-9]{0,77}$/.test(receipt.amountRaw) || !addr(receipt.recipient) ||
      (stage === "funded" && receipt.recipient.toLowerCase() !== scope.account.toLowerCase())) return unavailable();
    transactionHash = receipt.transactionHash;
  }
  return {state:"reported",stage,observedAt:raw.observedAt,ibanEnding,transactionHash};
}
