import config from "./config.json" with { type: "json" };

export function httpsOrigin(value: string | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    return url.origin;
  } catch { return null; }
}

export function androidPackage(value: string | undefined) {
  const name = value ?? config.packageId;
  return /^(?:[a-z][a-z0-9_]*\.)+[a-z][a-z0-9_]*$/.test(name) ? name : null;
}

export function assetLinks(requestUrl: string, deployedOrigin: string | undefined, certificateList: string | undefined, packageName?: string) {
  const origin = httpsOrigin(deployedOrigin);
  const pkg = androidPackage(packageName);
  if (!origin || new URL(requestUrl).origin !== origin || new URL(origin).hostname.endsWith(".invalid") || !pkg || !certificateList) return null;
  const fingerprints = certificateList.split(",").map((item) => item.trim().toUpperCase());
  if (!fingerprints.length || fingerprints.some((item) => !/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(item))) return null;
  return [{ relation: ["delegate_permission/common.handle_all_urls"], target: {
    namespace: "android_app", package_name: pkg, sha256_cert_fingerprints: [...new Set(fingerprints)],
  } }];
}
