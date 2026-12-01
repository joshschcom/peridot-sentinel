import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "../apps/web/src/app/.well-known/assetlinks.json/route.ts";

test("the public DAL route is closed without release settings and emits JSON on the selected origin", async () => {
  const keys = ["SENTINEL_ANDROID_ORIGIN", "SENTINEL_ANDROID_CERT_SHA256", "SENTINEL_ANDROID_PACKAGE_ID"];
  const original = keys.map((key) => process.env[key]);
  try {
    for (const key of keys) delete process.env[key];
    const request = new Request("https://sentinel.example/.well-known/assetlinks.json");
    assert.equal(GET(request).status, 404);
    process.env.SENTINEL_ANDROID_ORIGIN = "https://sentinel.example";
    process.env.SENTINEL_ANDROID_CERT_SHA256 = Array.from({length: 32}, (_, i) => i.toString(16).padStart(2, "0")).join(":");
    const result = GET(request);
    assert.equal(result.status, 200);
    assert.match(result.headers.get("content-type"), /application\/json/);
    const [statement] = await result.json();
    assert.equal(statement.target.package_name, "finance.peridot.sentinel");
    assert.equal(statement.target.sha256_cert_fingerprints.length, 1);
    assert.equal(GET(new Request("https://preview.example/.well-known/assetlinks.json")).status, 404);
  } finally { keys.forEach((key, i) => { if (original[i] === undefined) delete process.env[key]; else process.env[key] = original[i]; }); }
});
