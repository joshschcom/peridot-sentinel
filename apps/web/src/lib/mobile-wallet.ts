import type { EIP1193Provider } from "viem";

/** Only identity and navigation cross the app boundary. Never forward a raw URL, fragment or draft. */
const PAGE = /^\/(?:portfolio(?:\/create)?|strategies(?:\/agent)?|discover(?:\/[a-z0-9-]{1,80})?|markets(?:\/[a-zA-Z0-9-]{1,80})?|studio(?:\/[a-zA-Z0-9-]{1,80})?|docs(?:\/[a-z0-9-]{1,80})?|sentinel\/policy|connect|trade|activity|evidence|circuits)?$/;
const validStep = (step: string | null): step is string => step !== null && /^[1-7]$/.test(step);

export function walletPageUrl(href: string, environment: "mainnet" | "testnet") {
  let page: URL;
  try { page = new URL(href); } catch { return null; }
  if (page.protocol !== "https:" || page.username || page.password) return null;
  const target = new URL(PAGE.test(page.pathname) ? page.pathname : "/portfolio", page.origin);
  target.searchParams.set("env", environment);
  for (const key of ["step", "builderStep"]) {
    const value = page.searchParams.get(key);
    if (validStep(value)) target.searchParams.set(key, value);
  }
  const view = page.searchParams.get("view");
  if (view === "earn" || view === "borrow") target.searchParams.set("view", view);
  target.searchParams.set("walletReturn", "okx");
  if (page.hash === "#create") target.hash = "#create";
  return target.href;
}

export function okxOpenLink(page: string) {
  const scheme = "okx://wallet/dapp/url?dappUrl=" + encodeURIComponent(page);
  return "https://web3.okx.com/download?deeplink=" + encodeURIComponent(scheme);
}

export function mobileWalletBrowser(agent: string, touchPoints: number) {
  return /Android|iPhone|iPad|iPod/i.test(agent) || (/Macintosh/i.test(agent) && touchPoints > 1);
}

function provider(value: unknown): EIP1193Provider | undefined {
  const item = value as Partial<EIP1193Provider> | null;
  return item && typeof item.request === "function" && typeof item.on === "function" && typeof item.removeListener === "function" ? item as EIP1193Provider : undefined;
}

export function legacyProviders(browser: unknown) {
  const globals = browser as { ethereum?: unknown; okxwallet?: { ethereum?: unknown } } | undefined;
  const okx = provider(globals?.okxwallet) ?? provider(globals?.okxwallet?.ethereum);
  return { okx, ethereum: provider(globals?.ethereum) };
}

export const OKX_CONNECT_ID = "sentinel-okx-connect";
export const OKX_CONNECT_NAME = "OKX Connect";
export const LEGACY_OKX = "sentinel-okx-injected";

export function availableConnectors<T extends { id: string; name: string }>(configured: readonly T[], browser: unknown) {
  const { okx, ethereum } = legacyProviders(browser);
  const announced = configured.filter((c) => c.id !== LEGACY_OKX && c.id !== OKX_CONNECT_ID && c.id !== "injected");
  const device = browser as {location?:{protocol?:string};navigator?:{userAgent?:string;maxTouchPoints?:number}} | undefined;
  const mobile = device?.location?.protocol === "https:" && mobileWalletBrowser(device.navigator?.userAgent ?? "", device.navigator?.maxTouchPoints ?? 0);
  const namedOkx = announced.some((c) => /(?:^|\.)okx(?:\.|$)/i.test(c.id) || /^okx wallet$/i.test(c.name));
  return configured.filter((c) => {
    if (c.id === OKX_CONNECT_ID) return Boolean(mobile && !namedOkx && !okx);
    if (c.id === LEGACY_OKX) return Boolean(okx) && !namedOkx;
    if (c.id === "injected") return Boolean(ethereum) && ethereum !== okx && announced.length === 0;
    return true;
  });
}

/** Provider/viem errors can wrap EIP-1193 user refusal or an outstanding wallet prompt. */
export function walletConnectMessage(error: unknown) {
  let current = error;
  for (let depth = 0; depth < 8 && current && typeof current === "object"; depth++) {
    const item = current as { code?: unknown; name?: string; cause?: unknown };
    if (item.code === 4001 || item.name === "UserRejectedRequestError") return "Connection declined. You can try again when you’re ready.";
    if (item.code === 500 || item.code === 4902) return "This network is unavailable in OKX Wallet. Open its DApp browser for testnet access.";
    if (item.code === 700) return "OKX Wallet could not connect. Return here and try again, or open the wallet browser.";
    if (item.code === -32002) return "A connection request is already open. Check your wallet, then return here.";
    current = item.cause;
  }
  return "Open or unlock your wallet and try connecting again.";
}
