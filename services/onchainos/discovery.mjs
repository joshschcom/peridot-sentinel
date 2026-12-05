// Fixed GET targets, no subscription, wallet, payment header or write transport.
import {address, discoveryPlan} from './portfolio-prep/reads.mjs'
import {createProvider, hasCredentials} from './provider.mjs'

const chains = ['196', '1', '501', '8453']
const categories = ['trending', 'launches', 'liquidity', 'risk', 'smart-money', 'lending', 'vaults', 'allocation']
const cacheByFetch = new WeakMap()
const MAX_AGE = 60_000
const MAX_HISTORY = 15 * MAX_AGE

const NATIVE_EVM_SENTINEL = /^0xe{40}$/i
const NATIVE_SOL_SENTINEL = '11111111111111111111111111111111'

export function tokenIdentity(chain, value) {
  const valid = address(chain, value)
  if (chain !== '501' && /^0x(?:0{40}|e{40})$/i.test(valid)) throw Error('Expected token contract')
  return chain === '501' ? valid : valid.toLowerCase()
}

function expandNegativeScientific(value) {
  const match = /^(\d{1,18})(?:\.(\d{1,18}))?[eE]-(\d{1,2})$/.exec(value)
  if (!match) return null
  const [, whole, frac = '', expStr] = match
  const exp = Number(expStr)
  if (exp < 1 || exp > 36) return null
  const digits = whole + frac
  const shift = exp - whole.length
  if (shift >= 0) return '0.' + '0'.repeat(shift) + digits
  const pos = whole.length - exp
  return digits.slice(0, pos) + '.' + digits.slice(pos)
}

function metric(value, { signed = false, integer = false, allowSmallSci = false } = {}) {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string') throw Error('Invalid metric')
  let normalized = value
  if (allowSmallSci && /[eE]-/.test(value)) {
    const expanded = expandNegativeScientific(value)
    if (!expanded) throw Error('Invalid metric')
    normalized = expanded
  }
  const pattern = integer ? /^\d{1,78}$/ : signed ? /^-?\d{1,78}(\.\d{1,54})?$/ : /^\d{1,78}(\.\d{1,54})?$/
  if (!pattern.test(normalized)) throw Error('Invalid metric')
  return normalized
}

function holdingPercentage(value) {
  const valid = metric(value)
  if (valid !== null) {
    const [whole, fraction=''] = valid.split('.')
    if (BigInt(whole) > 100n || (BigInt(whole) === 100n && /[1-9]/.test(fraction))) throw Error('Invalid concentration')
  }
  return valid
}

function decimalChanged(current, prior) {
  if (current === null || prior === null) return false
  const canonical = value => value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace(/^0+(?=\d)/, '')
  return canonical(current) !== canonical(prior)
}

function unwrapRows(input) {
  if (!Array.isArray(input)) throw Error('Invalid list')
  if (input.length === 1 && input[0] && typeof input[0] === 'object' && !Array.isArray(input[0])) {
    if (Array.isArray(input[0].list)) return input[0].list
    if (Array.isArray(input[0].data)) return input[0].data
  }
  return input
}

function isNativeSentinel(chain, rawAddr) {
  if (rawAddr === '') return true
  if (typeof rawAddr !== 'string') return false
  if (chain === '501') return rawAddr === NATIVE_SOL_SENTINEL
  return NATIVE_EVM_SENTINEL.test(rawAddr)
}

export function normalizeDiscovery(rawRows, chain, now, keys = []) {
  const rows = unwrapRows(rawRows)
  if (!Array.isArray(rows) || rows.length > 100) throw Error('Invalid list')
  const identities = new Set()
  const items = []
  for (const row of rows) {
    if (items.length >= 30) break
    if (row?.chainIndex !== chain) throw Error('Wrong chain')
    if (isNativeSentinel(chain, row.tokenContractAddress)) continue
    const address = tokenIdentity(chain, row.tokenContractAddress)
    const id = chain + ':' + address
    if (identities.has(id)) throw Error('Duplicate token')
    identities.add(id)
    const symbol = row.tokenSymbol
    const safeSymbol = typeof symbol === 'string' && /^[a-zA-Z0-9$][a-zA-Z0-9._$+-]{0,20}$/.test(symbol)
    const rawLevel = row.riskLevelControl ?? row.riskControlLevel
    const level = ['0','1','2','3','4','5'].includes(rawLevel) ? rawLevel : '0'
    const riskFlags = level >= '2' ? ['provider-risk-level-' + level] : []
    const time = typeof row.firstTradeTime === 'string' && /^\d{13}$/.test(row.firstTradeTime) ? Number(row.firstTradeTime) : null
    const rawVolume = row.volume ?? row.volume24h
    const rawChange = row.change ?? row.priceChange24h
    const item = {id,chain,address,symbol:safeSymbol ? symbol : 'UNKNOWN',
      priceUsd:metric(row.price, { allowSmallSci: true }),
      liquidityUsd:metric(row.liquidity),
      volumeUsd:metric(rawVolume),
      changePct:metric(rawChange, { signed: true }),
      holders:metric(row.holders, { integer: true }),
      top10HoldPct:holdingPercentage(row.top10HoldPercent),
      firstTradeAt:time && time <= now ? new Date(time).toISOString() : null,providerAt:null,
      risk:riskFlags.length ? 'flagged' : 'unknown',riskFlags}
    // Never echo a credential through a display field even if the vendor returned it.
    if (keys.some(key => typeof key === 'string' && key.length && JSON.stringify(item).includes(key))) throw Error('Invalid response')
    items.push(item)
  }
  return items
}

function cacheFor(request, now, env) {
  let clocks = cacheByFetch.get(request)
  if (!clocks) cacheByFetch.set(request, clocks = new WeakMap())
  let cache = clocks.get(now)
  const keys = [env.OKX_API_KEY,env.OKX_API_SECRET,env.OKX_API_PASSPHRASE]
  if (!cache || keys.some((key, index) => key !== cache.keys[index])) {
    cache = {keys, entries:new Map()}
    clocks.set(now,cache)
  }
  return cache
}

async function snapshot(chain, {env,fetch:request,now}) {
  const cache = cacheFor(request,now,env)
  const existing = cache.entries.get(chain)
  if (existing && existing.until > now()) return existing.response
  const entry = {until:Infinity,previous:existing?.previous}
  entry.response = (async () => {
    const provider = createProvider({env,fetch:request,now})
    const response = await provider.read(discoveryPlan(chain), {remaining:1})
    const stamp = now()
    const receivedAt = new Date(stamp).toISOString()
    entry.until = stamp + MAX_AGE
    if (response.status !== 'ok') {
      // Retain the old observation and its original timestamp only for transient transport failures.
      if (response.reason === 'provider-unavailable' && entry.previous && stamp - entry.previous.stamp <= MAX_HISTORY) {
        return {...entry.previous.data,status:'stale',reason:response.reason}
      }
      const status = ['paid','rate-limited','unsupported'].includes(response.status) ? response.status : 'unavailable'
      return {status,reason:response.reason,receivedAt,items:[]}
    }
    try {
      const items = normalizeDiscovery(response.body.data,chain,stamp,cache.keys)
      const prior = entry.previous && stamp - entry.previous.stamp <= MAX_HISTORY ? entry.previous.data : null
      const previousTokens = new Map(prior?.items.map(item => [item.id,item]))
      for (const item of items) {
        const previous = previousTokens.get(item.id)
        item.priorLiquidityUsd = previous?.liquidityUsd ?? null
        item.priorVolumeUsd = previous?.volumeUsd ?? null
        item.priorReceivedAt = previous ? prior.receivedAt : null
      }
      const data = {status:items.length ? 'ok' : 'empty',reason:null,receivedAt,items}
      entry.previous = {stamp,data}
      return data
    } catch {
      return {status:'unavailable',reason:'malformed-provider',receivedAt,items:[]}
    }
  })()
  cache.entries.set(chain,entry)
  return entry.response
}

// No key implies no transport call. The operator's explicit free-quota setting scopes the Basic endpoint;
// a 402 always stops the read, regardless of that setting. No automatic retries or paid upgrade.
export async function handleDiscovery(params, {env = {}, fetch:request = globalThis.fetch, now = Date.now} = {}) {
  const chain = params.get('chain')
  const category = params.get('category')
  if (params.size !== 2 || !chains.includes(chain) || !categories.includes(category)) return {status:400,body:{error:'Invalid request'}}
  const base = {schema:'peridot.discovery/v1',source:'OKX Onchain OS',chain,category,receivedAt:new Date(now()).toISOString(),items:[]}
  const out = data => ({status:200,body:{...base,...data}})
  if (category === 'smart-money') return out({status:'unsupported',reason:'premium-feed-not-enabled'})
  if (['allocation','lending','vaults'].includes(category)) return out({status:'unsupported',reason:'separate-portfolio-or-venue-source'})
  if (!hasCredentials(env)) return out({status:'unavailable',reason:'credentials-missing'})
  if (env.SENTINEL_ALPHA_OKX_DISCOVERY !== 'free-quota') return out({status:'unavailable',reason:'account-free-quota-unverified'})
  const result = await snapshot(chain,{env,fetch:request,now})
  if (!['ok','empty','stale'].includes(result.status)) return out(result)
  let items = result.items
  if (category === 'launches') items = items.filter(item => item.firstTradeAt && Date.parse(result.receivedAt) - Date.parse(item.firstTradeAt) <= 86_400_000)
  if (category === 'risk') items = items.filter(item => item.risk === 'flagged')
  if (category === 'liquidity') {
    const observed = items.filter(item => item.priorReceivedAt)
    if (items.length && !observed.length) return out({...result,status:'unavailable',reason:'awaiting-second-observation',items:[]})
    items = observed.filter(item => decimalChanged(item.liquidityUsd,item.priorLiquidityUsd) || decimalChanged(item.volumeUsd,item.priorVolumeUsd))
  }
  return out({...result,items,status:result.status === 'stale' ? 'stale' : items.length ? 'ok' : 'empty'})
}
