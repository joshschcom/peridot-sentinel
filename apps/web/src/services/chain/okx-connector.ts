"use client";
import { createConnector } from "wagmi";
import type { Address } from "viem";
import { ENVIRONMENT_STORAGE_KEY, resolveInitialEnvironment } from "../../lib/network-selection.ts";
import { OKX_CONNECT_ID, OKX_CONNECT_NAME } from "../../lib/mobile-wallet.ts";
import { createOkxSession, sessionError } from "./okx-session.ts";

const preference = "peridot-okx-connect-session";
let rememberedInMemory: boolean | undefined;
const session = createOkxSession({
  async load() {
    const { OKXUniversalProvider } = await import("@okxconnect/universal-provider");
    return OKXUniversalProvider.init({dappMetaData:{name:"Peridot Sentinel",icon:new URL("/icons/sentinel-192.png",location.origin).href}});
  },
  page() {
    let stored: string | null = null;
    try { stored = localStorage.getItem(ENVIRONMENT_STORAGE_KEY); } catch { /* use the current route */ }
    const environment = resolveInitialEnvironment(new URL(location.href).searchParams.get("env"), stored);
    return {href:location.href,environment};
  },
  remembered() {
    if (typeof window === "undefined") return false;
    try {return rememberedInMemory ?? localStorage.getItem(preference) === "1";} catch {return rememberedInMemory ?? false;}
  },
  remember(value) {
    rememberedInMemory = value;
    try {if (value) localStorage.setItem(preference,"1"); else localStorage.removeItem(preference);} catch { /* session-only browser */ }
  },
});

/** Only testnet calls from existing reviewed flows reach the mobile wallet. */
export const okxConnect = createConnector(config => {
  let stop: (()=>void) | undefined;
  function detach() {
    stop?.(); stop = undefined;
    window.removeEventListener("pageshow",session.reconcile);
    window.removeEventListener("focus",session.reconcile);
    document.removeEventListener("visibilitychange",session.reconcile);
  }
  function monitor() {
    if (stop) return;
    stop = session.subscribe(value => {
      if (value) config.emitter.emit("change",{accounts:value.accounts,chainId:value.chainId});
      else {detach();config.emitter.emit("disconnect");}
    });
    window.addEventListener("pageshow",session.reconcile);
    window.addEventListener("focus",session.reconcile);
    document.addEventListener("visibilitychange",session.reconcile);
  }
  return {
    id:OKX_CONNECT_ID,name:OKX_CONNECT_NAME,type:"okxConnect",icon:"/icons/sentinel-192.png",
    async connect<withCapabilities extends boolean = false>(parameters?:{isReconnecting?:boolean;withCapabilities?:withCapabilities|boolean}) {
      const result = parameters?.isReconnecting ? await session.restore() : await session.connect();
      if (!result) throw sessionError(4900,"No active OKX session.");
      monitor();
      const accounts = parameters?.withCapabilities ? result.accounts.map(address=>({address,capabilities:{}})) : result.accounts;
      return {accounts:accounts as withCapabilities extends true ? readonly {address:Address;capabilities:Record<string,unknown>}[] : readonly Address[],chainId:result.chainId};
    },
    async disconnect() {detach();await session.disconnect();},
    async isAuthorized() {return Boolean(await session.restore().catch(()=>null));},
    async getAccounts() {return session.reconcile()?.accounts ?? [];},
    async getChainId() {const current = session.reconcile();if (!current) throw sessionError(4900,"No active OKX session.");return current.chainId;},
    async getProvider() {return {request:session.request};},
    async switchChain({chainId}) {
      const target = config.chains.find(chain => chain.id === chainId);
      if (chainId !== 1952 || !target) throw sessionError(4902,"Only the testnet session network can be selected here.");
      await session.switchTestnet();
      return target;
    },
    onAccountsChanged() {session.reconcile();},
    onChainChanged() {session.reconcile();},
    onDisconnect() {detach(); config.emitter.emit("disconnect");},
  };
});
