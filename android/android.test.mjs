import assert from "node:assert/strict";
import test from "node:test";
import config from "./config.json" with { type: "json" };
import { assetLinks } from "./app-links.ts";
import { projectSettings } from "./prepare.mjs";

test("local PWA assets materialize origin-correct settings for a distinct validation package", async () => {
  const { manifest, assets } = await projectSettings();
  assert.equal(manifest.packageId, config.packageId + ".validation");
  assert.equal(manifest.startUrl, "/portfolio");
  assert.equal(manifest.webManifestUrl, config.validationOrigin + "/manifest.webmanifest");
  assert.equal(assets.size, 3);
  assert.deepEqual(manifest.additionalTrustedOrigins, []);
  assert.equal(manifest.enableNotifications, false);
  assert.equal(manifest.fallbackType, "customtabs");
  assert.match(manifest.name, /validation/);
});

test("the configured origin and package propagate without accessing a release host", async () => {
  const { manifest } = await projectSettings({ SENTINEL_ANDROID_ORIGIN: "https://sentinel.example", SENTINEL_ANDROID_PACKAGE_ID: "finance.example.sentinel" });
  assert.equal(manifest.host, "sentinel.example");
  assert.equal(manifest.packageId, "finance.example.sentinel");
  assert.equal(manifest.fullScopeUrl, "https://sentinel.example/");
  await assert.rejects(projectSettings({ SENTINEL_ANDROID_ORIGIN: "http://example.test" }));
  await assert.rejects(projectSettings({ SENTINEL_ANDROID_ORIGIN: "https://example.test/?x=1" }));
  await assert.rejects(projectSettings({ SENTINEL_ANDROID_PACKAGE_ID: "wrong'id" }));
});

test("DAL publishes only configured release identities and strict SHA-256 certificates", () => {
  const origin = "https://sentinel.example";
  const request = origin + "/.well-known/assetlinks.json";
  const finger = Array.from({length:32}, (_,i)=>i.toString(16).padStart(2,"0")).join(":");
  assert.equal(assetLinks(request, undefined, finger), null);
  assert.equal(assetLinks(request, config.validationOrigin, finger), null);
  assert.equal(assetLinks(request, origin, ""), null);
  assert.equal(assetLinks(request, origin, finger + ",invalid"), null);
  assert.equal(assetLinks(request.replace("sentinel.example", "preview.example"), origin, finger), null);
  assert.equal(assetLinks(config.validationOrigin, config.validationOrigin, finger), null);
  assert.deepEqual(assetLinks(request, origin, finger + "," + finger), [{relation:["delegate_permission/common.handle_all_urls"],target:{namespace:"android_app",package_name:config.packageId,sha256_cert_fingerprints:[finger.toUpperCase()]}}]);
});
