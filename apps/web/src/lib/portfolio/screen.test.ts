import assert from "node:assert/strict";
import { test } from "node:test";
import { newAlpha, ALPHA_ASSETS } from "./alpha.ts";
import { researchScreen } from "./screen.ts";
const usdc = ALPHA_ASSETS.find((asset) => asset.id === "xlayer-196:usdc")!;
const plan = {...newAlpha(),allowedAssetIds:[usdc.id],allowedChainIds:[196],maxHolderConcentrationBps:1000};
const item = { id:"x",symbol:"USDC",chain:"196" as const,address:usdc.address!,priceUsd:null,liquidityUsd:"1000000000",volumeUsd:null,holders:null,providerAt:null,priorReceivedAt:null,priorVolumeUsd:null,priorLiquidityUsd:null,changePct:null,
  firstTradeAt:"2025-01-01T00:00:00Z",top10HoldPct:"10.000",risk:"unknown" as const,riskFlags:[] };
const now = "2026-01-01T00:00:00Z";
test("screens exact token identities, confidence gaps and fractional concentration boundaries", () => {
  assert.equal(researchScreen(plan,item,"trending",now).status,"Matches observed research limits");
  assert.equal(researchScreen(plan,{...item,address:"0x"+"1".repeat(40)},"trending",now).status,"Outside saved limits");
  assert.equal(researchScreen(plan,{...item,top10HoldPct:"10.00000000000001"},"trending",now).status,"Outside saved limits");
  assert.equal(researchScreen(plan,{...item,top10HoldPct:null},"trending",now).status,"Insufficient research data");
  assert.equal(researchScreen(plan,{...item,firstTradeAt:null},"trending",now).status,"Insufficient research data");
  assert.equal(researchScreen(plan,item,"launches",now).status,"Outside saved limits");
});
