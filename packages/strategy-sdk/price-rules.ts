import capabilities from './portfolio-capabilities.json' with { type: 'json' }

/** Owner-entered planning data. There is deliberately no order, execution mode, signer or grant field. */
export type PriceThreshold = { unit: 'usd' | 'percent'; value: string }
export type PriceRule = {
  id: string
  assetId: string
  kind: 'take-profit' | 'stop-loss' | 'oco'
  referenceMethod: 'manual' | 'entry-price' | 'average-cost'
  referencePriceUsd: string
  takeProfit?: PriceThreshold
  stopLoss?: PriceThreshold
  size: { unit: 'percent'; value: string } | { unit: 'quantity'; value: string; plannedPositionUnits: string }
  destination: { assetId: string; strategy: 'hold' | 'spark-savings' | 'aave-lending' }
  maxExecutionLossBps: number
  response: 'notify' | 'request-approval'
  recurrence: 'once' | 'daily-review' | 'weekly-review'
  expiresOn: string | null
}

const assets = new Map(capabilities.assets.map(asset => [asset.id, asset]))
type CatalogueAsset = typeof capabilities.assets[number]
const isTestAsset = (asset: CatalogueAsset) => asset.chainId === 1952 || asset.assetClass === 'testnet-mock'

/** Eligibility describes a plan's asset identities only. No quote, bridge or swap is established. */
export function priceRuleDestinations(sourceId: string): CatalogueAsset[] {
  const source = assets.get(sourceId)
  if (!source) return []
  return capabilities.assets.filter(target => target.id !== source.id && isTestAsset(target) === isTestAsset(source))
}

export function priceRuleTransferNote(sourceId: string, destinationId: string): string | null {
  const source = assets.get(sourceId), destination = assets.get(destinationId)
  if (!source || !destination) return null
  if (source.chainId !== null && source.chainId === destination.chainId) return null
  if (source.network === 'Planned' || destination.network === 'Planned' || source.assetClass === 'fiat' || destination.assetClass === 'fiat') {
    return 'Planning only. A compatible conversion and settlement route for these assets is unverified.'
  }
  return `Cross-network plan from ${source.network} to ${destination.network}. A separate transfer route would be required and is unverified.`
}

const scale = 10n ** 18n
function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

function fields(input: unknown, keys: string[]): Record<string, unknown> {
  check(input !== null && typeof input === 'object' && !Array.isArray(input), 'Expected a price rule object.')
  check(Object.keys(input).every(key => keys.includes(key)), 'Unexpected field in price rule.')
  return input as Record<string, unknown>
}

function choice<T extends string>(input: unknown, allowed: readonly T[], label: string): T {
  check(typeof input === 'string' && allowed.includes(input as T), 'Choose a valid ' + label + '.')
  return input as T
}

function decimal(value: unknown, places: number, label: string): string {
  check(typeof value === 'string' && /^(?:0|[1-9]\d{0,23})(?:\.\d{1,18})?$/.test(value) &&
    (value.split('.')[1]?.length ?? 0) <= places && fixed(value) > 0n, 'Enter a positive ' + label + ' with up to ' + places + ' decimal places.')
  return value
}
function fixed(value: string): bigint {
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole! + fraction.padEnd(18, '0'))
}

/** Exact USD level for a validated threshold, including percentages on fractional reference prices. */
export function priceLevelUsd(referencePriceUsd: string, trigger: PriceThreshold, leg: 'take-profit' | 'stop-loss'): string {
  if (trigger.unit === 'usd') return trigger.value
  const basisPoints = fixed(trigger.value) / (scale / 100n)
  const multiplier = leg === 'take-profit' ? 10000n + basisPoints : 10000n - basisPoints
  const digits = (fixed(referencePriceUsd) * multiplier).toString().padStart(23, '0')
  const fraction = digits.slice(-22).replace(/0+$/, '')
  return digits.slice(0, -22) + (fraction ? '.' + fraction : '')
}

function threshold(value: unknown, direction: 'takeProfit' | 'stopLoss', reference: bigint): PriceThreshold {
  const input = fields(value, ['unit', 'value'])
  const unit = choice(input.unit, ['usd', 'percent'], 'trigger unit')
  const amount = decimal(input.value, unit === 'percent' ? 2 : 18, 'trigger')
  const number = fixed(amount)
  if (unit === 'usd') check(direction === 'takeProfit' ? number > reference : number < reference,
    direction === 'takeProfit' ? 'Take-profit price must exceed the reference.' : 'Stop-loss price must be below the reference.')
  else if (direction === 'stopLoss') check(number < 100n * scale, 'Stop-loss decline must be below 100%.')
  return { unit, value: amount }
}

function readRule(input: unknown): PriceRule {
  const r = fields(input, ['id','assetId','kind','referenceMethod','referencePriceUsd','takeProfit','stopLoss','size','destination','response','recurrence','expiresOn','maxExecutionLossBps'])
  check(typeof r.id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(r.id), 'Invalid price rule ID.')
  const asset = typeof r.assetId === 'string' && assets.get(r.assetId)
  check(asset, 'Choose a known source asset.')
  const kind = choice(r.kind, ['take-profit','stop-loss','oco'], 'rule type')
  const referenceMethod = choice(r.referenceMethod, ['manual','entry-price','average-cost'], 'reference method')
  const referencePriceUsd = decimal(r.referencePriceUsd, 18, 'reference price')
  const reference = fixed(referencePriceUsd)
  check(kind === 'oco' || (kind === 'take-profit' ? r.stopLoss === undefined : r.takeProfit === undefined), 'A single rule must have one trigger.')
  const triggers = {
    ...(kind !== 'stop-loss' ? { takeProfit: threshold(r.takeProfit, 'takeProfit', reference) } : {}),
    ...(kind !== 'take-profit' ? { stopLoss: threshold(r.stopLoss, 'stopLoss', reference) } : {}),
  }
  const s = fields(r.size, ['unit','value','plannedPositionUnits'])
  const sizeUnit = choice(s.unit, ['percent','quantity'], 'reservation unit')
  const value = decimal(s.value, sizeUnit === 'percent' ? 2 : asset.decimals, 'reserved amount')
  check(sizeUnit === 'quantity' || (s.plannedPositionUnits === undefined && fixed(value) <= 100n * scale), 'Percent reservations must be at most 100%.')
  const size: PriceRule['size'] = sizeUnit === 'quantity'
    ? { unit: 'quantity', value, plannedPositionUnits: decimal(s.plannedPositionUnits, asset.decimals, 'planned position quantity') }
    : { unit: 'percent', value }
  const d = fields(r.destination, ['assetId', 'strategy'])
  check(typeof d.assetId === 'string' && assets.has(d.assetId), 'Choose a known proceeds asset.')
  check(d.assetId !== asset.id, 'Choose a different proceeds asset from the source.')
  check(priceRuleDestinations(asset.id).some(target => target.id === d.assetId), 'Test assets and real proceeds cannot be combined. Choose a destination in the source environment.')
  const strategy = choice(d.strategy, ['hold','spark-savings','aave-lending'], 'destination strategy')
  check(strategy === 'hold' || d.assetId === 'xlayer-196:usdc', 'Spark and Aave proceeds plans require X Layer USDC.')
  check(r.expiresOn === null || (typeof r.expiresOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.expiresOn) &&
    Number.isFinite(Date.parse(r.expiresOn)) && new Date(r.expiresOn).toISOString().slice(0, 10) === r.expiresOn), 'Choose a valid expiry date.')
  check(typeof r.maxExecutionLossBps === 'number' && Number.isSafeInteger(r.maxExecutionLossBps) &&
    r.maxExecutionLossBps >= 1 && r.maxExecutionLossBps <= 500, 'Maximum execution loss must be 1–500 basis points (0.01–5%).')
  return {
    maxExecutionLossBps: r.maxExecutionLossBps, id: r.id, assetId: asset.id, kind, referenceMethod, referencePriceUsd, ...triggers, size,
    destination: { assetId: d.assetId, strategy }, expiresOn: r.expiresOn,
    response: choice(r.response, ['notify','request-approval'], 'response'),
    recurrence: choice(r.recurrence, ['once','daily-review','weekly-review'], 'review frequency'),
  }
}

/** Per-asset maximum planned disposal; OCO branches share one reservation. Never proves actual holdings. */
export function validatePriceRules(value: unknown, sourceAssetIds?: readonly string[]): PriceRule[] {
  check(Array.isArray(value) && value.length <= 20, 'A plan supports up to 20 price rules.')
  const rules = value.map(readRule)
  check(new Set(rules.map(rule => rule.id)).size === rules.length, 'Duplicate price rule ID.')
  const ledger = new Map<string, { percent: bigint; quantity: bigint; position: bigint | null }>()
  for (const {assetId, size} of rules) {
    check(!sourceAssetIds || sourceAssetIds.includes(assetId), 'Price rule source must be in the allocation.')
    const entry = ledger.get(assetId) ?? { percent: 0n, quantity: 0n, position: null }
    if (size.unit === 'percent') entry.percent += fixed(size.value)
    else {
      const position = fixed(size.plannedPositionUnits)
      check(entry.position === null || entry.position === position, 'Use the same planned position quantity for all rules on this asset.')
      entry.position = position
      entry.quantity += fixed(size.value)
    }
    const position = entry.position ?? scale
    check(entry.percent * position + entry.quantity * 100n * scale <= 100n * scale * position,
      'Reservations exceed 100% of the planned ' + assets.get(assetId)!.symbol + ' position. Reduce a rule or use a linked OCO pair.')
    ledger.set(assetId, entry)
  }
  return rules
}

/** Identifies competing instructions for review. The SDK has no evidence of any quantity currently liquid. */
export function priceRuleOverlaps(allocations: readonly {assetId: string; strategyCategory?: string}[],
  operationIntents: readonly {assetId: string}[], alphaAssets: readonly string[], rebalance: boolean): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  for (const {assetId, strategyCategory} of allocations) {
    const reasons = []
    if (strategyCategory && strategyCategory !== 'hold') reasons.push('the allocated strategy')
    if (operationIntents.some(op => op.assetId === assetId)) reasons.push('operation budgets')
    if (alphaAssets.includes(assetId)) reasons.push('the Signals allocation')
    if (rebalance) reasons.push('portfolio rebalancing')
    if (reasons.length) result[assetId] = reasons
  }
  return result
}
