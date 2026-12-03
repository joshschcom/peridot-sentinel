import { priceRuleTransferNote, priceRuleOverlaps, validatePriceRules, type PriceRule } from './price-rules.ts'
export { priceRuleDestinations, priceRuleTransferNote, priceLevelUsd, priceRuleOverlaps, validatePriceRules, type PriceRule, type PriceThreshold } from './price-rules.ts'
import {wordlist} from '@scure/bip39/wordlists/english'
import {keccak256, stringToHex} from 'viem'
import capabilitiesJson from './portfolio-capabilities.json' with { type: 'json' }

export const PORTFOLIO_SCHEMA_VERSION = 'peridot.portfolio/v1' as const
export const PORTFOLIO_CAPABILITIES = capabilitiesJson

export type CapabilityStatus =
  | 'executable-mainnet-closed-pilot'
  | 'executable-testnet-demo'
  | 'read-only'
  | 'planned'

export type DisplayCurrency = 'USD' | 'EUR'
export type StrategyMode = 'hold' | 'curated' | 'import' | 'custom'
export type StrategyCategory =
  | 'hold'
  | 'bounded-swap'
  | 'vault-allocation'
  | 'lending'
  | 'yield-farming'
  | 'auto-compounding'
  | 'lending-loops'
  | 'concentrated-liquidity'
  | 'leveraged-trading'
  | 'custom-composition'
export type CheckCadence = 'manual' | 'daily' | 'weekly' | 'monthly'
export type ApprovedProtocol = 'uniswap-v3-xlayer' | 'spark-spusdc-xlayer' | 'peridot-v1-testnet'
export type ManagementMethod = 'hosted-ai' | 'byo-ai' | 'rule-based' | 'manual'
export type AutonomyMode = 'manual' | 'read-only' | 'advisory-monitoring' | 'approval-required' | 'bounded-independent'
export type RuntimeChoice =
  | 'none'
  | 'deterministic-runner'
  | 'hosted-sentinel-ai'
  | 'external-user-runtime'
  | 'sentinel-hosted-byo-model'
export type AlphaOpportunityCategory =
  | 'trending-tokens'
  | 'new-tokens'
  | 'volume-liquidity-changes'
  | 'smart-money-activity'
  | 'lending-opportunities'
  | 'yield-vault-opportunities'
  | 'portfolio-allocation-opportunities'
  | 'financial-risk-events'
export type OperationKind = 'SWAP' | 'VAULT_DEPOSIT' | 'VAULT_REDEEM' | 'AUTO_REPAY'

export interface AlphaAllocationConfig {
  enabled: boolean
  maxCapitalDisplay: string
  maxPositionSizeBps: number
  allowedAssetIds: string[]
  allowedChainIds: Array<196 | 1952 | 1 | 501>
  opportunityCategories: AlphaOpportunityCategory[]
  minTokenAgeHours: number
  minExecutableLiquidityUsd: number
  maxTopHolderConcentrationBps: number
  maxExecutionLossBps: number
  maxTurnoverBps: number
  stopLossBps?: number | null
  takeProfitBps?: number | null
  executionMode: 'read-only' | 'approval-required' | 'bounded-independent'
  isolatedAccountRequired: true
}
export type FundingRail = 'wallet' | 'crypto-transfer' | 'bridge-sepa'
export type ActivationState =
  | 'pending-funding'
  | 'partially-funded'
  | 'ready-to-allocate'
  | 'allocation-in-progress'
  | 'allocation-complete'
  | 'authorization-pending'
  | 'active'
  | 'paused'
  | 'recovery-required'

export interface PortfolioAllocation {
  assetId: string
  weightBps: number
  strategyCategory?: StrategyCategory
  strategyTemplateHash?: `0x${string}` | null
}

export interface OperationIntentDraft {
  operation: OperationKind
  assetId: string
  maxPerCallDisplay: string
  cumulativeLimitDisplay: string
}

export interface BoundFundingPlan {
  chainId: 196 | 1952
  recipient: `0x${string}`
  assets: Array<{ assetId: string; amountRaw: string }>
  expiryUnix: number
}

/**
 * Declarative, versioned portfolio configuration strictly separated from on-chain authorization.
 * Importing, editing, or saving a PortfolioConfig NEVER grants operator permissions or signing authority.
 */
export interface PortfolioConfig {
  schema: typeof PORTFOLIO_SCHEMA_VERSION
  id: string
  name: string
  displayCurrency: DisplayCurrency
  allocations: PortfolioAllocation[]
  unallocatedReserveBps: number
  strategy: {
    mode: StrategyMode
    categories: StrategyCategory[]
    importedStrategyHashes: `0x${string}`[]
  }
  automation: {
    rebalancingEnabled: boolean
    checkCadence: CheckCadence
    maxDriftBps: number
    rewardCompounding: boolean
    debtProtection: boolean
    maxTransactionCostBps: number
    approvedProtocols: ApprovedProtocol[]
    minLiquidReserveBps: number
    leverageOptIn: boolean
    leverageRiskAcknowledged: boolean
  }
  management: {
    method: ManagementMethod
    autonomyMode: AutonomyMode
    runtimeChoice?: RuntimeChoice
    monitoringSchedule?: { intervalMinutes: number; mode: 'advisory' | 'approval-required' | 'bounded-independent' }
    permissionDurationHours: number
    operationIntents: OperationIntentDraft[]
  }
  priceRules?: PriceRule[]
  alphaAllocation?: AlphaAllocationConfig | null
  funding?: {
    method: FundingRail
    targetAmountDisplay: string
    boundPlan?: BoundFundingPlan | null
  } | null
  activationState: ActivationState
}

export interface PortfolioFeasibilityReport {
  environment: 'mainnet' | 'testnet'
  canSaveUnfundedDraft: true
  canExecuteNow: boolean
  closedPilotOnly: boolean
  requiresWalletForExecution: true
  requiresFreshOnChainAuthorization: boolean
  underlyingAccountsInvolved: string[]
  executableAssetIds: string[]
  readOnlyAssetIds: string[]
  plannedAssetIds: string[]
  plannedComponents: string[]
  disclosures: string[]
}

export interface FundingDeltaItem {
  assetId: string
  currentValueCents: bigint
  targetValueCents: bigint
  deltaCents: bigint
  action: 'keep' | 'buy' | 'reduce'
}

const KNOWN_ASSETS = new Map(capabilitiesJson.assets.map((asset) => [asset.id, asset]))
const KNOWN_STRATEGIES = new Map(capabilitiesJson.strategyCategories.map((cat) => [cat.id, cat]))
const KNOWN_METHODS = new Map(capabilitiesJson.managementMethods.map((m) => [m.id, m]))
const KNOWN_FUNDING = new Map(capabilitiesJson.fundingRails.map((f) => [f.id, f]))
const ACTIVATION_STATES = new Set<string>(capabilitiesJson.activationStates.map((s) => s.id))
const STRATEGY_MODES = new Set<string>(['hold', 'curated', 'import', 'custom'])
const CADENCES = new Set<string>(['manual', 'daily', 'weekly', 'monthly'])
const PROTOCOLS = new Set<string>(['uniswap-v3-xlayer', 'spark-spusdc-xlayer', 'peridot-v1-testnet'])
const AUTONOMY_MODES = new Set<string>(['manual', 'read-only', 'advisory-monitoring', 'approval-required', 'bounded-independent'])
const RUNTIME_CHOICES = new Set<string>(capabilitiesJson.runtimeChoices.map((r) => r.id))
const ALPHA_CATEGORIES = new Set<string>(capabilitiesJson.alphaOpportunityCategories.map((c) => c.id))
const ALPHA_CHAINS = new Set<number>([196, 1952, 1, 501])
const OPERATIONS = new Set<string>(['SWAP', 'VAULT_DEPOSIT', 'VAULT_REDEEM', 'AUTO_REPAY'])
const SEED_WORDS = new Set(wordlist)

const FORBIDDEN_AUTHORITY_KEYS = new Set([
  'privateKey',
  'private_key',
  'mnemonic',
  'seedPhrase',
  'signature',
  'signedTx',
  'grant',
  'grants',
  'operatorKey',
  'calldata',
  'approval',
  'autoGrant',
])

const HASH_RE = /^0x[0-9a-f]{64}$/
const ADDR_RE = /^0x[0-9a-fA-F]{40}$/
const ID_RE = /^[a-z0-9][a-z0-9-]{2,63}$/
const DECIMAL_RE = /^[0-9]+(\.[0-9]{1,8})?$/
const CURRENCY_RE = /^[0-9]+(\.[0-9]{1,2})?$/
const RAW_AMOUNT_RE = /^[1-9][0-9]{0,77}$/

function fail(message: string): never {
  throw new Error(message)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isSafeName(value: string): boolean {
  if (value.trim() !== value || value.length === 0 || value.length > 80) return false
  if (/[<>]|0x[0-9a-f]{8,}|https?:\/\/|private[ -]?key|api[ -]?key|secret|mnemonic|seed phrase|sk-|AKIA/i.test(value)) {
    return false
  }
  let run = 0
  for (const word of value.toLowerCase().split(/[^a-z]+/)) {
    run = SEED_WORDS.has(word) ? run + 1 : 0
    if (run >= 12) return false
  }
  return true
}

function scanForbiddenKeys(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) scanForbiddenKeys(item)
    return
  }
  if (!isPlainObject(value)) return
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN_AUTHORITY_KEYS.has(k)) {
      fail(`Portfolio configuration must not contain authority or secret field "${k}"`)
    }
    scanForbiddenKeys(v)
  }
}

export function canonicalPortfolioJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalPortfolioJson).join(',') + ']'
  if (isPlainObject(value)) {
    return (
      '{' +
      Object.keys(value)
        .sort()
        .filter((k) => value[k] !== undefined)
        .map((k) => JSON.stringify(k) + ':' + canonicalPortfolioJson(value[k]))
        .join(',') +
      '}'
    )
  }
  return JSON.stringify(value)
}

export function portfolioConfigHash(config: PortfolioConfig): `0x${string}` {
  const validated = validatePortfolioConfig(config)
  return keccak256(stringToHex(canonicalPortfolioJson(validated)))
}

/** Validate the isolated Alpha allocation independently, using the same rules as a complete portfolio. */
export function validateAlphaAllocationConfig(value: unknown): AlphaAllocationConfig {
  if (!isPlainObject(value)) fail('alphaAllocation must be an object or null')
  scanForbiddenKeys(value)
  const al = value
  if (typeof al.enabled !== 'boolean') fail('alphaAllocation.enabled must be boolean')
  if (typeof al.maxCapitalDisplay !== 'string' || !CURRENCY_RE.test(al.maxCapitalDisplay)) {
    fail('Invalid alphaAllocation.maxCapitalDisplay')
  }
  if (typeof al.maxPositionSizeBps !== 'number' || !Number.isSafeInteger(al.maxPositionSizeBps) || al.maxPositionSizeBps < 50 || al.maxPositionSizeBps > 10000) {
    fail('Invalid alphaAllocation.maxPositionSizeBps')
  }
  if (!Array.isArray(al.allowedAssetIds) || al.allowedAssetIds.length > 20) fail('Invalid alphaAllocation.allowedAssetIds')
  const allowedAssetIds = al.allowedAssetIds.map((id) => {
    if (typeof id !== 'string' || !KNOWN_ASSETS.has(id)) fail(`Unknown alpha assetId "${String(id)}"`)
    return id
  })
  if (!Array.isArray(al.allowedChainIds) || al.allowedChainIds.length > 6) fail('Invalid alphaAllocation.allowedChainIds')
  const allowedChainIds = al.allowedChainIds.map((cid) => {
    if (typeof cid !== 'number' || !ALPHA_CHAINS.has(cid)) fail(`Unsupported alpha chainId "${String(cid)}"`)
    return cid as 196 | 1952 | 1 | 501
  })
  if (!Array.isArray(al.opportunityCategories) || al.opportunityCategories.length > 8) {
    fail('Invalid alphaAllocation.opportunityCategories')
  }
  const opportunityCategories = al.opportunityCategories.map((cat) => {
    if (typeof cat !== 'string' || !ALPHA_CATEGORIES.has(cat)) fail(`Unknown alpha category "${String(cat)}"`)
    return cat as AlphaOpportunityCategory
  })
  for (const [field, min, max] of [
    ['minTokenAgeHours', 0, 87600],
    ['minExecutableLiquidityUsd', 0, 1000000000],
    ['maxTopHolderConcentrationBps', 100, 10000],
    ['maxExecutionLossBps', 1, 500],
    ['maxTurnoverBps', 0, 10000],
  ] as const) {
    const val = al[field]
    if (typeof val !== 'number' || !Number.isSafeInteger(val) || val < min || val > max) {
      fail(`Invalid alphaAllocation.${field}`)
    }
  }
  if (al.stopLossBps !== undefined && al.stopLossBps !== null) {
    if (typeof al.stopLossBps !== 'number' || !Number.isSafeInteger(al.stopLossBps) || al.stopLossBps < 50 || al.stopLossBps > 9500) {
      fail('Invalid alphaAllocation.stopLossBps')
    }
  }
  if (al.takeProfitBps !== undefined && al.takeProfitBps !== null) {
    if (typeof al.takeProfitBps !== 'number' || !Number.isSafeInteger(al.takeProfitBps) || al.takeProfitBps < 50 || al.takeProfitBps > 100000) {
      fail('Invalid alphaAllocation.takeProfitBps')
    }
  }
  if (al.executionMode !== 'read-only' && al.executionMode !== 'approval-required' && al.executionMode !== 'bounded-independent') {
    fail('Invalid alphaAllocation.executionMode')
  }
  if (al.isolatedAccountRequired !== true) {
    fail('alphaAllocation.isolatedAccountRequired must be true (Sentinel Signals authority must remain isolated from core portfolio)')
  }
  return {
    enabled: al.enabled,
    maxCapitalDisplay: al.maxCapitalDisplay,
    maxPositionSizeBps: al.maxPositionSizeBps,
    allowedAssetIds,
    allowedChainIds,
    opportunityCategories,
    minTokenAgeHours: al.minTokenAgeHours as number,
    minExecutableLiquidityUsd: al.minExecutableLiquidityUsd as number,
    maxTopHolderConcentrationBps: al.maxTopHolderConcentrationBps as number,
    maxExecutionLossBps: al.maxExecutionLossBps as number,
    maxTurnoverBps: al.maxTurnoverBps as number,
    ...(al.stopLossBps !== undefined ? { stopLossBps: al.stopLossBps as number | null } : {}),
    ...(al.takeProfitBps !== undefined ? { takeProfitBps: al.takeProfitBps as number | null } : {}),
    executionMode: al.executionMode,
    isolatedAccountRequired: true,
  }
}

/** Validate a declarative PortfolioConfig. Fails closed on duplicate assets, invalid weights, or authority fields. */
export function validatePortfolioConfig(input: unknown): PortfolioConfig {
  if (!isPlainObject(input)) fail('Portfolio configuration must be an object')
  scanForbiddenKeys(input)
  if (input.alpha !== undefined || input.monitoring !== undefined) {
    fail('Use alphaAllocation and management.runtimeChoice for portfolio research and monitoring preferences')
  }

  if (input.schema !== PORTFOLIO_SCHEMA_VERSION) fail(`Unsupported schema (expected ${PORTFOLIO_SCHEMA_VERSION})`)
  if (typeof input.id !== 'string' || !ID_RE.test(input.id)) fail('Invalid portfolio id')
  if (typeof input.name !== 'string' || !isSafeName(input.name)) fail('Invalid portfolio name')
  if (input.displayCurrency !== 'USD' && input.displayCurrency !== 'EUR') fail('Unsupported displayCurrency')

  if (!Array.isArray(input.allocations) || input.allocations.length < 1 || input.allocations.length > 20) {
    fail('Portfolio must contain 1 to 20 asset allocations')
  }
  const seenAssets = new Set<string>()
  let allocatedBps = 0
  const allocations: PortfolioAllocation[] = []
  for (const row of input.allocations) {
    if (!isPlainObject(row)) fail('Allocation row must be an object')
    if (typeof row.assetId !== 'string' || !KNOWN_ASSETS.has(row.assetId)) {
      fail(`Unknown assetId "${String(row.assetId)}"`)
    }
    if (seenAssets.has(row.assetId)) fail(`Duplicate asset identity "${row.assetId}"`)
    seenAssets.add(row.assetId)
    if (typeof row.weightBps !== 'number' || !Number.isSafeInteger(row.weightBps) || row.weightBps < 1 || row.weightBps > 10000) {
      fail(`Invalid weightBps for "${row.assetId}"`)
    }
    if (row.strategyCategory !== undefined) {
      if (typeof row.strategyCategory !== 'string' || (row.strategyCategory !== 'hold' && !KNOWN_STRATEGIES.has(row.strategyCategory))) {
        fail(`Unknown strategyCategory "${String(row.strategyCategory)}"`)
      }
    }
    if (row.strategyTemplateHash !== undefined && row.strategyTemplateHash !== null) {
      if (typeof row.strategyTemplateHash !== 'string' || !HASH_RE.test(row.strategyTemplateHash)) {
        fail('Invalid strategyTemplateHash')
      }
    }
    allocatedBps += row.weightBps
    allocations.push({
      assetId: row.assetId,
      weightBps: row.weightBps,
      ...(row.strategyCategory ? { strategyCategory: row.strategyCategory as StrategyCategory } : {}),
      ...(row.strategyTemplateHash !== undefined ? { strategyTemplateHash: row.strategyTemplateHash as `0x${string}` | null } : {}),
    })
  }

  const priceRules = input.priceRules === undefined ? [] : validatePriceRules(input.priceRules, [...seenAssets])
  const reserve = input.unallocatedReserveBps
  if (typeof reserve !== 'number' || !Number.isSafeInteger(reserve) || reserve < 0 || reserve > 9999) {
    fail('Invalid unallocatedReserveBps')
  }
  if (allocatedBps + reserve !== 10000) {
    fail(`Allocations (${allocatedBps} bps) + unallocatedReserveBps (${reserve} bps) must equal 10000 bps (100%)`)
  }

  if (!isPlainObject(input.strategy)) fail('Missing strategy section')
  if (typeof input.strategy.mode !== 'string' || !STRATEGY_MODES.has(input.strategy.mode)) fail('Invalid strategy mode')
  if (!Array.isArray(input.strategy.categories) || input.strategy.categories.length > 10) fail('Invalid strategy categories')
  const categories = input.strategy.categories.map((cat) => {
    if (typeof cat !== 'string' || (cat !== 'hold' && !KNOWN_STRATEGIES.has(cat))) {
      fail(`Unknown strategy category "${String(cat)}"`)
    }
    return cat as StrategyCategory
  })
  if (!Array.isArray(input.strategy.importedStrategyHashes) || input.strategy.importedStrategyHashes.length > 10) {
    fail('Invalid importedStrategyHashes')
  }
  const importedStrategyHashes = input.strategy.importedStrategyHashes.map((h) => {
    if (typeof h !== 'string' || !HASH_RE.test(h)) fail('Invalid imported strategy hash')
    return h as `0x${string}`
  })

  if (!isPlainObject(input.automation)) fail('Missing automation section')
  const a = input.automation
  for (const boolKey of ['rebalancingEnabled', 'rewardCompounding', 'debtProtection', 'leverageOptIn', 'leverageRiskAcknowledged'] as const) {
    if (typeof a[boolKey] !== 'boolean') fail(`automation.${boolKey} must be boolean`)
  }
  if (typeof a.checkCadence !== 'string' || !CADENCES.has(a.checkCadence)) fail('Invalid checkCadence')
  if (typeof a.maxDriftBps !== 'number' || !Number.isSafeInteger(a.maxDriftBps) || a.maxDriftBps < 50 || a.maxDriftBps > 5000) {
    fail('Invalid maxDriftBps (must be 50..5000)')
  }
  if (typeof a.maxTransactionCostBps !== 'number' || !Number.isSafeInteger(a.maxTransactionCostBps) || a.maxTransactionCostBps < 1 || a.maxTransactionCostBps > 500) {
    fail('Invalid maxTransactionCostBps (must be 1..500)')
  }
  if (typeof a.minLiquidReserveBps !== 'number' || !Number.isSafeInteger(a.minLiquidReserveBps) || a.minLiquidReserveBps < 0 || a.minLiquidReserveBps > 10000) {
    fail('Invalid minLiquidReserveBps')
  }
  if (!Array.isArray(a.approvedProtocols) || a.approvedProtocols.length > 10) fail('Invalid approvedProtocols')
  const approvedProtocols = a.approvedProtocols.map((p) => {
    if (typeof p !== 'string' || !PROTOCOLS.has(p)) fail(`Unknown approved protocol "${String(p)}"`)
    return p as ApprovedProtocol
  })

  const usesLeverage =
    a.leverageOptIn === true ||
    categories.includes('lending-loops') ||
    categories.includes('leveraged-trading') ||
    allocations.some((x) => x.strategyCategory === 'lending-loops' || x.strategyCategory === 'leveraged-trading')
  if (usesLeverage && a.leverageRiskAcknowledged !== true) {
    fail('Leverage and lending loops require separate explicit opt-in and risk acknowledgement')
  }

  if (!isPlainObject(input.management)) fail('Missing management section')
  const m = input.management
  if (typeof m.method !== 'string' || !KNOWN_METHODS.has(m.method)) fail('Invalid management method')
  if (typeof m.autonomyMode !== 'string' || !AUTONOMY_MODES.has(m.autonomyMode)) fail('Invalid autonomy mode')
  if (m.runtimeChoice !== undefined && (typeof m.runtimeChoice !== 'string' || !RUNTIME_CHOICES.has(m.runtimeChoice))) {
    fail('Invalid runtimeChoice')
  }
  let monitoringSchedule: PortfolioConfig['management']['monitoringSchedule']
  if (m.monitoringSchedule !== undefined) {
    const schedule = m.monitoringSchedule
    if (!m.runtimeChoice || m.runtimeChoice === 'none') fail('A monitoring schedule requires a runtimeChoice')
    if (!isPlainObject(schedule) || Object.keys(schedule).some(key => key !== 'intervalMinutes' && key !== 'mode')) fail('Invalid monitoringSchedule')
    if (typeof schedule.intervalMinutes !== 'number' || !Number.isSafeInteger(schedule.intervalMinutes) || schedule.intervalMinutes < 5 || schedule.intervalMinutes > 1440) fail('Invalid monitoring interval (5..1440 minutes)')
    if (schedule.mode !== 'advisory' && schedule.mode !== 'approval-required' && schedule.mode !== 'bounded-independent') fail('Invalid monitoring mode')
    monitoringSchedule = { intervalMinutes: schedule.intervalMinutes, mode: schedule.mode }
  }
  if (typeof m.permissionDurationHours !== 'number' || !Number.isSafeInteger(m.permissionDurationHours) || m.permissionDurationHours < 0 || m.permissionDurationHours > 720) {
    fail('Invalid permissionDurationHours (0..720)')
  }
  if (!Array.isArray(m.operationIntents) || m.operationIntents.length > 10) fail('Invalid operationIntents')
  const operationIntents: OperationIntentDraft[] = m.operationIntents.map((intent) => {
    if (!isPlainObject(intent)) fail('Operation intent must be an object')
    if (typeof intent.operation !== 'string' || !OPERATIONS.has(intent.operation)) fail('Invalid operation')
    if (typeof intent.assetId !== 'string' || !KNOWN_ASSETS.has(intent.assetId)) fail('Invalid operation intent assetId')
    if (typeof intent.maxPerCallDisplay !== 'string' || !DECIMAL_RE.test(intent.maxPerCallDisplay)) fail('Invalid maxPerCallDisplay')
    if (typeof intent.cumulativeLimitDisplay !== 'string' || !DECIMAL_RE.test(intent.cumulativeLimitDisplay)) fail('Invalid cumulativeLimitDisplay')
    return {
      operation: intent.operation as OperationKind,
      assetId: intent.assetId,
      maxPerCallDisplay: intent.maxPerCallDisplay,
      cumulativeLimitDisplay: intent.cumulativeLimitDisplay,
    }
  })

  let alphaAllocation: AlphaAllocationConfig | null | undefined = undefined
  if (input.alphaAllocation !== undefined) {
    if (input.alphaAllocation === null) {
      alphaAllocation = null
    } else {
      alphaAllocation = validateAlphaAllocationConfig(input.alphaAllocation)
    }
  }

  let funding: PortfolioConfig['funding'] = null
  if (input.funding !== undefined && input.funding !== null) {
    if (!isPlainObject(input.funding)) fail('Invalid funding section')
    if (typeof input.funding.method !== 'string' || !KNOWN_FUNDING.has(input.funding.method)) fail('Invalid funding method')
    if (typeof input.funding.targetAmountDisplay !== 'string' || !CURRENCY_RE.test(input.funding.targetAmountDisplay)) {
      fail('Invalid targetAmountDisplay')
    }
    let boundPlan: BoundFundingPlan | null = null
    if (input.funding.boundPlan !== undefined && input.funding.boundPlan !== null) {
      const bp = input.funding.boundPlan
      if (!isPlainObject(bp)) fail('Invalid boundPlan')
      if (bp.chainId !== 196 && bp.chainId !== 1952) fail('boundPlan.chainId must be 196 or 1952')
      if (typeof bp.recipient !== 'string' || !ADDR_RE.test(bp.recipient)) fail('Invalid boundPlan.recipient')
      if (typeof bp.expiryUnix !== 'number' || !Number.isSafeInteger(bp.expiryUnix) || bp.expiryUnix < 1700000000) {
        fail('Invalid boundPlan.expiryUnix')
      }
      if (!Array.isArray(bp.assets) || bp.assets.length < 1 || bp.assets.length > 10) fail('Invalid boundPlan.assets')
      const assets = bp.assets.map((row) => {
        if (!isPlainObject(row)) fail('boundPlan asset must be an object')
        if (typeof row.assetId !== 'string' || !KNOWN_ASSETS.has(row.assetId)) fail('Invalid boundPlan assetId')
        if (typeof row.amountRaw !== 'string' || !RAW_AMOUNT_RE.test(row.amountRaw)) fail('Invalid boundPlan amountRaw')
        return { assetId: row.assetId, amountRaw: row.amountRaw }
      })
      boundPlan = { chainId: bp.chainId, recipient: bp.recipient as `0x${string}`, assets, expiryUnix: bp.expiryUnix }
    }
    funding = {
      method: input.funding.method as FundingRail,
      targetAmountDisplay: input.funding.targetAmountDisplay,
      boundPlan,
    }
  }

  if (typeof input.activationState !== 'string' || !ACTIVATION_STATES.has(input.activationState)) {
    fail('Invalid activationState')
  }

  return {
    schema: PORTFOLIO_SCHEMA_VERSION,
    id: input.id,
    name: input.name,
    displayCurrency: input.displayCurrency,
    allocations,
    unallocatedReserveBps: reserve,
    ...(priceRules.length ? { priceRules } : {}),
    strategy: {
      mode: input.strategy.mode as StrategyMode,
      categories,
      importedStrategyHashes,
    },
    automation: {
      rebalancingEnabled: a.rebalancingEnabled as boolean,
      checkCadence: a.checkCadence as CheckCadence,
      maxDriftBps: a.maxDriftBps as number,
      rewardCompounding: a.rewardCompounding as boolean,
      debtProtection: a.debtProtection as boolean,
      maxTransactionCostBps: a.maxTransactionCostBps as number,
      approvedProtocols,
      minLiquidReserveBps: a.minLiquidReserveBps as number,
      leverageOptIn: a.leverageOptIn as boolean,
      leverageRiskAcknowledged: a.leverageRiskAcknowledged as boolean,
    },
    management: {
      method: m.method as ManagementMethod,
      autonomyMode: m.autonomyMode as AutonomyMode,
      ...(m.runtimeChoice !== undefined ? { runtimeChoice: m.runtimeChoice as RuntimeChoice } : {}),
      ...(monitoringSchedule ? { monitoringSchedule } : {}),
      permissionDurationHours: m.permissionDurationHours as number,
      operationIntents,
    },
    ...(alphaAllocation !== undefined ? { alphaAllocation } : {}),
    funding,
    activationState: input.activationState as ActivationState,
  }
}

export function importPortfolioConfig(json: string): { config: PortfolioConfig; hash: `0x${string}`; grantsAuthority: false } {
  if (typeof json !== 'string' || json.length > 16384) fail('Portfolio JSON exceeds size limit')
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    fail('Invalid JSON')
  }
  const config = validatePortfolioConfig(parsed)
  return { config, hash: portfolioConfigHash(config), grantsAuthority: false }
}

/**
 * Evaluate exact execution feasibility for a validated PortfolioConfig without bypassing production restrictions.
 */
export function evaluatePortfolioFeasibility(
  config: PortfolioConfig,
  environment: 'mainnet' | 'testnet',
): PortfolioFeasibilityReport {
  const valid = validatePortfolioConfig(config)
  const executableAssetIds: string[] = []
  const readOnlyAssetIds: string[] = []
  const plannedAssetIds: string[] = []
  const plannedComponents: string[] = []
  const disclosures: string[] = []
  if (valid.priceRules?.length) {
    plannedComponents.push('Asset price rules (planning only)')
    for (const rule of valid.priceRules) {
      const transferNote = priceRuleTransferNote(rule.assetId, rule.destination.assetId)
      if (transferNote) disclosures.push(transferNote)
    }
    const overlaps = priceRuleOverlaps(valid.allocations, valid.management.operationIntents,
      valid.alphaAllocation?.enabled ? valid.alphaAllocation.allowedAssetIds : [], valid.automation.rebalancingEnabled)
    for (const id of new Set(valid.priceRules.map(rule => rule.assetId))) {
      if (overlaps[id]) disclosures.push(`Price rules on ${KNOWN_ASSETS.get(id)!.symbol} share this asset with ${overlaps[id]!.join(', ')}. The liquid quantity is unverified.`)
    }
  }
  const accounts = new Set<string>()
  let closedPilotOnly = false

  for (const row of valid.allocations) {
    const asset = KNOWN_ASSETS.get(row.assetId)!
    if (asset.underlyingAccount) accounts.add(asset.underlyingAccount)
    if (environment === 'mainnet') {
      if (asset.status === 'executable-mainnet-closed-pilot') {
        executableAssetIds.push(asset.id)
        closedPilotOnly = true
      } else if (asset.status === 'read-only') {
        readOnlyAssetIds.push(asset.id)
      } else {
        plannedAssetIds.push(asset.id)
        plannedComponents.push(`Asset ${asset.symbol} (${asset.network})`)
      }
    } else {
      if (asset.status === 'executable-testnet-demo') {
        executableAssetIds.push(asset.id)
      } else if (asset.status === 'read-only') {
        readOnlyAssetIds.push(asset.id)
      } else {
        plannedAssetIds.push(asset.id)
        plannedComponents.push(`Asset ${asset.symbol} (${asset.network})`)
      }
    }
    if (asset.assetClass === 'fiat') {
      disclosures.push(`${asset.symbol} is sovereign fiat currency, distinct from on-chain stablecoins.`)
    }
    if (asset.assetClass === 'tokenized-security') {
      disclosures.push(`${asset.symbol} is a tokenized security representation, distinct from conventional shares.`)
    }
  }

  for (const cat of valid.strategy.categories) {
    if (cat === 'hold') continue
    const meta = KNOWN_STRATEGIES.get(cat)!
    const status = environment === 'mainnet' ? meta.status : meta.testnetStatus
    if (status === 'planned') plannedComponents.push(`Strategy: ${meta.label}`)
  }

  const methodMeta = KNOWN_METHODS.get(valid.management.method)!
  const methodStatus = environment === 'mainnet' ? methodMeta.status : (methodMeta.testnetStatus ?? methodMeta.status)
  if (methodStatus === 'planned') plannedComponents.push(`Management: ${methodMeta.label}`)
  if (!methodMeta.continuousMonitoringActive && valid.automation.rebalancingEnabled) {
    plannedComponents.push('Automated periodic rebalancing (no continuous monitoring runtime active)')
  }
  if (valid.management.runtimeChoice) {
    const rt = capabilitiesJson.runtimeChoices.find((r) => r.id === valid.management.runtimeChoice)
    if (rt) {
      const rtStatus = environment === 'mainnet' ? rt.status : rt.testnetStatus
      if (rtStatus === 'planned') plannedComponents.push(`Runtime: ${rt.label}`)
      if (rt.id === 'external-user-runtime') {
        disclosures.push('Connecting an external MCP client does not automatically establish continuous monitoring or uptime.')
      }
    }
  }
  if (valid.alphaAllocation?.enabled) {
    disclosures.push('Sentinel Signals opportunity discovery does not grant trading authority; autonomous execution is strictly limited to already verified assets, isolated accounts, adapters, and native policies.')
    if (valid.alphaAllocation.stopLossBps != null) {
      disclosures.push('Stop-loss rules are conditional trigger signals, not guaranteed execution prices or exits.')
    }
    if (valid.alphaAllocation.executionMode === 'bounded-independent') {
      const hasUnverifiedCategory = valid.alphaAllocation.opportunityCategories.some(
        (cat) => cat === 'trending-tokens' || cat === 'new-tokens' || cat === 'volume-liquidity-changes' || cat === 'smart-money-activity',
      )
      if (hasUnverifiedCategory) {
        plannedComponents.push('Autonomous Sentinel Signals execution on newly discovered/unverified tokens (requires dedicated eligibility, valuation, and liquidity architecture)')
      }
    }
  }

  if (valid.funding) {
    const railMeta = KNOWN_FUNDING.get(valid.funding.method)!
    const railStatus = environment === 'mainnet' ? railMeta.status : railMeta.testnetStatus
    if (railStatus === 'planned') plannedComponents.push(`Funding rail: ${railMeta.label}`)
  }

  if (environment === 'mainnet') {
    disclosures.push(capabilitiesJson.mainnetClosedPilotNotice)
  } else {
    disclosures.push(capabilitiesJson.testnetDemoNotice)
  }
  if (accounts.size > 1) {
    disclosures.push(
      `This portfolio spans independent smart accounts (${[...accounts].join(', ')}). Each operation retains separate on-chain authorization, budgets, expiry, and emergency revocation.`,
    )
  }

  const canExecuteNow =
    executableAssetIds.length > 0 &&
    plannedComponents.length === 0 &&
    (environment === 'testnet' || closedPilotOnly)

  return {
    environment,
    canSaveUnfundedDraft: true,
    canExecuteNow,
    closedPilotOnly: environment === 'mainnet' && closedPilotOnly,
    requiresWalletForExecution: true,
    requiresFreshOnChainAuthorization: valid.management.autonomyMode === 'bounded-independent',
    underlyingAccountsInvolved: [...accounts],
    executableAssetIds,
    readOnlyAssetIds,
    plannedAssetIds,
    plannedComponents: [...new Set(plannedComponents)],
    disclosures: [...new Set(disclosures)],
  }
}

/**
 * Delta-minimal integer wallet funding planner (in display currency cents).
 * Keeps existing target assets intact and avoids unnecessary sell-and-repurchase churn.
 */
export function planWalletFundingDelta(
  config: PortfolioConfig,
  currentValuesCents: Record<string, bigint>,
  additionalDepositCents: bigint,
): FundingDeltaItem[] {
  const valid = validatePortfolioConfig(config)
  if (additionalDepositCents < 0n) fail('additionalDepositCents must be non-negative')
  const existingTotal = valid.allocations.reduce((sum, row) => {
    const val = currentValuesCents[row.assetId] ?? 0n
    if (val < 0n) fail(`Negative holding value for ${row.assetId}`)
    return sum + val
  }, 0n)
  const targetTotal = existingTotal + additionalDepositCents
  return valid.allocations.map((row) => {
    const currentValueCents = currentValuesCents[row.assetId] ?? 0n
    const targetValueCents = (targetTotal * BigInt(row.weightBps)) / 10000n
    const deltaCents = targetValueCents - currentValueCents
    const action: FundingDeltaItem['action'] = deltaCents > 0n ? 'buy' : deltaCents < 0n ? 'reduce' : 'keep'
    return { assetId: row.assetId, currentValueCents, targetValueCents, deltaCents, action }
  })
}
