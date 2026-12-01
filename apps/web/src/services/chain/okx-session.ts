import { getAddress, hexToString, type Address, type Hex } from "viem";
import { consumeReviewedOwnerChallenge } from "../../lib/reviewed-owner-challenge.ts";
import { browserOnline } from "../../lib/connectivity.ts";
import { walletPageUrl } from "../../lib/mobile-wallet.ts";

export interface WalletSession {
  namespaces?: { eip155?: { chains?: string[]; accounts?: string[]; defaultChain?: string } };
}
export interface OkxSessionProvider {
  session?: WalletSession;
  connected(): boolean;
  connect(options: {namespaces:{eip155:{chains:string[];defaultChain:string}};optionalNamespaces:{eip155:{chains:string[]}};sessionConfig:{redirect:string}}): Promise<WalletSession | undefined>;
  disconnect(): Promise<void>;
  request<T = unknown>(request:{method:string;params?:unknown[]},chain?:string):Promise<T>;
  setDefaultChain(chain:string):void;
  on(event: string, handler: () => void): void;
}
export interface SessionIdentity { accounts: readonly Address[]; chainId: number }

export function sessionIdentity(session?: WalletSession): SessionIdentity | null {
  const namespace = session?.namespaces?.eip155;
  if (!namespace || !Array.isArray(namespace.chains) || !Array.isArray(namespace.accounts)) return null;
  const raw = namespace.defaultChain ?? namespace.chains[0];
  const chain = String(raw ?? "").replace(/^eip155:/,"");
  if (chain !== "196" && chain !== "1952" || !namespace.chains.includes(`eip155:${chain}`)) return null;
  const prefix = `eip155:${chain}:`;
  const accounts: Address[] = [];
  for (const id of namespace.accounts) {
    if (typeof id !== "string" || !id.startsWith(prefix)) continue;
    const value = id.slice(prefix.length);
    if (!/^0x[0-9a-f]{40}$/i.test(value) || /^0x0{40}$/i.test(value)) return null;
    const address = getAddress(value);
    if (!accounts.includes(address)) accounts.push(address);
  }
  return accounts.length ? {accounts,chainId:Number(chain)} : null;
}

export const sessionError = (code:number,message:string) => Object.assign(new Error(message),{code});

/** The SDK owns the bridge session. Sentinel stores one explicit opt-in flag and never stores its topic. */
export function createOkxSession(options: {
  load: () => Promise<OkxSessionProvider>;
  page: () => {href:string;environment:"testnet"|"mainnet"};
  remembered: () => boolean;
  remember: (value:boolean) => void;
}) {
  let sdk: OkxSessionProvider | undefined;
  let loading: Promise<OkxSessionProvider> | undefined;
  let pending = false;
  let identity: SessionIdentity | null = null;
  const listeners = new Set<(value:SessionIdentity | null) => void>();

  function publish(value:SessionIdentity | null) {
    if (value?.chainId === identity?.chainId && value?.accounts.join() === identity?.accounts.join()) return;
    identity = value;
    for (const listener of listeners) listener(value);
  }
  function reconcile() {
    if (!sdk || !options.remembered()) return null;
    const next = sdk.connected() ? sessionIdentity(sdk.session) : null;
    publish(next);
    return next;
  }
  async function load() {
    if (!loading) loading = options.load().then(provider => {
      sdk = provider;
      provider.on("session_update",reconcile);
      provider.on("chainChanged",reconcile);
      provider.on("reconnect",reconcile);
      provider.on("session_delete",() => {options.remember(false);publish(null);});
      provider.on("disconnect",() => {options.remember(false);publish(null);});
      return provider;
    }).catch(error => { loading = undefined; throw error; });
    return loading;
  }
  async function restore() {
    if (!options.remembered()) return null;
    await load();
    return reconcile();
  }
  async function connect() {
    if (pending) throw sessionError(-32002,"An OKX connection request is already open.");
    pending = true;
    try {
      const current = await restore();
      if (current) return current;
      const {href,environment} = options.page();
      const redirect = walletPageUrl(href,environment);
      if (!redirect) throw sessionError(4200,"OKX Connect requires an HTTPS return page.");
      const provider = await load();
      // A stale local bridge can survive explicit removal of site preferences.
      if (provider.connected()) await provider.disconnect();
      const result = await provider.connect({namespaces:{eip155:{chains:["eip155:196"],defaultChain:"196"}},
        optionalNamespaces:{eip155:{chains:["eip155:1952"]}},sessionConfig:{redirect}});
      const next = sessionIdentity(result);
      if (!next || !provider.connected()) {
        if (provider.connected()) await provider.disconnect();
        throw sessionError(4001,"No approved OKX account was returned.");
      }
      options.remember(true);
      publish(next);
      return next;
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      if (code === 300 || code === 301) throw sessionError(4001,"The account request was declined in OKX Wallet.");
      throw error;
    } finally {pending = false;}
  }
  async function switchTestnet() {
    const current = reconcile();
    if (!current || !sdk) throw sessionError(4900,"No active OKX session.");
    if (!sdk.session?.namespaces?.eip155?.chains?.includes("eip155:1952")) throw sessionError(4902,"Testnet is unavailable in this OKX session.");
    sdk.setDefaultChain("eip155:1952");
    const updated = reconcile();
    if (updated?.chainId !== 1952 || Number(await sdk.request({method:"eth_chainId"})) !== 1952) throw sessionError(4901,"The SDK session has not switched to X Layer testnet.");
  }
  async function request({method,params = []}:{method:string;params?:unknown[]}) {
    const current = reconcile();
    if (method === "eth_accounts") return current?.accounts ?? [];
    if (!current || !sdk) throw sessionError(4900,"No active OKX session.");
    if (method === "eth_chainId") return "0x"+current.chainId.toString(16);
    if (method !== "eth_sendTransaction" && method !== "personal_sign") throw sessionError(4200,"Unsupported wallet request.");
    const page = options.page();
    if (!browserOnline() || page.environment !== "testnet" || current.chainId !== 1952) throw sessionError(4901,"Reviewed actions require an online X Layer testnet session.");
    const owner = current.accounts[0];
    const sameOwner = (value:unknown) => typeof value === "string" && value.toLowerCase() === owner?.toLowerCase();
    if (method === "eth_sendTransaction") {
      const tx = params[0] as {from?:unknown;to?:unknown;data?:unknown;chainId?:unknown} | null;
      if (params.length !== 1 || !tx || !sameOwner(tx.from) || typeof tx.to !== "string" || !/^0x[0-9a-f]{40}$/i.test(tx.to) ||
          typeof tx.data !== "string" || !/^0x(?:[\da-f]{2}){4,}$/i.test(tx.data) || (tx.chainId !== undefined && Number(tx.chainId) !== 1952)) throw sessionError(4100,"The transaction does not match the reviewed owner or testnet.");
    } else {
      const payload = params[0];
      if (params.length !== 2 || !sameOwner(params[1]) || typeof payload !== "string" || !/^0x(?:[\da-f]{2}){1,4096}$/i.test(payload)) throw sessionError(4100,"Invalid owner message.");

    }
    // Query the provider again, after the user’s review. No switch or retry is automatic.
    const [activeChain,activeAccounts] = await Promise.all([sdk.request({method:"eth_chainId"}),sdk.request({method:"eth_accounts"})]);
    const latest = reconcile();
    if (Number(activeChain) !== 1952 || !Array.isArray(activeAccounts) || !sameOwner(activeAccounts[0]) ||
        latest?.chainId !== 1952 || !sameOwner(latest.accounts[0]) || !browserOnline() || options.page().environment !== "testnet") throw sessionError(4100,"Wallet identity or network changed. Review the action again.");
    if (method === "personal_sign" && !consumeReviewedOwnerChallenge(hexToString(params[0] as Hex),owner!,new URL(page.href).origin)) throw sessionError(4100,"The owner monitoring challenge was not reviewed or has expired.");
    return sdk.request({method,params},"eip155:1952");
  }
  async function disconnect() {
    options.remember(false);
    publish(null);
    if (sdk?.connected()) await sdk.disconnect();
  }
  return {connect,restore,reconcile,disconnect,request,switchTestnet,subscribe(listener:(value:SessionIdentity|null)=>void) {
    listeners.add(listener);return () => listeners.delete(listener);
  }};
}
