import assert from "node:assert/strict";
import test from "node:test";
import { getBuildInfo } from "./build-info.ts";

test("getBuildInfo returns peridot.build/v1 metadata with consistent SHA and 5 published TapeOut circuits", () => {
  const sha = "f9ea9091234567890abcdef1234567890abcdef1";
  const info = getBuildInfo({
    VERCEL_GIT_COMMIT_SHA: sha,
    NEXT_PUBLIC_PERIDOT_BUILT_AT: "2026-12-02T10:30:00.000Z",
  });
  assert.equal(info.schema, "peridot.build/v1");
  assert.equal(info.commitSha, sha);
  assert.equal(info.shortSha, "f9ea909");
  assert.equal(info.writesEnabled, false);
  assert.equal(info.tapeoutCircuitsPublished, 5);
  assert.equal(info.builtAt, "2026-12-02T10:30:00.000Z");

  const fallback = getBuildInfo({});
  assert.equal(fallback.commitSha, "unknown");
  assert.equal(fallback.shortSha, "unknown");
});
