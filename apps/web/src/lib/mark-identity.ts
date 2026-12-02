import capabilities from "../../../../packages/strategy-sdk/portfolio-capabilities.json" with { type: "json" };
import lendingDeployment from "../../../../packages/chain-config/deployments/1952.json" with { type: "json" };
import swapDeployment from "../../../../packages/chain-config/expansion/deployments/1952.json" with { type: "json" };
import vaultDeployment from "../../../../packages/chain-config/expansion/deployments/vault-1952.json" with { type: "json" };

import marketObservation from "../services/chain/market-observation.json" with { type: "json" };

export type ChainRef = string | number | null;
export interface AssetReference {
  /** A trusted catalogue ID. Never derive it from a provider's ticker. */
  assetId?: string | null;
  chainId?: ChainRef;
  address?: string | null;
  isNative?: boolean;
  symbol?: string | null;
}
type Glyph =
  | "unknown"
  | "collateral"
  | "dollar"
  | "vault"
  | "security"
  | "treasury"
  | "euro"
  | "wrapped"
  | "token"
  | "network";
export interface Mark {
  id: string;
  name: string;
  icon: string | null;
  glyph: Glyph;
}
export interface AssetIdentity extends Mark {
  network: string | null;
  address: string | null;
  kind: "contract" | "native" | "planned" | "unknown";
  testnet: boolean;
}
interface Network extends Mark {
  native: { symbol: string; icon: string | null } | null;
  testnet: boolean;
}
function network(
  id: string,
  name: string,
  icon: string | null,
  symbol: string | null,
  nativeIcon: string | null = icon,
  testnet = false,
): Network {
  return { id, name, icon, glyph: "network", native: symbol ? { symbol, icon: nativeIcon } : null, testnet };
}
const networks = [
  network("196", "X Layer", "xlayer", "OKB", "okb"),
  network("1952", "X Layer Testnet", "xlayer", "OKB", null, true),
  network("1", "Ethereum", "eth", "ETH"),
  network("8453", "Base", "base", "ETH", "eth"),
  network("501", "Solana", "sol", "SOL"),
  network("bitcoin", "Bitcoin", "btc", "BTC"),
  network("43114", "Avalanche C-Chain", "avax", "AVAX"),
  network("56", "BNB Smart Chain", "bnb", "BNB"),
  network("stellar", "Stellar", "xlm", "XLM"),
  network("sui", "Sui", "sui", "SUI"),
  network("31337", "Local development chain", null, null, null, true),
];
const byChain = new Map(networks.map((row) => [row.id, row]));
const aliases = new Map([
  ["solana", "501"],
  ["solana:mainnet", "501"],
  ["stellar:pubnet", "stellar"],
  ["sui:mainnet", "sui"],
  ["bip122:000000000019d6689c085ae165831e93", "bitcoin"],
]);
export function resolveNetwork(chain: ChainRef | undefined): Network | null {
  const ref = String(chain ?? "").trim();
  if (ref.startsWith("eip155:")) {
    const id = ref.slice(7);
    return /^\d+$/.test(id) && id !== "501" ? (byChain.get(id) ?? null) : null;
  }
  return byChain.get(aliases.get(ref) ?? ref) ?? null;
}

type Style = { icon?: string; glyph?: Glyph };
const style: Record<string, Style> = {
  "xlayer-196:usdc": { icon: "usdc", glyph: "dollar" },
  "xlayer-196:wokb": { icon: "okb", glyph: "wrapped" },
  "xlayer-196:spusdc": { icon: "spark", glyph: "vault" },
  "xlayer-1952:musdc": { icon: "usdc", glyph: "dollar" },
  "xlayer-1952:mwokb": { icon: "okb", glyph: "wrapped" },
  "xlayer-1952:mcol": { glyph: "collateral" },
  "ethereum-1:eth": { icon: "eth" },
  "solana:sol": { icon: "sol" },
  "bitcoin:btc": { icon: "btc" },
  "fiat:eur": { glyph: "euro" },
  "rwa:tokenized-sp500": { glyph: "security" },
  "rwa:tokenized-equity": { glyph: "security" },
  "rwa:tokenized-tbill": { glyph: "treasury" },
};
const testBindings = new Map<string, string>([
  ["xlayer-1952:mcol", lendingDeployment.contracts.MockCollateral],
  ["xlayer-1952:musdc", swapDeployment.contracts.mockUsdc],
  ["xlayer-1952:mwokb", swapDeployment.contracts.mockWokb],
]);
const catalog = new Map<string, AssetIdentity>();
const contracts = new Map<string, AssetIdentity>();
const natives = new Map<string, AssetIdentity>();

function contractKey(chain: string, address: string): string {
  // EVM checksums are casing variants. Solana mints, Stellar issuers and Sui type tags are case-sensitive.
  const isEvm = !["501", "sui", "stellar", "bitcoin"].includes(chain);
  const key = isEvm && /^0x[0-9a-f]{40}$/i.test(address) ? address.toLowerCase() : address;
  return `${chain}:${key}`;
}
const nativeCatalog = new Map([
  ["bitcoin:btc", "bitcoin"],
  ["solana:sol", "501"],
  ["ethereum-1:eth", "1"],
]);
for (const asset of capabilities.assets) {
  const appearance = style[asset.id];
  const chain = asset.chainId !== null ? String(asset.chainId) : (nativeCatalog.get(asset.id) ?? null);
  const address = testBindings.get(asset.id) ?? asset.address;
  const native = nativeCatalog.has(asset.id);
  const identity: AssetIdentity = {
    id: asset.id,
    name: asset.name,
    icon: appearance?.icon ?? null,
    glyph: appearance?.glyph ?? "token",
    network: chain,
    address,
    kind: address ? "contract" : native ? "native" : "planned",
    testnet: asset.assetClass === "testnet-mock",
  };
  catalog.set(asset.id, identity);
  if (chain && address && !/^0x0{40}$/i.test(address)) contracts.set(contractKey(chain, address), identity);
  if (native && chain) natives.set(chain, identity);
}
for (const chain of networks) {
  if (!chain.native || natives.has(chain.id)) continue;
  natives.set(chain.id, {
    id: chain.id + ":native",
    name: chain.native.symbol,
    icon: chain.native.icon,
    glyph: "token",
    network: chain.id,
    address: null,
    kind: "native",
    testnet: chain.testnet,
  });
}
function contract(chain: string, address: string, id: string, name: string, appearance: Style) {
  contracts.set(contractKey(chain, address), {
    id,
    name,
    network: chain,
    address,
    kind: "contract",
    testnet: byChain.get(chain)?.testnet ?? false,
    icon: appearance.icon ?? null,
    glyph: appearance.glyph ?? "token",
  });
}
contract("1952", lendingDeployment.contracts.MockDebt, "xlayer-1952:musd", "Mock debt dollar (mUSD)", {
  glyph: "dollar",
});
contract("1952", vaultDeployment.contracts.mockVault, "xlayer-1952:mock-vault", "Test vault shares", {
  glyph: "vault",
});

// Issuer-published mainnet contracts used for identifying observed holdings only.
// https://developers.circle.com/stablecoins/usdc-contract-addresses
// https://developers.circle.com/stablecoins/eurc-contract-addresses
// https://tether.to/en/supported-protocols/
// https://docs.paxos.com/guides/stablecoin/pyusd/mainnet
// https://docs.spark.fi/assets/Chainsecurity-SparkLend-Deployment-Verification.pdf
const observedTokens: Record<string, readonly [string, string][]> = {
  usdc: [
    ["1", "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"],
    ["8453", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"],
    ["501", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"],
    ["43114", "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E"],
    ["sui", "0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC"],
    ["stellar", "USDC-GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"],
  ],
  eurc: [
    ["1", "0x1aBaEA1f7C830bD89Acc67eC4af516284b1bC33c"],
    ["8453", "0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42"],
    ["501", "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr"],
    ["43114", "0xC891EB4cbdEFf6e073e859e987815Ed1505c2ACD"],
    ["stellar", "EURC-GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2"],
  ],
  usdt: [
    ["1", "0xdac17f958d2ee523a2206206994597c13d831ec7"],
    ["501", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"],
    ["43114", "0x9702230a8ea53601f5cd2dc00fdbc13d4df4a8c7"],
  ],
  pyusd: [
    ["1", "0x6c3ea9036406852006290770BEdFcAbA0e23A0e8"],
    ["501", "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo"],
    ["196", "0x87b4a8176B3Df6b71e26CC095edcAf4Db07506B4"],
    ["stellar", "CCCRWH6Q3FNP3I2I57BDLM5AFAT7O6OF6GKQOC6SSJNDAVRZ57SPHGU2"],
  ],
  dai: [["1", "0x6B175474E89094C44Da98b954EedeAC495271d0F"]],
};
// Aave collateral wrappers are separate contracts from native BTC and ETH.
for (const asset of marketObservation.aave.collaterals) {
  contract(String(marketObservation.chainId), asset.address, `196:${asset.symbol.toLowerCase()}`, asset.symbol, {
    glyph: "collateral",
  });
}
for (const [token, bindings] of Object.entries(observedTokens)) {
  for (const [chain, address] of bindings)
    contract(chain, address, chain + ":" + token, token.toUpperCase(), {
      icon: token,
      glyph: token === "eurc" ? "euro" : "dollar",
    });
}
export function resolveAsset(ref: AssetReference): AssetIdentity {
  const declared = ref.assetId != null ? catalog.get(ref.assetId) : undefined;
  const chain = resolveNetwork(ref.chainId ?? declared?.network);
  const unknown: AssetIdentity = {
    id: "unknown",
    name: "Unverified asset",
    icon: null,
    glyph: "unknown",
    kind: "unknown",
    network: chain?.id ?? null,
    address: null,
    testnet: chain?.testnet ?? false,
  };
  if (ref.assetId != null && !declared) return unknown;
  if (ref.chainId != null && (!chain || (declared && declared.network !== chain.id))) return unknown;
  if (ref.address != null) {
    if (ref.isNative === true || !chain || !ref.address) return unknown;
    const identified = contracts.get(contractKey(chain.id, ref.address));
    return identified && (!declared || identified.id === declared.id) ? identified : unknown;
  }
  if (declared) {
    if (ref.isNative !== undefined && ref.isNative !== (declared.kind === "native")) return unknown;
    return declared;
  }
  return ref.isNative === true && chain ? (natives.get(chain.id) ?? unknown) : unknown;
}
const protocols: Record<string, [string, string | null]> = {
  aave: ["Aave", "aave"],
  spark: ["Spark", "spark"],
  uniswap: ["Uniswap protocol", null],
  okx: ["OKX", "okx"],
  onchainos: ["OKX Onchain OS", "okx"],
  tapeout: ["TapeOut", null],
  peridot: ["Peridot Sentinel", null],
};
export function resolveProtocol(protocol: string): Mark {
  const row = Object.hasOwn(protocols, protocol) ? protocols[protocol] : undefined;
  return row
    ? { id: protocol, name: row[0], icon: row[1], glyph: "token" }
    : { id: "unknown", name: "Unverified protocol", icon: null, glyph: "unknown" };
}
