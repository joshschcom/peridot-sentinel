import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PORTFOLIO_CAPABILITIES,
  PORTFOLIO_SCHEMA_VERSION,
  evaluatePortfolioFeasibility,
  importPortfolioConfig,
  planWalletFundingDelta,
  portfolioConfigHash,
  validatePortfolioConfig,
} from './portfolio.ts'

const VALID_MAINNET_DRAFT = {
  schema: PORTFOLIO_SCHEMA_VERSION,
  id: 'founder-core-xlayer',
  name: 'Founder Core X Layer',
  displayCurrency: 'USD',
  allocations: [
    { assetId: 'xlayer-196:usdc', weightBps: 6000, strategyCategory: 'bounded-swap' },
    { assetId: 'xlayer-196:wokb', weightBps: 4000, strategyCategory: 'bounded-swap' },
  ],
  unallocatedReserveBps: 0,
  strategy: {
    mode: 'custom',
    categories: ['bounded-swap'],
    importedStrategyHashes: [],
  },
  automation: {
    rebalancingEnabled: false,
    checkCadence: 'manual',
    maxDriftBps: 500,
    rewardCompounding: false,
    debtProtection: false,
    maxTransactionCostBps: 100,
    approvedProtocols: ['uniswap-v3-xlayer'],
    minLiquidReserveBps: 1000,
    leverageOptIn: false,
    leverageRiskAcknowledged: false,
  },
  management: {
    method: 'byo-ai',
    autonomyMode: 'bounded-independent',
    permissionDurationHours: 24,
    operationIntents: [
      { operation: 'SWAP', assetId: 'xlayer-196:wokb', maxPerCallDisplay: '0.05', cumulativeLimitDisplay: '0.05' },
    ],
  },
  funding: {
    method: 'wallet',
    targetAmountDisplay: '10.00',
    boundPlan: null,
  },
  activationState: 'pending-funding',
}

test('validates versioned portfolio config, computes deterministic hash, and never grants authority on import', () => {
  const imported = importPortfolioConfig(JSON.stringify(VALID_MAINNET_DRAFT))
  assert.equal(imported.grantsAuthority, false)
  assert.match(imported.hash, /^0x[0-9a-f]{64}$/)
  assert.equal(imported.hash, portfolioConfigHash(VALID_MAINNET_DRAFT))

  const report = evaluatePortfolioFeasibility(imported.config, 'mainnet')
  assert.equal(report.canSaveUnfundedDraft, true)
  assert.equal(report.closedPilotOnly, true)
  assert.equal(report.requiresWalletForExecution, true)
  assert.deepEqual(report.underlyingAccountsInvolved, ['MainnetSentinelAccount'])
  assert.deepEqual(report.plannedComponents, [])
})

test('rejects duplicate asset identities, non-100% totals, authority fields, and unacknowledged leverage', () => {
  const duplicate = structuredClone(VALID_MAINNET_DRAFT)
  duplicate.allocations = [
    { assetId: 'xlayer-196:usdc', weightBps: 5000 },
    { assetId: 'xlayer-196:usdc', weightBps: 5000 },
  ]
  assert.throws(() => validatePortfolioConfig(duplicate), /Duplicate asset identity/)

  const badSum = structuredClone(VALID_MAINNET_DRAFT)
  badSum.unallocatedReserveBps = 500
  assert.throws(() => validatePortfolioConfig(badSum), /must equal 10000 bps/)

  const withGrant = { ...VALID_MAINNET_DRAFT, grant: { operator: '0x1111111111111111111111111111111111111111' } }
  assert.throws(() => validatePortfolioConfig(withGrant), /authority or secret field/)

  const unackedLeverage = structuredClone(VALID_MAINNET_DRAFT)
  unackedLeverage.strategy.categories = ['lending-loops']
  assert.throws(() => validatePortfolioConfig(unackedLeverage), /explicit opt-in and risk acknowledgement/)
})

test('distinguishes fiat vs stablecoin, tokenized securities vs shares, and planned components honestly', () => {
  const mixed = structuredClone(VALID_MAINNET_DRAFT)
  mixed.allocations = [
    { assetId: 'xlayer-196:usdc', weightBps: 4000 },
    { assetId: 'fiat:eur', weightBps: 3000 },
    { assetId: 'rwa:tokenized-sp500', weightBps: 3000 },
  ]
  mixed.funding = { method: 'bridge-sepa', targetAmountDisplay: '100.00', boundPlan: null }
  const report = evaluatePortfolioFeasibility(validatePortfolioConfig(mixed), 'mainnet')
  assert.equal(report.canExecuteNow, false)
  assert.ok(report.plannedAssetIds.includes('fiat:eur'))
  assert.ok(report.plannedAssetIds.includes('rwa:tokenized-sp500'))
  assert.ok(report.plannedComponents.some((c) => c.includes('Bridge')))
  assert.ok(report.disclosures.some((d) => d.includes('sovereign fiat')))
  assert.ok(report.disclosures.some((d) => d.includes('tokenized security')))
})

test('delta-minimal wallet funding planner keeps existing target assets without unnecessary sell-and-repurchase', () => {
  // Already holding $60 USDC + $40 WOKB matches 60%/40% target -> zero trades needed!
  const exact = planWalletFundingDelta(
    validatePortfolioConfig(VALID_MAINNET_DRAFT),
    { 'xlayer-196:usdc': 6000n, 'xlayer-196:wokb': 4000n },
    0n,
  )
  assert.deepEqual(
    exact.map((r) => ({ id: r.assetId, action: r.action, delta: r.deltaCents })),
    [
      { id: 'xlayer-196:usdc', action: 'keep', delta: 0n },
      { id: 'xlayer-196:wokb', action: 'keep', delta: 0n },
    ],
  )

  // Holding $60 USDC + $0 WOKB + adding $40 cash -> keep all $60 USDC (0 delta), buy $40 WOKB!
  const topUp = planWalletFundingDelta(
    validatePortfolioConfig(VALID_MAINNET_DRAFT),
    { 'xlayer-196:usdc': 6000n, 'xlayer-196:wokb': 0n },
    4000n,
  )
  assert.deepEqual(
    topUp.map((r) => ({ id: r.assetId, action: r.action, delta: r.deltaCents })),
    [
      { id: 'xlayer-196:usdc', action: 'keep', delta: 0n },
      { id: 'xlayer-196:wokb', action: 'buy', delta: 4000n },
    ],
  )
})

test('authoritative capability matrix covers all 8 asset categories, 9 activation states, and 13 docs sections', () => {
  assert.equal(PORTFOLIO_CAPABILITIES.assetCategories.length, 8)
  assert.equal(PORTFOLIO_CAPABILITIES.activationStates.length, 9)
  assert.equal(PORTFOLIO_CAPABILITIES.docsSections.length, 13)
  const byoAi = PORTFOLIO_CAPABILITIES.managementMethods.find((m) => m.id === 'byo-ai')
  const hostedAi = PORTFOLIO_CAPABILITIES.managementMethods.find((m) => m.id === 'hosted-ai')
  assert.equal(byoAi?.embedsMcpOnboarding, true)
  assert.equal(hostedAi?.embedsMcpOnboarding, false)
  assert.equal(hostedAi?.status, 'planned')
  assert.equal(PORTFOLIO_CAPABILITIES.runtimeChoices.length, 5)
  assert.equal(PORTFOLIO_CAPABILITIES.alphaOpportunityCategories.length, 8)
})

test('validates optional Alpha allocation, enforces isolatedAccountRequired, and blocks autonomous unknown-token execution', () => {
  const withAlpha = structuredClone(VALID_MAINNET_DRAFT)
  withAlpha.management.runtimeChoice = 'external-user-runtime'
  withAlpha.alphaAllocation = {
    enabled: true,
    maxCapitalDisplay: '25.00',
    maxPositionSizeBps: 2500,
    allowedAssetIds: ['xlayer-196:usdc', 'xlayer-196:wokb'],
    allowedChainIds: [196],
    opportunityCategories: ['trending-tokens', 'lending-opportunities'],
    minTokenAgeHours: 72,
    minExecutableLiquidityUsd: 100000,
    maxTopHolderConcentrationBps: 1500,
    maxExecutionLossBps: 100,
    maxTurnoverBps: 2000,
    stopLossBps: 500,
    takeProfitBps: 1500,
    executionMode: 'bounded-independent',
    isolatedAccountRequired: true,
  }
  const validated = validatePortfolioConfig(withAlpha)
  const report = evaluatePortfolioFeasibility(validated, 'mainnet')
  assert.equal(report.canExecuteNow, false)
  assert.ok(report.plannedComponents.some((c) => c.includes('newly discovered/unverified tokens')))
  assert.ok(report.disclosures.some((d) => d.includes('not guaranteed execution prices')))
  assert.ok(report.disclosures.some((d) => d.includes('does not automatically establish continuous monitoring')))

  const nonIsolated = structuredClone(withAlpha)
  nonIsolated.alphaAllocation.isolatedAccountRequired = false
  assert.throws(() => validatePortfolioConfig(nonIsolated), /isolatedAccountRequired must be true/)
})
