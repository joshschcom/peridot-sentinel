import assert from "node:assert/strict";
import { test } from "node:test";
import { PORTFOLIO_CAPABILITIES } from "../../../../../packages/strategy-sdk/portfolio.ts";
import {
  BPS_TOTAL,
  DEFAULT_AUTOMATION,
  type DraftAllocation,
  PORTFOLIO_SCHEMA_VERSION,
  type PortfolioDraft,
  addDraftAsset,
  allocationProblem,
  bpsFromAmounts,
  candidateConfig,
  draftId,
  emptyDraft,
  evaluatePortfolioFeasibility,
  evenBps,
  formatMoney,
  importPortfolioConfig,
  moneyText,
  optInProblem,
  parseMoney,
  parsePercent,
  percentText,
  readDraft,
  serialiseDraft,
  splitByWeights,
  sumBps,
  toPortfolioConfig,
  unassignedBps,
  usdE18ToCents,
  validatePortfolioConfig,
  walletFunding,
} from "./plan.ts";

const MCOL = "xlayer-1952:mcol";
const MUSDC = "xlayer-1952:musdc";
const MWOKB = "xlayer-1952:mwokb";
const KNOWN = PORTFOLIO_CAPABILITIES.assets.map((asset) => asset.id);
const HASH = `0x${"cd".repeat(32)}` as const;
const hold = (assetId: string, weightBps: number): DraftAllocation => ({ assetId, weightBps, strategy: { choice: "hold" } });
const base = (): PortfolioDraft => ({ ...emptyDraft("testnet", "t1"), name: "Core", allocations: [hold(MUSDC, 6000), hold(MWOKB, 4000)] });
const config = (draft: PortfolioDraft) => {
  const result = toPortfolioConfig(draft);
  assert.ok(result.ok, result.ok ? "" : result.error);
  return result.config;
};
const refusal = (draft: PortfolioDraft) => {
  const result = toPortfolioConfig(draft);
  assert.equal(result.ok, false);
  return result.ok ? "" : result.error;
};

test("the three testnet tokens the tests use are in the SDK's matrix", () => {
  for (const id of [MCOL, MUSDC, MWOKB]) assert.ok(KNOWN.includes(id), id);
});

test("allocation math is exact integer arithmetic", () => {
  assert.equal(sumBps(base().allocations), BPS_TOTAL);
  assert.equal(unassignedBps(base()), 0);
  assert.equal(unassignedBps({ allocations: [hold(MUSDC, 2500)], reserveBps: 500 }), 7000);
  assert.deepEqual(evenBps(3), [3334, 3333, 3333]);
  assert.equal(evenBps(7).reduce((sum, bps) => sum + bps, 0), BPS_TOTAL);
  assert.deepEqual(evenBps(3, 9000), [3000, 3000, 3000]);
  assert.deepEqual(evenBps(0), []);
  // Largest remainder: the parts always add up to the whole, and the largest fractions get the spare units.
  assert.deepEqual(splitByWeights(100n, [1n, 1n, 1n]), [34n, 33n, 33n]);
  assert.deepEqual(splitByWeights(10n, [6000n, 3000n, 1000n]), [6n, 3n, 1n]);
  assert.deepEqual(splitByWeights(7n, [5n, 3n, 2n]), [4n, 2n, 1n]);
  assert.deepEqual(splitByWeights(5n, [0n, 0n]), [0n, 0n]);
  const huge = splitByWeights(10n ** 30n + 7n, [3333n, 3333n, 3334n]);
  assert.equal(huge.reduce((sum, part) => sum + part, 0n), 10n ** 30n + 7n);
  assert.throws(() => splitByWeights(-1n, [1n]));
  assert.deepEqual(bpsFromAmounts([1n, 1n, 1n]), [3334, 3333, 3333]);
  assert.deepEqual(bpsFromAmounts([750_000000n, 250_000000n]), [7500, 2500]);
  assert.deepEqual(bpsFromAmounts([0n, 0n]), [0, 0]);
});

test("percent and money text never pass through a float", () => {
  assert.equal(parsePercent("12.5"), 1250);
  assert.equal(parsePercent("33.33"), 3333);
  assert.equal(parsePercent("100"), 10_000);
  assert.equal(parsePercent(" 0.01 "), 1);
  for (const bad of ["", "-1", "100.01", "101", "12.345", "1e2", "12,5", "abc", "1.", ".5"]) assert.equal(parsePercent(bad), null, bad);
  assert.equal(percentText(1250), "12.5");
  assert.equal(percentText(3333), "33.33");
  assert.equal(percentText(5000), "50");
  assert.equal(percentText(1), "0.01");
  assert.equal(percentText(-250), "-2.5");
  assert.equal(parseMoney("1250.5"), 125_050n);
  assert.equal(parseMoney("0.1"), 10n);
  assert.equal(parseMoney("999999999999999"), 99_999_999_999_999_900n);
  for (const bad of ["", "1.234", "1e3", "-5", "1,000", "0x10", ".5", "1."]) assert.equal(parseMoney(bad), null, bad);
  assert.equal(moneyText(125_050n), "1250.50");
  assert.equal(moneyText(5n), "0.05");
  assert.equal(formatMoney(125_050n, "USD"), "$1,250.50");
  assert.equal(formatMoney(123_456_789_012n, "EUR"), "€1,234,567,890.12");
  assert.equal(formatMoney(-5n, "USD"), "−$0.05");
  assert.equal(usdE18ToCents(1_999_999_999_999_999_999n), 199n, "rounded down, never up");
});

test("a complete draft becomes a plan the SDK validates; the SDK is the judge", () => {
  const result = toPortfolioConfig(base());
  assert.ok(result.ok);
  assert.equal(result.config.schema, PORTFOLIO_SCHEMA_VERSION);
  assert.equal(result.grantsAuthority, false);
  assert.match(result.hash, /^0x[0-9a-f]{64}$/);
  assert.deepEqual(validatePortfolioConfig(result.config), result.config);
  assert.equal(result.config.activationState, "pending-funding");
  assert.equal(result.config.funding, null);
  assert.deepEqual(result.config.management, { method: "manual", autonomyMode: "read-only", permissionDurationHours: 0, operationIntents: [] }, "the plan drafts no operation and no duration");
  // The form's own message and the SDK's refusal agree on what is incomplete.
  assert.equal(allocationProblem(base()), null);
  const withWeight = (weightBps: number) => ({ ...base(), allocations: [hold(MUSDC, weightBps), hold(MWOKB, 4000)] });
  for (const weight of [6000.5, -1, 0, 10_001, Number.NaN]) assert.match(refusal(withWeight(weight)), /weightBps|must equal 10000/, String(weight));
  assert.match(refusal(withWeight(7000)), /must equal 10000 bps/);
  assert.ok(allocationProblem(withWeight(7000))?.includes("Take 10% off"));
  assert.ok(allocationProblem(withWeight(0))?.includes("weight"));
  assert.match(refusal({ ...base(), allocations: [] }), /1 to 20 asset allocations/);
  assert.ok(allocationProblem({ allocations: [], reserveBps: 0 }));
  assert.match(refusal({ ...base(), name: "  " }), /name/);
  assert.match(refusal({ ...base(), name: "my secret plan" }), /name/, "the SDK refuses key-like words in a name");
  assert.match(refusal({ ...base(), id: "X" }), /id/);
});

test("100% or an explicit reserve: nothing in between", () => {
  const short = { ...base(), allocations: [hold(MUSDC, 5000), hold(MWOKB, 4000)] };
  assert.match(refusal(short), /must equal 10000 bps/);
  assert.ok(allocationProblem(short)?.includes("10% is not allocated"));
  assert.equal(config({ ...short, reserveBps: 1000 }).unallocatedReserveBps, 1000);
  assert.equal(allocationProblem({ ...short, reserveBps: 1000 }), null);
  assert.match(refusal({ ...short, reserveBps: 900 }), /must equal 10000 bps/);
  assert.match(refusal({ ...short, reserveBps: 1100 }), /must equal 10000 bps/);
  assert.match(refusal({ ...short, reserveBps: -1000 }), /unallocatedReserveBps/);
});

test("one asset, one weight: a duplicate asset identity and an unknown asset are refused", () => {
  assert.match(refusal({ ...base(), allocations: [hold(MUSDC, 5000), hold(MUSDC, 5000)] }), /Duplicate asset identity/);
  assert.match(refusal({ ...base(), allocations: [hold(MUSDC, 5000), hold("xlayer-1952:doge", 5000)] }), /Unknown assetId/);
  assert.match(refusal({ ...base(), allocations: [hold(MUSDC, 5000), hold(MUSDC.toUpperCase(), 5000)] }), /Unknown assetId/, "an id in another letter case is not a second asset: it is no asset");
  // A stored draft cannot bring a duplicate or an unknown asset back in.
  const stored = JSON.stringify({ ...base(), allocations: [hold(MUSDC, 5000), hold(MUSDC, 2000), hold("xlayer-1952:doge", 3000), hold(MWOKB, 3000)] });
  assert.deepEqual(readDraft(stored, KNOWN)?.allocations.map((entry) => [entry.assetId, entry.weightBps]), [[MUSDC, 5000], [MWOKB, 3000]]);
});

test("an unknown strategy is refused", () => {
  const withStrategy = (strategy: unknown) => ({ ...base(), allocations: [hold(MUSDC, 6000), { assetId: MWOKB, weightBps: 4000, strategy: strategy as DraftAllocation["strategy"] }] });
  assert.match(refusal(withStrategy({ choice: "planned", category: "teleport" })), /Unknown strategyCategory/);
  assert.match(refusal(withStrategy({ choice: "import", category: "lending", templateHash: "0x1234" })), /strategyTemplateHash/);
  assert.match(refusal(withStrategy({ choice: "curated", category: "lending", profile: "debt-protection-v1", templateHash: HASH.toUpperCase() })), /strategyTemplateHash/);
  const curated = config(withStrategy({ choice: "curated", category: "bounded-swap", profile: "restricted-swap-v2", templateHash: HASH }));
  assert.deepEqual(curated.allocations[1], { assetId: MWOKB, weightBps: 4000, strategyCategory: "bounded-swap", strategyTemplateHash: HASH });
  assert.equal(curated.strategy.mode, "curated");
  assert.deepEqual(curated.strategy.categories, ["hold", "bounded-swap"]);
  assert.equal(config(withStrategy({ choice: "custom", category: "lending", profile: "debt-protection-v1" })).strategy.mode, "custom");
  assert.equal(config(withStrategy({ choice: "planned", category: "yield-farming" })).strategy.mode, "hold", "a planned category is not a strategy that exists");
  // A stored draft with a strategy it cannot name falls back to "hold": it never guesses one.
  const stored = readDraft(JSON.stringify(withStrategy({ choice: "curated", category: "get-rich", profile: "x", templateHash: HASH })), KNOWN);
  assert.deepEqual(stored?.allocations[1]?.strategy, { choice: "hold" });
});

test("leverage and lending loops are separate opt-ins, and each needs its own acknowledgement", () => {
  const withAutomation = (automation: Partial<PortfolioDraft["automation"]>) => ({ ...base(), automation: { ...DEFAULT_AUTOMATION, ...automation } });
  const refusedForRisk = /Leverage and lending loops require separate explicit opt-in and risk acknowledgement/;
  assert.equal(config(base()).automation.leverageRiskAcknowledged, false);
  assert.match(refusal(withAutomation({ leverageOptIn: true })), refusedForRisk);
  assert.ok(optInProblem({ ...DEFAULT_AUTOMATION, leverageOptIn: true })?.includes("leverage"));
  assert.equal(config(withAutomation({ leverageOptIn: true, leverageAck: true })).automation.leverageOptIn, true);
  assert.match(refusal(withAutomation({ loopsOptIn: true })), refusedForRisk);
  assert.ok(optInProblem({ ...DEFAULT_AUTOMATION, loopsOptIn: true })?.includes("lending-loop"));
  const loops = config(withAutomation({ loopsOptIn: true, loopsAck: true }));
  assert.ok(loops.strategy.categories.includes("lending-loops"));
  assert.equal(loops.automation.leverageOptIn, false, "opting in to loops does not opt in to leverage");
  // One acknowledgement does not cover the other.
  assert.match(refusal(withAutomation({ leverageOptIn: true, leverageAck: true, loopsOptIn: true })), refusedForRisk);
  assert.match(refusal(withAutomation({ leverageOptIn: true, loopsOptIn: true, loopsAck: true })), refusedForRisk);
  assert.equal(config(withAutomation({ leverageOptIn: true, leverageAck: true, loopsOptIn: true, loopsAck: true })).automation.leverageRiskAcknowledged, true);
  assert.equal(optInProblem({ ...DEFAULT_AUTOMATION, leverageOptIn: true, leverageAck: true, loopsOptIn: true, loopsAck: true }), null);
  // An acknowledgement without its opt-in is nothing, also in a stored draft.
  assert.equal(config(withAutomation({ leverageAck: true, loopsAck: true })).automation.leverageRiskAcknowledged, false);
  assert.equal(readDraft(JSON.stringify(withAutomation({ leverageAck: true })), KNOWN)?.automation.leverageAck, false);
  // A per-allocation category that needs the opt-in is refused without it.
  const leveraged = { ...base(), allocations: [hold(MUSDC, 6000), { assetId: MWOKB, weightBps: 4000, strategy: { choice: "planned" as const, category: "leveraged-trading" as const } }] };
  assert.match(refusal(leveraged), refusedForRisk);
  assert.match(refusal({ ...leveraged, automation: { ...DEFAULT_AUTOMATION, loopsOptIn: true, loopsAck: true } }), refusedForRisk, "a loop acknowledgement cannot authorize a leveraged strategy");
  assert.equal(config({ ...leveraged, automation: { ...DEFAULT_AUTOMATION, leverageOptIn: true, leverageAck: true } }).allocations[1]?.strategyCategory, "leveraged-trading");
});

const AUTHORITY_KEY = /^(operator|operatorKey|signer|signature|signedTx|allowance|approval|grant|grants|autoGrant|privateKey|private_key|mnemonic|seedPhrase|calldata|recipient|owner|account)$/;
const keysOf = (text: string): Set<string> => {
  const keys = new Set<string>();
  JSON.parse(text, (key, value) => (keys.add(key), value));
  return keys;
};

test("importing a strategy into a plan grants nothing: the plan carries a category and a content hash, and no authority", () => {
  const draft: PortfolioDraft = { ...base(), imports: ['{"profile":"debt-protection-v1"}'], allocations: [hold(MUSDC, 6000), { assetId: MCOL, weightBps: 4000, strategy: { choice: "import", category: "lending", templateHash: HASH } }] };
  const result = toPortfolioConfig(draft);
  assert.ok(result.ok);
  assert.equal(result.grantsAuthority, false);
  assert.equal(result.config.strategy.mode, "import");
  assert.deepEqual(result.config.strategy.importedStrategyHashes, [HASH]);
  assert.deepEqual(result.config.allocations[1], { assetId: MCOL, weightBps: 4000, strategyCategory: "lending", strategyTemplateHash: HASH });
  assert.deepEqual(result.config.management.operationIntents, [], "no operation is drafted for the imported strategy");
  assert.equal(result.config.management.permissionDurationHours, 0);
  assert.equal(result.config.funding, null, "and no funding plan is bound to any recipient");
  for (const text of [JSON.stringify(result.config), JSON.stringify(candidateConfig(draft)), serialiseDraft(draft)]) {
    for (const key of keysOf(text)) assert.equal(AUTHORITY_KEY.test(key), false, key);
  }
  // The same text read back by the SDK still grants nothing.
  assert.equal(importPortfolioConfig(JSON.stringify(result.config)).grantsAuthority, false);
});

test("authority and secret fields cannot ride along: the SDK refuses them, and a draft never writes them", () => {
  const good = config(base()) as unknown as Record<string, unknown>;
  for (const field of ["signature", "grant", "grants", "approval", "privateKey", "mnemonic", "operatorKey", "calldata", "autoGrant", "signedTx"]) {
    assert.throws(() => importPortfolioConfig(JSON.stringify({ ...good, [field]: "0x01" })), /must not contain authority or secret field/, field);
    assert.throws(() => importPortfolioConfig(JSON.stringify({ ...good, automation: { ...(good.automation as object), [field]: true } })), /must not contain authority or secret field/, `nested ${field}`);
  }
  // A field the SDK does not list as forbidden is not carried either: the validated plan is rebuilt from known fields.
  const extra = importPortfolioConfig(JSON.stringify({ ...good, operator: "0x2c7E78e47deBC84eFac28D336f98d54b4c1FCE88", allowance: "1000" }));
  assert.deepEqual(extra.config, good);
  assert.equal(extra.grantsAuthority, false);
  // Whatever an object carries beyond a draft's own fields is not written to storage, and not read from it.
  const smuggled = { ...base(), operator: "0xabc", signature: "0xdead", allocations: base().allocations.map((entry) => ({ ...entry, allowance: "1000", grant: { budget: "5" } })), automation: { ...DEFAULT_AUTOMATION, permit: true } } as unknown as PortfolioDraft;
  assert.equal(serialiseDraft(smuggled), serialiseDraft(base()));
  assert.deepEqual(readDraft(JSON.stringify(smuggled), KNOWN), base());
});

test("a draft survives storage unchanged, and unreadable storage gives nothing", () => {
  const draft: PortfolioDraft = {
    ...base(),
    displayCurrency: "EUR",
    environment: "mainnet",
    reserveBps: 500,
    targetAmount: "1250.50",
    allocations: [hold(MUSDC, 5500), { assetId: MWOKB, weightBps: 4000, strategy: { choice: "curated", category: "bounded-swap", profile: "restricted-swap-v2", templateHash: HASH } }],
    automation: { ...DEFAULT_AUTOMATION, rebalancingEnabled: true, checkCadence: "weekly", maxDriftBps: 250, approvedProtocols: ["peridot-v1-testnet"], loopsOptIn: true, loopsAck: true },
    management: { method: "byo-ai", autonomyMode: "bounded-independent" },
    funding: "wallet",
    imports: ['{"a":1}'],
  };
  assert.deepEqual(readDraft(serialiseDraft(draft), KNOWN), draft);
  assert.equal(config(draft).funding?.targetAmountDisplay, "1250.50");
  assert.equal(config({ ...draft, targetAmount: "" }).funding?.targetAmountDisplay, "0", "no amount typed: none is invented");
  for (const bad of ["", "{", "[]", "null", JSON.stringify({ ...draft, version: 2 }), " ".repeat(200_000)]) assert.equal(readDraft(bad, KNOWN), null, bad.slice(0, 20));
  // Out-of-range values fall back to the defaults instead of being stored.
  const odd = readDraft(JSON.stringify({ ...draft, reserveBps: 12.5, targetAmount: "1e9", funding: "bank", automation: { ...draft.automation, maxDriftBps: 9, checkCadence: "hourly", approvedProtocols: ["peridot-v1-testnet", "anything"] }, management: { method: "robot", autonomyMode: "god" } }), KNOWN);
  assert.deepEqual([odd?.reserveBps, odd?.targetAmount, odd?.funding, odd?.automation.maxDriftBps, odd?.automation.checkCadence, odd?.automation.approvedProtocols, odd?.management], [0, "", null, 500, "manual", ["peridot-v1-testnet"], { method: "manual", autonomyMode: "read-only" }]);
  assert.match(draftId("Core Portfolio #1"), /^portfolio-coreportfolio1$/);
  assert.match(draftId(""), /^[a-z0-9][a-z0-9-]{2,63}$/);
});

test("feasibility comes from the SDK: a testnet plan of executable parts can run, anything planned cannot, mainnet is closed", () => {
  const testnet = evaluatePortfolioFeasibility(config(base()), "testnet");
  assert.equal(testnet.canExecuteNow, true);
  assert.equal(testnet.canSaveUnfundedDraft, true);
  assert.equal(testnet.requiresWalletForExecution, true);
  const planned = evaluatePortfolioFeasibility(config({ ...base(), allocations: [hold(MUSDC, 6000), hold("bitcoin:btc", 4000)] }), "testnet");
  assert.equal(planned.canExecuteNow, false);
  assert.deepEqual(planned.plannedAssetIds, ["bitcoin:btc"]);
  const mainnet = evaluatePortfolioFeasibility(config({ ...base(), allocations: [hold("xlayer-196:usdc", 6000), hold("xlayer-196:wokb", 4000)] }), "mainnet");
  assert.equal(mainnet.closedPilotOnly, true, "what runs on mainnet runs for the founder pilot only");
});

test("wallet funding: an asset on target is kept, the others move by their gap only", () => {
  const plan = config(base());
  const onTarget = walletFunding(plan, [{ assetId: MUSDC, valueCents: 60_000n }, { assetId: MWOKB, valueCents: 40_000n }]);
  assert.ok(onTarget.ok);
  assert.deepEqual(onTarget.rows.map((row) => [row.action, row.deltaCents]), [["keep", 0n], ["keep", 0n]]);
  // 600 / 150 held and 250 of new funds: the total is 1000, the first asset is already on target and is left alone.
  const partly = walletFunding(plan, [{ assetId: MUSDC, valueCents: 60_000n }, { assetId: MWOKB, valueCents: 15_000n }], 25_000n);
  assert.ok(partly.ok);
  assert.equal(partly.totalCents, 100_000n);
  assert.deepEqual(partly.rows.map((row) => [row.action, row.targetValueCents, row.deltaCents]), [["keep", 60_000n, 0n], ["buy", 40_000n, 25_000n]]);
  // Over and under: only the excess is reduced. Nothing is sold in full and bought back.
  const skewed = walletFunding(plan, [{ assetId: MUSDC, valueCents: 90_000n }, { assetId: MWOKB, valueCents: 10_000n }]);
  assert.ok(skewed.ok);
  assert.deepEqual(skewed.rows.map((row) => [row.action, row.deltaCents]), [["reduce", -30_000n], ["buy", 30_000n]]);
});

test("wallet funding: targets and reserve add up to the total; an unpriced holding gives no number; outside holdings are reported, not sold", () => {
  const thirds = config({ ...base(), reserveBps: 3334, allocations: [hold(MUSDC, 3333), hold(MWOKB, 3333)] });
  const result = walletFunding(thirds, [{ assetId: MUSDC, valueCents: 7n }], 1000n);
  assert.ok(result.ok);
  assert.equal(result.totalCents, 1007n);
  assert.equal(result.rows.reduce((sum, row) => sum + row.targetValueCents, 0n) + result.reserveCents, 1007n);
  assert.ok(result.reserveCents >= (1007n * 3334n) / 10_000n);

  const unpriced = walletFunding(config(base()), [{ assetId: MUSDC, valueCents: 600n }, { assetId: MWOKB, valueCents: null }]);
  assert.deepEqual([unpriced.ok, !unpriced.ok && unpriced.reason, !unpriced.ok && unpriced.reason === "unpriced" && unpriced.assetIds], [false, "unpriced", [MWOKB]]);

  const outside = walletFunding(config(base()), [{ assetId: MUSDC, valueCents: 600n }, { assetId: MWOKB, valueCents: 400n }, { assetId: "bitcoin:btc", valueCents: 5000n }, { assetId: "not-in-any-matrix", valueCents: null }]);
  assert.ok(outside.ok);
  assert.equal(outside.totalCents, 1000n, "what is outside the plan is not counted");
  assert.deepEqual(outside.outside, [{ assetId: "bitcoin:btc", valueCents: 5000n }, { assetId: "not-in-any-matrix", valueCents: null }]);
  assert.ok(outside.rows.every((row) => row.action === "keep"));

  const split = walletFunding(config(base()), [{ assetId: MUSDC, valueCents: 300n }, { assetId: MUSDC, valueCents: 300n }, { assetId: MWOKB, valueCents: 400n }]);
  assert.ok(split.ok && split.rows[0]?.currentValueCents === 600n, "two holdings of one asset are one holding");
  const negative = walletFunding(config(base()), [{ assetId: MUSDC, valueCents: -1n }]);
  assert.equal(!negative.ok && negative.reason, "invalid");
  const badDeposit = walletFunding(config(base()), [], -1n);
  assert.equal(!badDeposit.ok && badDeposit.reason, "invalid");
});

test("local persistence omits secret-like names and nonnumeric budget input", () => {
  const valid = { ...base(), name: "Travel fund" };
  assert.equal(JSON.parse(serialiseDraft(valid)).name, valid.name);
  for (const unsafe of ["0x" + "ab".repeat(32), "ab".repeat(32), Array(12).fill("abandon").join(" ")]) {
    const draft = { ...valid, name: unsafe, targetAmount: unsafe };
    const saved = serialiseDraft(draft);
    assert.ok(!saved.includes(unsafe));
    assert.equal(JSON.parse(saved).targetAmount, "");
    assert.notEqual(readDraft(JSON.stringify(draft), KNOWN)?.name, unsafe);
  }
});

test("adding assets preserves a usable allocation, the explicit reserve and prior strategy choices", () => {
  const first = addDraftAsset(emptyDraft(), MUSDC);
  const two = addDraftAsset(first, MCOL);
  assert.deepEqual(two.allocations.map((row) => row.weightBps), [5000, 5000]);
  assert.equal(addDraftAsset(two, MUSDC), two);
  const weighted = { ...base(), reserveBps: 1000, allocations: [hold(MCOL, 8999), hold(MUSDC, 1)] };
  const three = addDraftAsset(weighted, MWOKB);
  assert.deepEqual(three.allocations.map((row) => row.weightBps), [5999, 1, 3000]);
  assert.equal(three.reserveBps, 1000);
  assert.equal(allocationProblem(three), null);
  const partial = { ...base(), allocations: [hold(MCOL, 3000)], reserveBps: 1000 };
  assert.deepEqual(addDraftAsset(partial, MUSDC).allocations.map((row) => row.weightBps), [3000, 6000]);
  const over = { ...two, reserveBps: 300 };
  assert.equal(addDraftAsset(over, MWOKB), over);
});

test("Alpha and monitoring are optional version-one plan preferences and survive a draft round trip", () => {
  const ordinary = config(base());
  assert.equal(ordinary.alphaAllocation, undefined);
  assert.equal(ordinary.management.monitoringSchedule, undefined);
  const draft: PortfolioDraft = {
    ...base(), alpha: { maxCapitalDisplay: "50.00", maxPositionDisplay: "10.00", allowedChainIds: [1952], allowedAssetIds: [MCOL, MUSDC], categories: ["vaults", "trending"], minTokenAgeDays: 30, minExecutableLiquidityUsd: "1000", maxHolderConcentrationBps: 1000, maxExecutionLossBps: 100, maxDailyTurnoverBps: 1000, stopLossBps: null, takeProfitBps: null, mode: "read-only" },
    monitoring: { runtime: "deterministic", mode: "approval-required", intervalMinutes: 30 },
  };
  const restored = readDraft(serialiseDraft(draft), KNOWN);
  assert.deepEqual(restored?.alpha, draft.alpha);
  assert.deepEqual(restored?.monitoring, draft.monitoring);
  const converted = config(restored!);
  assert.deepEqual(converted.alphaAllocation, {
    enabled: true, isolatedAccountRequired: true, maxCapitalDisplay: "50.00", maxPositionSizeBps: 2000,
    allowedChainIds: [1952], allowedAssetIds: [MCOL, MUSDC], opportunityCategories: ["yield-vault-opportunities", "trending-tokens"],
    minTokenAgeHours: 720, minExecutableLiquidityUsd: 1000, maxTopHolderConcentrationBps: 1000,
    maxExecutionLossBps: 100, maxTurnoverBps: 1000, stopLossBps: null, takeProfitBps: null, executionMode: "read-only",
  });
  assert.equal(converted.management.runtimeChoice,"deterministic-runner");
  assert.deepEqual(converted.management.monitoringSchedule,{mode:"approval-required",intervalMinutes:30});
  assert.equal("alpha" in converted, false);
  assert.equal("monitoring" in converted, false);
  assert.deepEqual(config(restored!).management.operationIntents, []);
  assert.equal(toPortfolioConfig({ ...draft, alpha: { ...draft.alpha!, maxPositionDisplay: "51" } }).ok, false);
  const incomplete = readDraft(serialiseDraft({ ...draft, alpha: { ...draft.alpha!, maxCapitalDisplay: "" } }), KNOWN);
  assert.equal(incomplete?.alpha?.maxCapitalDisplay, "");
  const bad = readDraft(JSON.stringify({ ...draft, monitoring: { ...draft.monitoring, privateKey: "abcd" }, alpha: { ...draft.alpha, extra: "untrusted", maxCapitalDisplay: "untrusted" } }), KNOWN);
  assert.equal(bad?.monitoring, undefined);
  assert.equal(bad?.alpha?.maxCapitalDisplay, "");
  assert.equal("extra" in bad!.alpha!, false);
});

test("linked exit rules survive device resume and portfolio export without carrying operator authority", () => {
  const draft = base();
  draft.priceRules = [{
    id:"linked-test",assetId:MWOKB,kind:"oco",referenceMethod:"manual",referencePriceUsd:"50",
    takeProfit:{unit:"usd",value:"60"},stopLoss:{unit:"percent",value:"10"},size:{unit:"percent",value:"100"},
    destination:{assetId:MUSDC,strategy:"hold"},maxExecutionLossBps:50,response:"notify",recurrence:"once",expiresOn:null,
  }];
  const restored = readDraft(serialiseDraft(draft), KNOWN);
  assert.deepEqual(restored?.priceRules, draft.priceRules);
  const plan = toPortfolioConfig(restored!);
  assert.ok(plan.ok);
  assert.deepEqual(plan.config.priceRules, draft.priceRules);
  assert.deepEqual(plan.config.management.operationIntents, []);
  assert.equal(plan.grantsAuthority,false);
  const orphan = {...draft,allocations:[hold(MUSDC,10000)]};
  assert.equal(toPortfolioConfig(orphan).ok,false);
  assert.equal(readDraft(JSON.stringify(orphan),KNOWN),null);
  assert.throws(()=>serialiseDraft(orphan),/allocation/);
  assert.ok(!JSON.stringify(toPortfolioConfig(base())).includes("priceRules"));
});
