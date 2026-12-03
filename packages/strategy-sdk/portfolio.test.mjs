import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PORTFOLIO_CAPABILITIES,
  PORTFOLIO_SCHEMA_VERSION,
  evaluatePortfolioFeasibility,
  importPortfolioConfig,
  planWalletFundingDelta,
  priceLevelUsd,
  priceRuleDestinations,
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
  assert.equal(imported.hash, '0xfc14221cc11be06636e2130858359b0a62a0119b123efe398e2d30bf4fd34ed2')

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

test('authoritative capability matrix covers all 8 asset categories, 9 activation states, and the yield and price rules documentation', () => {
  assert.equal(PORTFOLIO_CAPABILITIES.assetCategories.length, 8)
  assert.equal(PORTFOLIO_CAPABILITIES.activationStates.length, 9)
  assert.equal(PORTFOLIO_CAPABILITIES.docsSections.length, 16)
  assert.ok(PORTFOLIO_CAPABILITIES.docsSections.some(section => section.slug === "yield-and-price-rules"))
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
  assert.equal(portfolioConfigHash(validated), '0x6a4cb0d52e36adf23f6d05d0c70e491dfbb3c1b8262aca79edc5a179d3ad276a')
  const report = evaluatePortfolioFeasibility(validated, 'mainnet')
  assert.equal(report.canExecuteNow, false)
  assert.ok(report.plannedComponents.some((c) => c.includes('newly discovered/unverified tokens')))
  assert.ok(report.disclosures.some((d) => d.includes('not guaranteed execution prices')))
  assert.ok(report.disclosures.some((d) => d.includes('does not automatically establish continuous monitoring')))

  const nonIsolated = structuredClone(withAlpha)
  nonIsolated.alphaAllocation.isolatedAccountRequired = false
  assert.throws(() => validatePortfolioConfig(nonIsolated), /isolatedAccountRequired must be true/)
})

test('monitoring schedule augments the selected runtime without changing authority or unscheduled legacy hashes', () => {
  const prior = structuredClone(VALID_MAINNET_DRAFT)
  prior.management.runtimeChoice = 'deterministic-runner'
  const source = structuredClone(prior)
  source.management.monitoringSchedule = { mode: 'advisory', intervalMinutes: 15 }
  const { config, grantsAuthority } = importPortfolioConfig(JSON.stringify(source))
  assert.equal(grantsAuthority, false)
  assert.deepEqual(config.management,source.management)
  assert.notEqual(portfolioConfigHash(config),portfolioConfigHash(prior))
  for (const change of [{intervalMinutes: 4},{intervalMinutes: 1441},{mode:'execute'},{authority:'grant'}]) {
    const candidate = structuredClone(source)
    Object.assign(candidate.management.monitoringSchedule,change)
    assert.throws(() => validatePortfolioConfig(candidate))
  }
  assert.throws(() => validatePortfolioConfig({...source,management:{...source.management,runtimeChoice:'none'}}))
  assert.throws(() => validatePortfolioConfig({...source,alpha:{},monitoring:{}}))
})

test('authoritative per-environment 4-axis capability flags and 7 consumer strategies enforce honest boundaries', () => {
  const cap = PORTFOLIO_CAPABILITIES
  assert.equal(cap.environmentExecutionAxes['mainnet-196'].chainId, 196)
  assert.equal(cap.environmentExecutionAxes['testnet-1952'].chainId, 1952)
  for (const p of cap.environmentExecutionAxes['mainnet-196'].products) {
    assert.equal(p.persistentHostedAutomation, false, `mainnet ${p.id} must keep persistentHostedAutomation=false`)
  }
  const borrow = cap.environmentExecutionAxes['mainnet-196'].products.find((p) => p.id === 'borrowing-and-leverage')
  assert.equal(borrow.ownerSignedOps, false)
  assert.equal(borrow.delegatedAgentExecution, false)
  assert.deepEqual(
    cap.consumerStrategies.map((s) => s.id),
    ['everyday-savings', 'passive-income', 'balanced-portfolio', 'stay-balanced', 'alpha-hunter', 'debt-protection', 'smart-yield'],
  )
  for (const s of cap.consumerStrategies) {
    assert.equal(s.autoRebalancingImplemented, false)
    assert.equal(s.crossAccountMigrationImplemented, false)
  }
})

const plannedExit = {
  id: 'exit-1', assetId: 'xlayer-196:wokb', kind: 'oco', referenceMethod: 'entry-price', referencePriceUsd: '100',
  takeProfit: { unit: 'percent', value: '10' }, stopLoss: { unit: 'usd', value: '93.50' },
  size: { unit: 'percent', value: '60' }, destination: { assetId: 'xlayer-196:usdc', strategy: 'spark-savings' },
  maxExecutionLossBps: 50, response: 'request-approval', recurrence: 'weekly-review', expiresOn: '2027-02-28',
}
const withExits = (...rules) => ({...VALID_MAINNET_DRAFT, priceRules: rules})

test('price rules round-trip as planning only and empty rules preserve the legacy hash', () => {
  const prior = portfolioConfigHash(VALID_MAINNET_DRAFT)
  assert.equal(portfolioConfigHash(withExits()), prior)
  const result = importPortfolioConfig(JSON.stringify(withExits(plannedExit)))
  assert.deepEqual(result.config.priceRules, [plannedExit])
  assert.equal(result.grantsAuthority, false)
  assert.notEqual(result.hash, prior)
  assert.equal(evaluatePortfolioFeasibility(result.config, 'testnet').canExecuteNow, false)
})

test('an OCO pair reserves once, then independent quantities and percentages share the same position', () => {
  const second = { ...plannedExit, id: 'exit-2', kind: 'take-profit', size: {unit:'quantity', value:'0.4', plannedPositionUnits:'1'} }
  delete second.stopLoss
  assert.doesNotThrow(() => validatePortfolioConfig(withExits(plannedExit, second)))
  assert.throws(() => validatePortfolioConfig(withExits(plannedExit, {...second, size:{...second.size, value:'0.400000000000000001'}})), /exceed/)
  assert.throws(() => validatePortfolioConfig(withExits(second, {...second, id:'other', size:{...second.size, plannedPositionUnits:'2'}})), /same planned position/)
  assert.throws(() => validatePortfolioConfig(withExits(plannedExit, {...plannedExit,id:'exit-3'})), /exceed/)
})

test('rejects invalid triggers, assets, sizes, responses, expiry, authorization fields and duplicate identifiers', () => {
  for (const patch of [
    { maxExecutionLossBps: 501 }, { maxExecutionLossBps: 0 }, { maxExecutionLossBps: 1.1 }, { id: 'bad id' }, { assetId:'solana:sol' }, { takeProfit:{unit:'usd',value:'90'} }, { stopLoss:{unit:'percent',value:'100'} },
    { referencePriceUsd:'0' }, { expiresOn:'2027-02-31' }, { response:'execute' }, { grant: {} }, { recurrence:'auto-trade' },
    { size:{unit:'quantity',value:'1'} }, { destination:{assetId:'solana:sol',strategy:'spark-savings'} },
    { size:{unit:'percent',value:'100.01'} }, { assetId:'xlayer-196:usdc',size:{unit:'quantity',value:'0.0000001',plannedPositionUnits:'1'} },
  ]) assert.throws(() => validatePortfolioConfig(withExits({...plannedExit,...patch})))
  assert.throws(() => validatePortfolioConfig(withExits(plannedExit,plannedExit)), /Duplicate/)
})

test('changing other planned uses does not turn a price rule reservation into a liquid balance', () => {
  const config = withExits(plannedExit)
  const report = evaluatePortfolioFeasibility(config, 'mainnet')
  assert.ok(report.disclosures.some(line => line.includes('WOKB') && line.includes('allocated strategy') && line.includes('operation budgets') && line.includes('unverified')))
  const free = structuredClone(config)
  free.allocations[1].strategyCategory = 'hold'
  free.management.operationIntents = []
  assert.ok(!evaluatePortfolioFeasibility(free, 'mainnet').disclosures.some(line => line.includes('share this asset')))
})

test('percentage diagrams display exact USD levels on both sides of the user reference', () => {
  assert.equal(priceLevelUsd('2000', {unit:'percent',value:'10'}, 'take-profit'), '2200')
  assert.equal(priceLevelUsd('2000', {unit:'percent',value:'5'}, 'stop-loss'), '1900')
  assert.equal(priceLevelUsd('0.000000000000000001', {unit:'percent',value:'0.01'}, 'take-profit'), '0.0000000000000000010001')
})

test('price rule proceeds stay distinct and in the source environment across validation and export', () => {
  const mainnet = 'xlayer-196:usdc', testnet = 'xlayer-1952:musdc', mock = 'xlayer-1952:mwokb', eth = 'ethereum-1:eth'
  assert.deepEqual(priceRuleDestinations(testnet).map(asset => asset.id).sort(), ['xlayer-1952:mcol', mock])
  assert.ok(priceRuleDestinations(mainnet).every(asset => asset.id !== mainnet && asset.assetClass !== 'testnet-mock'))
  const make = (assetId, target, strategy = 'hold') => ({
    ...withExits({...plannedExit, assetId, destination:{assetId:target,strategy}}),
    allocations:[{assetId,weightBps:10000}], management:{...VALID_MAINNET_DRAFT.management,operationIntents:[]},
  })
  for (const invalid of [make(eth,testnet),make(mock,mainnet,'spark-savings'),make(mock,mainnet,'aave-lending'),make(mainnet,mainnet),make(testnet,testnet)]) {
    assert.throws(() => importPortfolioConfig(JSON.stringify(invalid)), /different proceeds|source environment/)
  }
  for (const allowed of [make(mock,testnet), make(testnet,mock), make(mainnet,'xlayer-196:wokb'), make(eth,mainnet,'spark-savings')]) {
    const result = importPortfolioConfig(JSON.stringify(allowed))
    assert.deepEqual(result.config.priceRules, allowed.priceRules)
    assert.equal(result.grantsAuthority,false)
  }
  const mainnetReport = evaluatePortfolioFeasibility(make(eth,mainnet,'spark-savings'),'mainnet')
  assert.ok(mainnetReport.disclosures.some(line => line.includes('Cross-network plan') && line.includes('separate transfer route')))
  assert.ok(!evaluatePortfolioFeasibility(make(mock,testnet),'testnet').disclosures.some(line=>line.includes('Cross-network plan')))
})
