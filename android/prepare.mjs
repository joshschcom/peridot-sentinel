import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import config from "./config.json" with { type: "json" };
import { androidPackage, httpsOrigin } from "./app-links.ts";

const directory = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(directory, "../apps/web/public");
const manifestPath = "/manifest.webmanifest";
const iconPath = "/icons/sentinel-512.png";
const maskablePath = "/icons/sentinel-maskable-512.png";

export async function projectSettings(env = {}) {
  const origin = httpsOrigin(env.SENTINEL_ANDROID_ORIGIN ?? config.validationOrigin);
  if (!origin) throw new Error("SENTINEL_ANDROID_ORIGIN must be an HTTPS origin without a path, credentials or query.");
  const validation = new URL(origin).hostname.endsWith(".invalid");
  const releaseId = androidPackage(env.SENTINEL_ANDROID_PACKAGE_ID);
  if (!releaseId) throw new Error("Invalid Android package ID.");
  const web = JSON.parse(await readFile(join(publicDir, manifestPath), "utf8"));
  if (web.start_url !== "/portfolio" || web.scope !== "/" || !["standalone", "fullscreen"].includes(web.display)) throw new Error("Unexpected PWA launch configuration.");
  const assets = new Map([[origin + manifestPath, { type: "application/manifest+json", filename: join(publicDir, manifestPath) }]]);
  for (const [path, purpose] of [[iconPath, "any"], [maskablePath, "maskable"]]) {
    const icon = web.icons.find((item) => item.src === path && item.sizes === "512x512" && item.type === "image/png" && item.purpose?.split(" ").includes(purpose));
    if (!icon) throw new Error("Missing required 512px PWA icon: " + path);
    const filename = join(publicDir, path);
    const bytes = await readFile(filename);
    if (bytes.length < 24 || !bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) || bytes.readUInt32BE(16) !== 512 || bytes.readUInt32BE(20) !== 512) throw new Error("Invalid PNG dimensions: " + path);
    assets.set(origin + path, { type: "image/png", filename });
  }
  const manifest = {
    packageId: validation ? releaseId + ".validation" : releaseId,
    host: new URL(origin).host,
    name: validation ? web.name + " (validation)" : web.name,
    launcherName: validation ? web.short_name + " Preview" : web.short_name,
    display: web.display,
    themeColor: "#FFFFFF", themeColorDark: "#0A0A0A",
    navigationColor: "#FFFFFF", navigationColorDark: "#0A0A0A",
    navigationDividerColor: "#FFFFFF", navigationDividerColorDark: "#0A0A0A",
    backgroundColor: web.background_color,
    enableNotifications: false, startUrl: web.start_url, scope: web.scope,
    fullScopeUrl: origin + web.scope, webManifestUrl: origin + manifestPath,
    iconUrl: origin + iconPath, maskableIconUrl: origin + maskablePath,
    splashScreenFadeOutDuration: 300, minSdkVersion: 24,
    appVersionCode: config.versionCode, appVersion: config.versionName,
    fallbackType: "customtabs", orientation: "default",
    enableSiteSettingsShortcut: false, fingerprints: [], additionalTrustedOrigins: [],
    // Bubblewrap records this location in its project settings. Generation and Gradle release builds do not load a key.
    signingKey: { path: "owner-supplied.keystore", alias: "sentinel" },
  };
  return { manifest, assets, validation };
}

export async function prepare(env = process.env) {
  const { manifest, assets, validation } = await projectSettings(env);
  const target = resolve(directory, "build", validation ? "validation" : "release");
  await mkdir(target, { recursive: true });
  const { TwaGenerator, TwaManifest, ConsoleLog, fetchUtils } = await import("@bubblewrap/core");
  const model = new TwaManifest(manifest);
  const problem = model.validate();
  if (problem) throw new Error(problem);
  const generator = new TwaGenerator();
  // Only serve the checked-in PWA files to Bubblewrap. Embedded asset URLs still name the intended HTTPS origin.
  const previous = fetchUtils.fetch;
  fetchUtils.fetch = async (input) => {
    const local = assets.get(String(input));
    if (!local) throw new Error("Unexpected generator asset request: " + input);
    return new Response(await readFile(local.filename), { headers: { "content-type": local.type } });
  };
  try {
    // Official regeneration removes obsolete generated Java/resource paths from this dedicated output directory.
    await generator.removeTwaProject(target);
    await generator.createTwaProject(target, model, new ConsoleLog("sentinel"));
    const activitySource = await readFile(join(directory, "launcher/LauncherActivity.java.template"), "utf8");
    const androidMain = join(target, "app/src/main");
    await writeFile(join(androidMain, "java", ...manifest.packageId.split("."), "LauncherActivity.java"),
      activitySource.replace("__PACKAGE__", manifest.packageId));
    const xmlPath = join(androidMain, "AndroidManifest.xml");
    const xml = await readFile(xmlPath, "utf8");
    const entry = '<activity android:name="LauncherActivity"';
    if (!xml.includes(entry)) throw new Error("Missing Bubblewrap launcher activity.");
    const visibility = `<queries>
        <intent><action android:name="android.support.customtabs.action.CustomTabsService" /></intent>
        <intent><action android:name="android.intent.action.VIEW" /><category android:name="android.intent.category.BROWSABLE" /><data android:scheme="http" /></intent>
    </queries>`;
    if (!xml.includes("<application")) throw new Error("Missing Bubblewrap application.");
    await writeFile(xmlPath, xml.replace("<application", visibility + "\n    <application").replace(entry, entry + '\n            android:theme="@android:style/Theme.Material.Light.NoActionBar"'));
    await writeFile(join(target, "twa-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  } finally { fetchUtils.fetch = previous; }
  console.log(`Generated ${manifest.packageId} for https://${manifest.host}${manifest.startUrl} at ${target}`);
  return target;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  prepare().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
