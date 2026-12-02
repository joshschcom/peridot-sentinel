import assert from "node:assert/strict";
import test from "node:test";
import { createPublicClient, custom } from "viem";
import { RAW_CONFIG } from "../../generated/config.ts";
import { AAVE_PILOT_VERIFIED, AAVE_RECEIPTS, PILOT_RECEIPTS, SPARK_PILOT_VERIFIED, SPARK_RECEIPTS, pilotReceiptLinks, readVenuePreview, recordedVenuePreview } from "./venue-preview.ts";

test("release snapshots keep block, asset units and Spark deposit size together", () => {
  assert.deepEqual(recordedVenuePreview("spark"), { blockNumber: 76931173n, amount: "99.349568", symbol: "spUSDC", label: "Shares per 100 USDC" });
  assert.equal(recordedVenuePreview("aave")?.amount, "3609960.534252");
  assert.equal(recordedVenuePreview("uniswap")?.amount, "82.164632");
});

test("recorded swaps and independent protection receipts require a verified chain-196 packet", () => {
  assert.equal(PILOT_RECEIPTS.length, 5);
  assert.match(PILOT_RECEIPTS[0]?.href ?? "", /xlayer\/tx\/0x[0-9a-f]{64}$/);
  assert.deepEqual(pilotReceiptLinks({ chainId: 1952, liveEvidence: { status: "executed-and-verified" } }), []);
  assert.deepEqual(pilotReceiptLinks(null), []);
});

test("Spark records the closed pilot deposit, partial redemption, both mined rejections and post-revoke rejection", () => {
  assert.equal(SPARK_PILOT_VERIFIED, true);
  assert.deepEqual(SPARK_RECEIPTS.map((receipt) => [receipt.id, receipt.blockNumber, receipt.amounts]), [
    ["boundedDeposit", 77358866, "1.00 USDC → 0.992993 spUSDC"],
    ["boundedRedeem", 77359004, "0.496496 spUSDC → 0.499999 USDC"],
    ["vaultPolicySlippageReject", 77359100, null],
    ["vaultExcessBudgetReject", 77359158, null],
    ["postRevokeOperatorReject", 77365728, null],
  ]);
  assert.equal(AAVE_PILOT_VERIFIED, true);
  assert.equal(AAVE_RECEIPTS.length, 4);
  assert.equal(pilotReceiptLinks(RAW_CONFIG.sparkPilot.json, "uniswap").length, 0);
  assert.equal(pilotReceiptLinks(RAW_CONFIG.mainnetPilot.json, "spark").length, 0);
  const manifest = RAW_CONFIG.sparkPilot.json as { writesEnabled: boolean };
  assert.equal(manifest.writesEnabled, false);
  assert.equal(pilotReceiptLinks({ ...manifest, status: "awaiting-founder-approval" }, "spark").length, 0);
  assert.equal(pilotReceiptLinks({ ...manifest, liveEvidence: { dualRpcVerified: false } }, "spark").length, 0);
});

test("every venue rejects a wrong network or changed runtime before requesting a financial read", async () => {
  for (const venue of ["uniswap", "spark", "aave"] as const) {
    for (const chain of ["0xc4", "0x7a0"]) {
      const rpc = createPublicClient({
        transport: custom({ async request({ method }) {
          if (method === "eth_chainId") return chain;
          if (method === "eth_blockNumber") return "0x10";
          if (method === "eth_getCode") return "0x60";
          throw new Error("Unexpected RPC method " + method);
        } }, { retryCount: 0 }),
      });
      await assert.rejects(readVenuePreview(rpc, venue), chain === "0xc4" ? /contract has changed/ : /X Layer mainnet/);
    }
  }
});
