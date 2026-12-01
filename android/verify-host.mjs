import { assetLinks } from "./app-links.ts";
import { projectSettings } from "./prepare.mjs";

const { manifest, validation } = await projectSettings(process.env);
if (!process.env.SENTINEL_ANDROID_ORIGIN || validation) throw new Error("Specify the approved HTTPS release origin.");
const origin = new URL(manifest.fullScopeUrl).origin;
const dalPath = "/.well-known/assetlinks.json";
const expected = assetLinks(origin + dalPath, origin, process.env.SENTINEL_ANDROID_CERT_SHA256, manifest.packageId);
if (!expected) throw new Error("Supply the confirmed Android app-signing certificate fingerprint(s).");

async function get(path, media) {
  const response = await fetch(origin + path, { redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (response.status !== 200 || !media.test(response.headers.get("content-type") ?? "")) throw new Error(`${path} returned ${response.status} with ${response.headers.get("content-type")}.`);
  return response;
}
const pwa = await (await get("/manifest.webmanifest", /^application\/(?:manifest\+json|json)\b/i)).json();
if (pwa.start_url !== manifest.startUrl || pwa.scope !== "/") throw new Error("The hosted PWA launch route or scope differs.");
for (const url of [manifest.iconUrl, manifest.maskableIconUrl]) {
  const path = new URL(url).pathname;
  if (!pwa.icons?.some((icon) => new URL(icon.src, manifest.webManifestUrl).href === url && icon.sizes === "512x512")) throw new Error("Missing manifest icon: " + path);
  const bytes = Buffer.from(await (await get(path, /^image\/png\b/i)).arrayBuffer());
  if (bytes.length < 24 || bytes.toString("hex", 0, 8) !== "89504e470d0a1a0a" || bytes.readUInt32BE(16) !== 512 || bytes.readUInt32BE(20) !== 512) throw new Error("Wrong PNG file: " + path);
}
const statements = await (await get(dalPath, /^application\/json\b/i)).json();
const matches = Array.isArray(statements) && statements.some((row) =>
  row.target?.namespace === "android_app" && row.target.package_name === manifest.packageId &&
  row.relation?.includes("delegate_permission/common.handle_all_urls") &&
  expected[0].target.sha256_cert_fingerprints.every((fingerprint) => row.target.sha256_cert_fingerprints?.includes(fingerprint)));
if (!matches) throw new Error("The host does not delegate to the configured certificate and package.");
console.log(`Verified launch route, manifest, two icons and Digital Asset Links on ${origin} for ${manifest.packageId}.`);
