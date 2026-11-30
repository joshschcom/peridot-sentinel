import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import {
  CHAIN_ID,
  loadAllowlistedPairs,
  OWNER,
  parseAllowlist,
  parseCampaignManifest,
  selectDuePairs,
  SHARED_PAIRS,
  validateChainId,
} from "./refresh.mjs";

const REPO_ROOT = resolve(new URL("../..", import.meta.url).pathname);
const JUDGE01_MANIFEST_PATH = resolve(REPO_ROOT, "deployments/session7/1952/judge-01/manifest.json");
const judge01Manifest = JSON.parse(readFileSync(JUDGE01_MANIFEST_PATH, "utf8"));

test("validateChainId strictly permits X Layer testnet 1952 only", () => {
  assert.doesNotThrow(() => validateChainId(1952));
  for (const bad of [196, 1, 31337, 0, "196"]) {
    assert.throws(() => validateChainId(bad), /only X Layer testnet \(1952\)/);
  }
  assert.equal(CHAIN_ID, 1952);
});

test("parseCampaignManifest loads active judge-01 private oracle pairs and skips once expired", () => {
  const beforeExpiry = BigInt(judge01Manifest.grants.swap.expiry) - 60n;
  const active = parseCampaignManifest(judge01Manifest, { nowSeconds: beforeExpiry });
  assert.equal(active.skippedExpired, false);
  assert.equal(active.campaign, "judge-01");
  assert.equal(active.pairs.length, 2);
  assert.equal(active.pairs[0].name, "jWOKB (judge-01)");
  assert.equal(active.pairs[1].name, "jUSDC (judge-01)");
  assert.equal(active.pairs[0].oracle, judge01Manifest.contracts.mockOracle);

  // At or after expiry (Dec 3 16:50:32 UTC), expiry guard skips expired campaign by default
  const afterExpiry = BigInt(judge01Manifest.grants.swap.expiry);
  const expired = parseCampaignManifest(judge01Manifest, { nowSeconds: afterExpiry });
  assert.equal(expired.skippedExpired, true);
  assert.equal(expired.pairs.length, 0);

  // Explicit --include-expired override still allows inspection
  const overridden = parseCampaignManifest(judge01Manifest, { nowSeconds: afterExpiry, includeExpired: true });
  assert.equal(overridden.skippedExpired, false);
  assert.equal(overridden.pairs.length, 2);
});

test("parseCampaignManifest rejects non-1952 chain, wrong deployer, or malformed addresses", () => {
  const mainnetBad = { ...structuredClone(judge01Manifest), chainId: 196 };
  assert.throws(() => parseCampaignManifest(mainnetBad), /1952/);

  const wrongOwner = { ...structuredClone(judge01Manifest), deployer: "0x0000000000000000000000000000000000000001" };
  assert.throws(() => parseCampaignManifest(wrongOwner), /pinned oracle owner/);

  const badSlug = { ...structuredClone(judge01Manifest), campaign: "../etc/passwd" };
  assert.throws(() => parseCampaignManifest(badSlug), /campaign slug/);

  const badOracle = structuredClone(judge01Manifest);
  badOracle.contracts.mockOracle = "not-an-address";
  assert.throws(() => parseCampaignManifest(badOracle), /invalid EVM address/);
});

test("loadAllowlistedPairs combines shared feeds, active campaign manifest, and explicit allowlist with deduplication", () => {
  const dir = mkdtempSync(join(tmpdir(), "price-refresher-test-"));
  try {
    const allowlistPath = join(dir, "allowlist.json");
    writeFileSync(
      allowlistPath,
      JSON.stringify({
        chainId: 1952,
        pairs: [
          // Duplicate of shared mWOKB (should be deduplicated)
          { name: "dup mWOKB", oracle: SHARED_PAIRS[0].oracle.toLowerCase(), asset: SHARED_PAIRS[0].asset.toLowerCase() },
          // Active extra pair
          { name: "extra feed", oracle: OWNER, asset: "0x0000000000000000000000000000000000000002", expiresAt: 1900000000 },
          // Expired extra pair (should be skipped)
          { name: "old feed", oracle: OWNER, asset: "0x0000000000000000000000000000000000000003", expiresAt: 1700000000 },
        ],
      }),
    );

    const beforeJudge01Expiry = BigInt(judge01Manifest.grants.swap.expiry) - 3600n;
    const loaded = loadAllowlistedPairs({
      campaignPaths: [JUDGE01_MANIFEST_PATH],
      allowlistPath,
      nowSeconds: beforeJudge01Expiry,
    });
    // 4 shared + 2 judge-01 + 1 active extra (dup removed, expired skipped) = 7
    assert.equal(loaded.pairs.length, 7);
    assert.equal(loaded.skipped.length, 1);
    assert.equal(loaded.skipped[0].name, "old feed");

    // Non-1952 allowlist is rejected
    assert.throws(() => parseAllowlist({ chainId: 196, pairs: [] }), /1952/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("selectDuePairs triggers only at or above threshold and refuses zero prices", () => {
  const due = selectDuePairs(
    [
      { name: "fresh", price: 100n, age: 1000n },
      { name: "due", price: 200n, age: 43200n },
    ],
    43200n,
  );
  assert.deepEqual(due.map((p) => p.name), ["due"]);
  assert.throws(() => selectDuePairs([{ name: "zero", price: 0n, age: 50000n }], 43200n), /no price on chain/);
});
