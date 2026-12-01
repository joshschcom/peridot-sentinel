import assert from "node:assert/strict";
import test from "node:test";
import { addDraftAsset, DRAFT_STORAGE_KEY, DRAFT_STEP_KEY, emptyDraft, serialiseDraft } from "./plan.ts";
import { clearDeviceDraft, readDeviceDraft, readDeviceStep, saveDeviceDraft, saveDeviceStep } from "./device-draft.ts";

function device() {
  const map = new Map<string,string>();
  return { getItem: (key:string) => map.get(key) ?? null, setItem: (key:string,value:string) => {map.set(key,value);}, removeItem: (key:string) => {map.delete(key);} };
}
const testId = "xlayer-1952:mcol";
const mainId = "xlayer-196:usdc";

test("network switches preserve independent plans and steps and leave a prior draft recoverable", () => {
  const store = device();
  const legacy = addDraftAsset(emptyDraft("testnet","old"), testId);
  store.setItem(DRAFT_STORAGE_KEY, serialiseDraft(legacy));
  store.setItem(DRAFT_STEP_KEY, "4");
  assert.deepEqual(readDeviceDraft(store,"testnet"), legacy);
  assert.equal(readDeviceStep(store,"testnet"),"4");
  assert.equal(readDeviceDraft(store,"mainnet"),null);
  const main = addDraftAsset(emptyDraft("mainnet","invest"), mainId);
  saveDeviceDraft(store,main);
  saveDeviceStep(store,"mainnet","2");
  assert.deepEqual(readDeviceDraft(store,"mainnet"),main);
  assert.equal(readDeviceStep(store,"mainnet"),"2");
  clearDeviceDraft(store,"testnet");
  assert.equal(readDeviceDraft(store,"testnet"),null);
  assert.deepEqual(readDeviceDraft(store,"mainnet"),main);
  assert.equal(store.getItem(DRAFT_STORAGE_KEY),serialiseDraft(legacy));
});

test("legacy relabelled and imported plans cannot show a test asset in the investment view", () => {
  const store = device();
  const mixed = addDraftAsset(addDraftAsset(emptyDraft("mainnet","legacy"), testId), mainId);
  store.setItem(DRAFT_STORAGE_KEY,serialiseDraft(mixed));
  assert.deepEqual(readDeviceDraft(store,"mainnet")?.allocations.map(row=>row.assetId),[mainId]);
  assert.deepEqual(readDeviceDraft(store,"testnet")?.allocations,mixed.allocations);
  saveDeviceDraft(store,mixed);
  assert.deepEqual(readDeviceDraft(store,"mainnet")?.allocations.map(row=>row.assetId),[mainId]);
});
