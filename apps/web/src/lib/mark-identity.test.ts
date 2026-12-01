import assert from "node:assert/strict";
import { test } from "node:test";
import capabilities from "../../../../packages/strategy-sdk/portfolio-capabilities.json" with { type: "json" };
import lending from "../../../../packages/chain-config/deployments/1952.json" with { type: "json" };
import swap from "../../../../packages/chain-config/expansion/deployments/1952.json" with { type: "json" };
import vault from "../../../../packages/chain-config/expansion/deployments/vault-1952.json" with { type: "json" };
import observation from "../services/chain/market-observation.json" with { type: "json" };
import { resolveAsset, resolveNetwork, resolveProtocol } from "./mark-identity.ts";

const mainnetUsdc = capabilities.assets.find((asset) => asset.id === "xlayer-196:usdc")!.address!;
const zero = "0x0000000000000000000000000000000000000000";

test("every SDK identity resolves, with genuine class marks on planning-only entries", () => {
  for (const asset of capabilities.assets) {
    const resolved = resolveAsset({ assetId: asset.id });
    assert.equal(resolved.id, asset.id);
    if (asset.status === "planned" && asset.assetClass !== "crypto") {
      assert.equal(resolved.kind, "planned");
      assert.equal(resolved.icon, null);
      assert.ok(["security", "treasury", "euro"].includes(resolved.glyph), asset.id);
    }
    if (asset.address && asset.address !== zero) {
      assert.equal(resolveAsset({ chainId: asset.chainId, address: asset.address.toLowerCase() }).id, asset.id);
    }
  }
});

test("unknown contracts and contradictory identity evidence fail closed, even with a known ticker", () => {
  const assetId = "xlayer-196:usdc";
  for (const ref of [
    { symbol: "USDC" },
    { chainId: 196, symbol: "USDC" },
    { chainId: 196, symbol: "USDC", address: zero },
    { address: mainnetUsdc, symbol: "USDC" },
    { assetId, chainId: 1 },
    { assetId: "rwa:tokenized-equity", chainId: 1 },
    { assetId, address: zero },
    { assetId, address: "" },
    { assetId, isNative: true },
    { assetId, address: resolveAsset({ assetId: "xlayer-196:wokb" }).address },
    { chainId: 1952, address: mainnetUsdc },
    { chainId: 196, isNative: true, address: mainnetUsdc },
    { assetId: "__proto__" },
    { assetId: "https://example.invalid/logo.svg", chainId: 196, address: mainnetUsdc },
  ]) {
    const mark = resolveAsset(ref);
    assert.equal(mark.kind, "unknown", JSON.stringify(ref));
    assert.equal(mark.icon, null);
  }
  assert.equal(resolveAsset({ chainId: 196, address: mainnetUsdc, symbol: "ETH" }).id, assetId);
});

test("testnet deployment identities carry Test and only registered simulations show the underlying mark", () => {
  const rows = [
    [lending.contracts.MockCollateral, "xlayer-1952:mcol", "collateral", null],
    [lending.contracts.MockDebt, "xlayer-1952:musd", "dollar", null],
    [swap.contracts.mockUsdc, "xlayer-1952:musdc", "dollar", "usdc"],
    [swap.contracts.mockWokb, "xlayer-1952:mwokb", "wrapped", "okb"],
    [vault.contracts.mockVault, "xlayer-1952:mock-vault", "vault", null],
  ] as const;
  for (const [address, id, glyph, icon] of rows) {
    const token = resolveAsset({ chainId: 1952, address });
    assert.equal(token.id, id);
    assert.equal(token.testnet, true);
    assert.equal(token.icon, icon);
    assert.equal(token.glyph, glyph);
    assert.equal(resolveAsset({ chainId: 196, address }).kind, "unknown");
  }
  assert.equal(resolveAsset({ chainId: 1952, address: zero }).testnet, true);
});

test("native requires a chain identity, including separate native ETH and Base network artwork", () => {
  for (const [chainId, icon] of [
    ["eip155:1", "eth"],
    ["8453", "eth"],
    ["501", "sol"],
    ["bitcoin", "btc"],
    ["56", "bnb"],
    ["43114", "avax"],
    ["stellar:pubnet", "xlm"],
    ["sui:mainnet", "sui"],
    ["196", "okb"],
  ]) {
    assert.equal(resolveAsset({ chainId, isNative: true }).icon, icon);
    assert.equal(resolveAsset({ chainId, isNative: false }).kind, "unknown");
  }
  assert.equal(resolveNetwork(8453)?.icon, "base");
  assert.equal(resolveNetwork("eip155:501"), null);
  assert.equal(resolveNetwork("sui:testnet"), null);
  assert.equal(resolveNetwork("eip155:1952")?.testnet, true);
  assert.equal(resolveAsset({ chainId: 1952, isNative: true }).icon, null);
  assert.equal(resolveAsset({ chainId: 31337, isNative: true }).kind, "unknown");
});

test("issuer contracts resolve only in their networks and preserve case-sensitive mint identities", () => {
  const mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  for (const [chainId, address, icon] of [
    ["solana", mint, "usdc"],
    ["8453", "0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42", "eurc"],
    ["1", "0xdAC17F958D2ee523a2206206994597C13D831ec7", "usdt"],
    ["196", "0x87b4a8176B3Df6b71e26CC095edcAf4Db07506B4", "pyusd"],
    ["1", "0x6B175474E89094C44Da98b954EedeAC495271d0F", "dai"],
    ["stellar:pubnet", "USDC-GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN", "usdc"],
    ["sui:mainnet", "0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC", "usdc"],
  ])
    assert.equal(resolveAsset({ chainId, address }).icon, icon);
  assert.equal(resolveAsset({ chainId: "solana", address: mint.toLowerCase() }).kind, "unknown");
  assert.equal(resolveAsset({ chainId: "1", address: mint }).kind, "unknown");
});

test("Aave collateral wrappers and vault shares keep their own instrument identity", () => {
  for (const asset of observation.aave.collaterals) {
    const mark = resolveAsset({ chainId: observation.chainId, address: asset.address });
    assert.equal(mark.name, asset.symbol);
    assert.equal(mark.kind, "contract");
    assert.equal(mark.icon, null);
  }
  assert.equal(resolveAsset({ assetId: "xlayer-196:spusdc" }).icon, "spark");
  assert.equal(resolveAsset({ assetId: "xlayer-196:wokb" }).icon, "okb");
  assert.equal(resolveAsset({ chainId: 196, isNative: true }).glyph, "token");
  assert.equal(resolveAsset({ assetId: "xlayer-196:spusdc" }).glyph, "vault");
  assert.equal(resolveAsset({ assetId: "xlayer-196:wokb" }).glyph, "wrapped");
});

test("protocol marks accept only known protocol identities", () => {
  for (const protocol of ["aave", "spark", "uniswap", "okx", "onchainos", "peridot", "tapeout"]) {
    assert.equal(resolveProtocol(protocol).id, protocol);
  }
  assert.equal(resolveProtocol("uniswap").icon, null);
  for (const invalid of ["", "__proto__", "constructor", "https://example.invalid/brand.svg"]) {
    assert.equal(resolveProtocol(invalid).id, "unknown");
  }
});
