import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_ENVIRONMENT, MAINNET_PILOT, envStorageKey, mainnetCapabilityMatrix, mainnetStatusSummary, parseAppEnvironment, parseMainnetPilotManifest, resolveInitialEnvironment } from "./environment.ts";
import { createNetworkPreference } from "./network-selection.ts";
import { ok, unavailable } from "./maybe.ts";
import { OKX_SWITCHES, okxSwitches } from "./okx-switches.ts";
import { TAPEOUT, type TapeoutConfig } from "./tapeout.ts";

test("parseAppEnvironment accepts mainnet/196 and testnet/1952 and rejects unknown values", () => {
  assert.equal(parseAppEnvironment("mainnet"), "mainnet");
  assert.equal(parseAppEnvironment("MAINNET"), "mainnet");
  assert.equal(parseAppEnvironment("196"), "mainnet");
  assert.equal(parseAppEnvironment("testnet"), "testnet");
  assert.equal(parseAppEnvironment("1952"), "testnet");
  assert.equal(parseAppEnvironment("local"), null);
  assert.equal(parseAppEnvironment(""), null);
  assert.equal(parseAppEnvironment(null), null);
  assert.equal(parseAppEnvironment(undefined), null);
});

test("URL and stored selections override the build default independently", () => {
  assert.equal(DEFAULT_ENVIRONMENT, parseAppEnvironment(process.env.NEXT_PUBLIC_SENTINEL_ENVIRONMENT) ?? "testnet");
  assert.equal(resolveInitialEnvironment(null, null), DEFAULT_ENVIRONMENT);
  assert.equal(resolveInitialEnvironment(null, null, "mainnet"), "mainnet");
  assert.equal(resolveInitialEnvironment("testnet", null, "mainnet"), "testnet");
  assert.equal(resolveInitialEnvironment(undefined, "mainnet"), "mainnet");
  assert.equal(resolveInitialEnvironment("testnet", "mainnet"), "testnet");
  assert.equal(resolveInitialEnvironment("mainnet", "testnet"), "mainnet");
  assert.equal(resolveInitialEnvironment("invalid", "mainnet"), "mainnet");
  assert.equal(resolveInitialEnvironment("invalid", "garbage"), DEFAULT_ENVIRONMENT);
  assert.equal(envStorageKey("mainnet", "draft"), "peridot-196:draft");
  assert.equal(envStorageKey("testnet", "draft"), "peridot-1952:draft");
});

test("the wallet and UI keep an explicit session network when persistent storage is blocked", () => {
  const preference = createNetworkPreference();
  const blocked = () => { throw new Error("storage blocked"); };
  assert.equal(preference.read(null, blocked), DEFAULT_ENVIRONMENT);
  preference.select("mainnet", blocked);
  assert.equal(preference.read(null, blocked), "mainnet");
  assert.equal(preference.read("1952", blocked), "testnet");
  preference.select("testnet", blocked);
  assert.equal(preference.read(null, blocked), "testnet");
});

test("mainnetStatusSummary reflects current repo config: X Layer/Ethereum/Solana on, Base disabled, TapeOut pending or published, writes strictly disabled", () => {
  const summary = mainnetStatusSummary(TAPEOUT, OKX_SWITCHES);
  assert.equal(summary.chainId, 196);
  assert.equal(summary.writesEnabled, false);
  assert.equal(summary.thirdPartyDepositsInvited, false);
  assert.deepEqual(summary.okxAvailableNames, ["X Layer", "Ethereum", "Solana"]);
  assert.deepEqual(summary.okxUnavailableNames, ["Base"]);
  assert.equal(summary.okxQuoteAvailable, true);
  assert.equal(summary.tapeoutConfigured, true);
  assert.equal(summary.totalCircuits, 5);
  assert.equal(summary.publishedCircuits, 5);
  assert.deepEqual(
    summary.circuits.map((c) => c.id),
    ["2", "3", "4", "5", "6"],
  );
  for (const circuit of summary.circuits) {
    assert.match(circuit.txUrl ?? "", /^https:\/\/www\.okx\.com\/web3\/explorer\/xlayer\/tx\/0x[0-9a-fA-F]{64}$/);
  }
  assert.match(summary.tapeoutProcessorUrl ?? "", /^https:\/\/www\.okx\.com\/web3\/explorer\/xlayer\/address\/0x[0-9a-fA-F]{40}$/);

  const base = summary.okxNetworks.find((item) => item.chainIndex === "8453");
  assert.equal(base?.available, false);
  assert.match(base?.label ?? "", /Unavailable/);
});

test("mainnetStatusSummary generates verified mainnet OKX explorer tx links as soon as tapeout-196.json has published IDs", () => {
  const receiptA = `0x${"1a".repeat(32)}` as const;
  const receiptB = `0x${"2b".repeat(32)}` as const;
  const receiptC = `0x${"3c".repeat(32)}` as const;
  const publishedConfig: TapeoutConfig = {
    file: "packages/chain-config/expansion/tapeout-196.json",
    chainId: 196,
    processor: "0x423446eefaa885b804c7bd9b0bdd130ce2ee00b5",
    circuits: [
      { name: "Market Policy V1", kind: "MARKET", schema: "lending-v1", gates: 63, netlistHash: `0x${"aa".repeat(32)}`, publication: { state: "published", id: 101n, receipt: receiptA } },
      { name: "Sentinel Policy V1", kind: "ACCOUNT", schema: "lending-v1", gates: 87, netlistHash: `0x${"bb".repeat(32)}`, publication: { state: "published", id: 102n, receipt: receiptB } },
      { name: "Expanded Sentinel Policy V2", kind: "EXECUTION", schema: "sentinel-execution-swap-v1", gates: 59, netlistHash: `0x${"cc".repeat(32)}`, publication: { state: "published", id: 103n, receipt: receiptC } },
    ],
  };
  const summary = mainnetStatusSummary(ok(publishedConfig), okxSwitches(undefined));
  assert.equal(summary.publishedCircuits, 3);
  assert.equal(summary.totalCircuits, 3);
  assert.equal(summary.circuits[0]?.id, "101");
  assert.equal(summary.circuits[0]?.txUrl, `https://www.okx.com/web3/explorer/xlayer/tx/${receiptA}`);
  assert.equal(summary.circuits[2]?.txUrl, `https://www.okx.com/web3/explorer/xlayer/tx/${receiptC}`);

  const matrix = mainnetCapabilityMatrix(ok(publishedConfig), okxSwitches(undefined));
  const tapeoutRow = matrix.find((row) => row.id === "tapeout-circuits");
  assert.equal(tapeoutRow?.badge, "Live · 3 of 3 published");
});

test("mainnetCapabilityMatrix marks unverified writes disabled and founder swap pilot closed even when config is missing", () => {
  const matrix = mainnetCapabilityMatrix(unavailable("missing"), okxSwitches("off"), unavailable("missing"));
  const pilot = matrix.find((row) => row.id === "mainnet-swap-pilot");
  const writes = matrix.find((row) => row.id === "mainnet-writes");
  assert.equal(pilot?.status, "restricted-pilot");
  assert.match(pilot?.detail ?? "", /founder-funded/i);
  assert.match(pilot?.detail ?? "", /NOT invited/);
  assert.equal(writes?.status, "disabled");
  assert.match(writes?.detail ?? "", /strictly disabled/i);
});

test("MAINNET_PILOT parses packages/chain-config/expansion/deployments/mainnet-pilot-196.json accurately", () => {
  assert.equal(MAINNET_PILOT.status, "ok");
  const pilot = MAINNET_PILOT.value;
  assert.equal(pilot.chainId, 196);
  assert.equal(pilot.writesEnabled, false);
  assert.equal(pilot.lendingEnabled, false);
  assert.equal(pilot.uniswapV3.fee, 500);
  assert.equal(pilot.chainlink.hardSlippageBps, 500);
  assert.equal(pilot.chainlink.policyMaxSlippageBps, 100);
  assert.equal(pilot.tapeout.cpuIndex, 410);
  assert.equal(pilot.tapeout.executionCircuitId, "4");
  assert.equal(pilot.contracts.length, 4);
  assert.match(pilot.uniswapV3.poolUrl ?? "", /^https:\/\/www\.okx\.com\/web3\/explorer\/xlayer\/address\/0x[0-9a-fA-F]{40}$/);
});

test("parseMainnetPilotManifest surfaces explorer links for all 4 contracts once deployed", () => {
  assert.equal(MAINNET_PILOT.status, "ok");
  const deployed = parseMainnetPilotManifest(
    {
      schema: "peridot-mainnet-pilot-manifest-v1",
      chainId: 196,
      status: "deployed",
      writesEnabled: false,
      lendingEnabled: false,
      scope: MAINNET_PILOT.value.scope,
      pinnedDependencies: {
        tokens: { USDC: { address: MAINNET_PILOT.value.pair.usdc }, WOKB: { address: MAINNET_PILOT.value.pair.wokb } },
        uniswapV3: {
          pool: MAINNET_PILOT.value.uniswapV3.pool,
          router: MAINNET_PILOT.value.uniswapV3.router,
          quoterV2: MAINNET_PILOT.value.uniswapV3.quoterV2,
          fee: 500,
        },
        chainlink: MAINNET_PILOT.value.chainlink,
        tapeout: { cpu: MAINNET_PILOT.value.tapeout.cpu, cpuIndex: 410, executionCircuitId: "123" },
      },
      contracts: {
        ChainlinkSwapQuoteSource: "0x1111111111111111111111111111111111111111",
        SinglePoolSwapAdapter: "0x2222222222222222222222222222222222222222",
        NativeExecutionPolicy: "0x3333333333333333333333333333333333333333",
        MainnetSentinelAccount: "0x4444444444444444444444444444444444444444",
      },
    },
    "mainnet-pilot-196.json",
  );
  assert.equal(deployed.status, "ok");
  assert.equal(deployed.value.deployedCount, 4);
  assert.equal(deployed.value.tapeout.executionCircuitId, "123");
  assert.equal(deployed.value.contracts[0]?.explorerUrl, "https://www.okx.com/web3/explorer/xlayer/address/0x1111111111111111111111111111111111111111");
});
