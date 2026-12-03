import assert from "node:assert/strict";
import { test } from "node:test";
import { PORTFOLIO_CAPABILITIES } from "../../../../../packages/strategy-sdk/portfolio.ts";
import { RAW_CONFIG } from "../../generated/config.ts";
import { RAW_MANIFESTS } from "../../generated/manifests.ts";
import { parseExpansionManifest } from "../expansion.ts";
import { resolveManifest } from "../manifest.ts";
import { type AppContext, CAPABILITIES, type Capabilities, type CapabilityMatrix, type EnvironmentView, type ItemView, buildCapabilities, realContext, statusIn, testnetTokenBindings } from "./capabilities.ts";

const matrix: CapabilityMatrix = PORTFOLIO_CAPABILITIES;
const groups = (view: EnvironmentView): ItemView[] => [...view.assets, ...view.strategyModes, ...view.strategyCategories, ...view.automation, ...view.management, ...view.autonomy, ...view.funding];
const A = `0x${"ab".repeat(20)}` as const;
const everythingOn: AppContext = { testnetTokens: Object.fromEntries(matrix.assets.filter((asset) => asset.assetClass === "testnet-mock").map((asset) => [asset.id, A])), lending: true, v2: true, vault: true, connect: true, signable: { "debt-protection-v1": true, "restricted-swap-v2": true }, okxQuote: true };
const everythingOff: AppContext = { testnetTokens: {}, lending: false, v2: false, vault: false, connect: false, signable: {}, okxQuote: false };

test("the view covers the whole matrix and takes every status from it", () => {
  const view = CAPABILITIES;
  assert.equal(view.schema, "peridot.portfolio-capabilities/v1");
  assert.equal(view.testnet.assets.length, matrix.assets.length);
  assert.equal(view.testnet.strategyCategories.length, matrix.strategyCategories.length);
  assert.equal(view.testnet.automation.length, Object.keys(matrix.automationControls).length);
  assert.equal(view.testnet.management.length, matrix.managementMethods.length);
  assert.equal(view.testnet.autonomy.length, matrix.autonomyModes.length);
  assert.equal(view.testnet.funding.length, matrix.fundingRails.length);
  assert.equal(view.activationStates.length, 9);
  assert.equal(view.docs.length, 16);
  assert.ok(view.docs.some(topic => topic.slug === "yield-and-price-rules"));
  for (const slug of ["alpha-hunting", "continuous-automation"]) assert.ok(view.docs.some((section) => section.href === `/docs/${slug}`));
  for (const asset of matrix.assets) assert.equal(view.testnet.assets.find((entry) => entry.id === asset.id)?.status, asset.status, asset.id);
  for (const environment of ["testnet", "mainnet"] as const) {
    for (const entry of groups(view[environment])) {
      assert.equal(entry.canPlan, true, `${environment} ${entry.id}: everything in the matrix can be planned`);
      assert.ok(entry.reason.length > 0 && entry.label.length > 0);
      assert.ok(entry.docsHref === null || view.docs.some((section) => section.href === entry.docsHref), `${entry.id}: ${entry.docsHref}`);
      assert.equal(entry.activatable, entry.handoff !== null, entry.id);
      if (entry.activatable) assert.equal(entry.canExecutePublic, true, `${entry.id}: only what the matrix opens to the public can be activated`);
    }
  }
});

test("no item is publicly executable on mainnet 196, in the matrix itself and in the view", () => {
  // The matrix: the status that applies on mainnet never has `canExecutePublic`.
  const items: Array<{ id: string; status: string; testnetStatus?: string; mainnetStatus?: string }> = [...matrix.strategyModes, ...matrix.strategyCategories, ...matrix.managementMethods, ...matrix.autonomyModes, ...matrix.fundingRails, ...Object.entries(matrix.automationControls).map(([id, control]) => ({ id, ...control }))];
  for (const item of items) assert.equal(matrix.statusDefinitions[statusIn(item, "mainnet")]?.canExecutePublic, false, item.id);
  for (const asset of matrix.assets.filter((entry) => entry.chainId === 196)) assert.equal(matrix.statusDefinitions[asset.status]?.canExecutePublic, false, asset.id);
  assert.equal(matrix.statusDefinitions["executable-mainnet-closed-pilot"]?.canExecutePublic, false);
  // The view of this build.
  for (const entry of groups(CAPABILITIES.mainnet)) assert.deepEqual([entry.canExecutePublic, entry.activatable, entry.handoff], [false, false, null], entry.id);
  assert.equal(CAPABILITIES.mainnet.chainId, 196);
  assert.ok(CAPABILITIES.mainnet.assets.every((asset) => asset.assetClass !== "testnet-mock"), "test tokens are not listed on mainnet");
});

test("mainnet stays closed whatever the data says: an altered matrix and every switch on change nothing", () => {
  const hostile: CapabilityMatrix = JSON.parse(JSON.stringify(matrix));
  for (const definition of Object.values(hostile.statusDefinitions)) definition.canExecutePublic = true;
  for (const asset of hostile.assets) if (asset.chainId === 196) asset.status = "executable-testnet-demo";
  for (const list of [hostile.strategyModes, hostile.strategyCategories, hostile.managementMethods, hostile.autonomyModes, hostile.fundingRails]) for (const item of list) item.mainnetStatus = "executable-testnet-demo";
  for (const control of Object.values(hostile.automationControls)) control.mainnetStatus = "executable-testnet-demo";
  const view: Capabilities = buildCapabilities(hostile, everythingOn);
  for (const entry of groups(view.mainnet)) assert.deepEqual([entry.canExecutePublic, entry.activatable, entry.handoff], [false, false, null], entry.id);
  // A mainnet token is never executable from the testnet catalogue either.
  for (const asset of view.testnet.assets.filter((entry) => entry.chainId !== 1952)) assert.deepEqual([asset.canExecutePublic, asset.activatable], [false, false], asset.id);
  assert.equal(statusIn({ status: "executable-testnet-demo" }, "mainnet"), "planned");
  assert.equal(statusIn({ status: "planned", mainnetStatus: "executable-testnet-demo" }, "mainnet"), "planned");
  assert.equal(statusIn({ status: "something-new" }, "testnet"), "planned", "a status this app does not know offers nothing");
  assert.equal(statusIn({ status: "planned", testnetStatus: "executable-testnet-demo" }, "testnet"), "executable-testnet-demo");
});

test("the app can only be stricter than the matrix: with every flow switched off nothing can be activated", () => {
  const off = buildCapabilities(matrix, everythingOff);
  for (const entry of [...groups(off.testnet), ...groups(off.mainnet)]) assert.equal(entry.activatable, false, entry.id);
  assert.ok(off.testnet.assets.every((asset) => asset.priceSource === null));
  assert.ok(off.mainnet.assets.every((asset) => asset.priceSource === null));
  // The statuses themselves do not move: they are the matrix's.
  const on = buildCapabilities(matrix, everythingOn);
  assert.deepEqual(groups(off.testnet).map((entry) => entry.status), groups(on.testnet).map((entry) => entry.status));
  // And with every flow on, activation still needs the matrix's public permission.
  for (const entry of groups(on.testnet)) if (entry.activatable) assert.equal(matrix.statusDefinitions[entry.status]?.canExecutePublic, true, entry.id);
  assert.deepEqual(on.testnet.strategyCategories.filter((entry) => entry.activatable).map((entry) => [entry.id, entry.handoff?.href]), [["bounded-swap", "/strategies?create=1&template=restricted-swap-v2"], ["vault-allocation", "/trade"], ["lending", "/strategies?create=1&template=debt-protection-v1"]]);
  assert.deepEqual(on.testnet.management.map((entry) => [entry.id, entry.handoff?.id ?? null]), [["hosted-ai", null], ["byo-ai", "connect"], ["rule-based", "strategy"], ["manual", "supply"]]);
  assert.deepEqual(on.testnet.management.filter((entry) => entry.embedsMcpOnboarding).map((entry) => entry.id), ["byo-ai"], "Connect onboarding belongs to one branch only");
  assert.ok(on.testnet.management.every((entry) => entry.continuousMonitoringActive === false), "nothing monitors continuously");
  // Funding: no page shows a receiving address for a transfer, and the bank route is planned.
  assert.deepEqual(on.testnet.funding.map((entry) => [entry.id, entry.activatable]), [["wallet", true], ["crypto-transfer", false], ["bridge-sepa", false]]);
  assert.equal(on.testnet.funding.find((entry) => entry.id === "bridge-sepa")?.status, "planned");
});

test("every testnet token the matrix calls executable is a token of the testnet manifests this app loads", () => {
  const v1State = resolveManifest(1952, RAW_MANIFESTS["1952"]);
  assert.equal(v1State.state, "deployed");
  const v1 = v1State.state === "deployed" ? v1State.manifest : null;
  const v2 = parseExpansionManifest(RAW_CONFIG.expansion.byChain["1952"], "expansion/1952.json");
  assert.equal(v2.status, "ok");
  const manifestAddresses = new Set([...Object.values(v1?.contracts ?? {}), ...(v2.status === "ok" ? Object.values(v2.value.tokens).map((token) => token.address) : [])].map((address) => address.toLowerCase()));
  const bindings = testnetTokenBindings();
  const executable = matrix.assets.filter((asset) => asset.status === "executable-testnet-demo");
  assert.ok(executable.length >= 3);
  for (const asset of executable) {
    assert.equal(asset.chainId, 1952, asset.id);
    const bound = bindings[asset.id];
    assert.ok(bound, `${asset.id} is not bound to a manifest token`);
    assert.ok(manifestAddresses.has(bound.toLowerCase()), `${asset.id} is bound to ${bound}, which no testnet manifest lists`);
    // The matrix carries a placeholder for these addresses today. Once it carries real ones they must be the manifests'.
    assert.ok(/^0x0{40}$/.test(asset.address ?? "") || asset.address?.toLowerCase() === bound.toLowerCase(), `${asset.id}: the matrix says ${asset.address}, the manifest says ${bound}`);
  }
  assert.equal(new Set(executable.map((asset) => bindings[asset.id]?.toLowerCase())).size, executable.length, "no two assets share one token");
  // What the build shows uses those addresses, never the placeholder.
  if (realContext().lending) for (const asset of CAPABILITIES.testnet.assets.filter((entry) => entry.status === "executable-testnet-demo")) assert.ok(asset.address && !/^0x0{40}$/.test(asset.address), asset.id);
});

test("a price is offered only where the app reads one, and says which", () => {
  const on = buildCapabilities(matrix, everythingOn);
  assert.deepEqual(on.testnet.assets.filter((asset) => asset.priceSource !== null).map((asset) => [asset.id, asset.priceSource]), [["xlayer-1952:mcol", "testnet-mock-price"]]);
  assert.deepEqual(on.mainnet.assets.filter((asset) => asset.priceSource !== null).map((asset) => [asset.symbol, asset.priceSource]), [["USDC", "okx-indicative-quote"], ["WOKB", "okx-indicative-quote"]]);
  assert.ok(buildCapabilities(matrix, { ...everythingOn, okxQuote: false }).mainnet.assets.every((asset) => asset.priceSource === null));
  assert.ok(buildCapabilities(matrix, { ...everythingOn, lending: false }).testnet.assets.every((asset) => asset.priceSource === null));
});

test("fiat is not a stablecoin and a tokenized security is not a share: each says what it is", () => {
  const assets = CAPABILITIES.testnet.assets;
  const fiat = assets.filter((asset) => asset.assetClass === "fiat");
  const stable = assets.filter((asset) => asset.assetClass === "stablecoin");
  const securities = assets.filter((asset) => asset.assetClass === "tokenized-security");
  assert.ok(fiat.length > 0 && stable.length > 0 && securities.length > 0);
  for (const asset of fiat) assert.match(asset.classNote ?? "", /not a stablecoin/);
  for (const asset of stable) assert.match(asset.classNote ?? "", /not money at a bank/);
  for (const asset of securities) assert.match(asset.classNote ?? "", /not the share itself/);
  for (const asset of [...fiat, ...securities]) assert.equal(asset.activatable, false, asset.id);
  assert.ok(assets.every((asset) => !/planned/i.test(asset.label)), "the status chip says Planned, the name does not repeat it");
});
