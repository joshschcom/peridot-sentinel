import { PORTFOLIO_CAPABILITIES as matrix, validateAlphaAllocationConfig, type AlphaAllocationConfig, type AlphaOpportunityCategory, type RuntimeChoice } from '../../../../../packages/strategy-sdk/portfolio.ts'

export const ALPHA_CATEGORIES = ['trending', 'new-launches', 'volume-liquidity', 'smart-money', 'lending', 'vaults', 'allocation', 'risk-events'] as const
export type AlphaCategory = typeof ALPHA_CATEGORIES[number]

export interface ResearchDraft {
  maxCapitalDisplay: string
  maxPositionDisplay: string
  allowedChainIds: number[]
  allowedAssetIds: string[]
  categories: AlphaCategory[]
  minTokenAgeDays: number
  minExecutableLiquidityUsd: string
  maxHolderConcentrationBps: number
  maxExecutionLossBps: number
  maxDailyTurnoverBps: number
  stopLossBps: number | null
  takeProfitBps: number | null
  mode: 'read-only' | 'approval-required'
}

export interface MonitoringConfig {
  runtime: 'deterministic' | 'hosted-sentinel' | 'external' | 'hosted-byo'
  mode: 'advisory' | 'approval-required' | 'bounded-independent'
  intervalMinutes: number
}

function fields(input: unknown, keys: string[]): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(k => !keys.includes(k))) throw Error('Unsupported configuration field')
  return input as Record<string, unknown>
}

function numberIn(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw Error(`${name} must be a whole number from ${min} to ${max}`)
  }
  return value
}

const amountPattern = /^(0|[1-9][0-9]{0,14})(\.[0-9]{1,2})?$/
function cents(value: string) {
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, '0'))
}
function money(value: unknown, key: string): string {
  if (typeof value !== 'string' || !amountPattern.test(value) || cents(value) === 0n) {
    throw Error(`${key} must be a positive amount with up to two decimals`)
  }
  return value
}
function selection<T>(value: unknown, options: readonly T[], name: string): T {
  if (!options.includes(value as T)) throw Error(`Unsupported ${name}`)
  return value as T
}
function choices<T>(value: unknown, options: readonly T[], name: string): T[] {
  if (!Array.isArray(value) || !value.length || value.length > options.length || new Set(value).size !== value.length) {
    throw Error(`Select distinct values for ${name}`)
  }
  return value.map(item => selection(item, options, name))
}

function readResearch(input: unknown): ResearchDraft {
  const a = fields(input, ['maxCapitalDisplay','maxPositionDisplay','allowedChainIds','allowedAssetIds','categories',
    'minTokenAgeDays','minExecutableLiquidityUsd','maxHolderConcentrationBps','maxExecutionLossBps',
    'maxDailyTurnoverBps','stopLossBps','takeProfitBps','mode'])
  const maxCapitalDisplay = money(a.maxCapitalDisplay, 'Sentinel Signals capital limit')
  const maxPositionDisplay = money(a.maxPositionDisplay, 'Individual position limit')
  if (cents(maxPositionDisplay) > cents(maxCapitalDisplay)) throw Error('Position limit exceeds Sentinel Signals capital limit')
  const allowedChainIds = choices(a.allowedChainIds, [196,1952], 'Sentinel Signals networks')
  // Testnet assets are catalogued by identity and resolved from the deployment by consumers.
  // Importing a plan never turns a placeholder or a newly discovered address into an approved route.
  const allowedIds = matrix.assets.filter(asset => asset.chainId !== null && allowedChainIds.includes(asset.chainId)
    && typeof asset.address === 'string').map(asset => asset.id)
  return {
    maxCapitalDisplay, maxPositionDisplay, allowedChainIds,
    allowedAssetIds: choices(a.allowedAssetIds, allowedIds, 'Sentinel Signals assets'),
    categories: choices(a.categories, ALPHA_CATEGORIES, 'opportunity categories'),
    minTokenAgeDays: numberIn(a.minTokenAgeDays, 'Minimum token age', 0, 36500),
    minExecutableLiquidityUsd: money(a.minExecutableLiquidityUsd, 'Minimum executable liquidity'),
    maxHolderConcentrationBps: numberIn(a.maxHolderConcentrationBps, 'Holder concentration limit', 1, 10000),
    maxExecutionLossBps: numberIn(a.maxExecutionLossBps, 'Execution loss limit', 0, 10000),
    maxDailyTurnoverBps: numberIn(a.maxDailyTurnoverBps, 'Daily turnover limit', 1, 10000),
    stopLossBps: a.stopLossBps === null ? null : numberIn(a.stopLossBps, 'Stop-loss threshold', 1, 10000),
    takeProfitBps: a.takeProfitBps === null ? null : numberIn(a.takeProfitBps, 'Take-profit threshold', 1, 1000000),
    mode: selection(a.mode, ['read-only','approval-required'] as const, 'Sentinel Signals execution mode'),
  }
}

export function validateMonitoring(input: unknown): MonitoringConfig {
  const m = fields(input, ['runtime','mode','intervalMinutes'])
  return {
    runtime: selection(m.runtime, ['deterministic','hosted-sentinel','external','hosted-byo'] as const, 'runtime'),
    mode: selection(m.mode, ['advisory','approval-required','bounded-independent'] as const, 'monitoring mode'),
    intervalMinutes: numberIn(m.intervalMinutes,'Evaluation interval in minutes',5,1440),
  }
}

const categoryIds: Record<AlphaCategory, AlphaOpportunityCategory> = {
  trending: 'trending-tokens', 'new-launches': 'new-tokens', 'volume-liquidity': 'volume-liquidity-changes',
  'smart-money': 'smart-money-activity', lending: 'lending-opportunities', vaults: 'yield-vault-opportunities',
  allocation: 'portfolio-allocation-opportunities', 'risk-events': 'financial-risk-events',
};

export const wireRuntimes: Record<MonitoringConfig["runtime"], RuntimeChoice> = {
  deterministic: 'deterministic-runner', 'hosted-sentinel': 'hosted-sentinel-ai',
  external: 'external-user-runtime', 'hosted-byo': 'sentinel-hosted-byo-model',
};

/** An absolute position budget becomes a rounded-down share. A minimum depth rounds upward to whole USD. */
export function toAlphaAllocation(input: unknown): AlphaAllocationConfig {
  const draft = readResearch(input);
  const positionBps = Number(cents(draft.maxPositionDisplay) * 10000n / cents(draft.maxCapitalDisplay));
  if (positionBps < 50) throw Error('Each Sentinel Signals position limit must be at least 0.5% of its capital limit');
  return validateAlphaAllocationConfig({
    enabled: true, isolatedAccountRequired: true, executionMode: draft.mode,
    maxCapitalDisplay: draft.maxCapitalDisplay, maxPositionSizeBps: positionBps,
    allowedAssetIds: draft.allowedAssetIds, allowedChainIds: draft.allowedChainIds,
    opportunityCategories: draft.categories.map((cat) => categoryIds[cat]),
    minTokenAgeHours: draft.minTokenAgeDays * 24,
    minExecutableLiquidityUsd: Number((cents(draft.minExecutableLiquidityUsd) + 99n) / 100n),
    maxTopHolderConcentrationBps: draft.maxHolderConcentrationBps, maxExecutionLossBps: draft.maxExecutionLossBps,
    maxTurnoverBps: draft.maxDailyTurnoverBps, stopLossBps: draft.stopLossBps, takeProfitBps: draft.takeProfitBps,
  });
}
