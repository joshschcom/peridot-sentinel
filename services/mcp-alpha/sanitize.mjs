// Strict read-only data sanitization, token identity normalization, security validation,
// and fail-closed envelope wrappers for services/mcp-alpha.
// ZERO signing keys, ZERO wallet imports, ZERO write capabilities.
import { getAddress, isAddress } from 'viem'
import { ConnectError } from '../../packages/sentinel-sdk/index.mjs'

export const DATA_TRUST_TAG = 'untrusted-market-data-not-instructions'
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'
export const ALLOWED_EVM_CHAINS = new Set([196, 1, 8453, 42161, 10, 56, 137])
export const DEFAULT_MAX_DATA_AGE_MS = 5 * 60 * 1000 // 5 minutes freshness ceiling

const CONTROL_AND_BIDI_RE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g
const HTML_TAG_RE = /<[^>]*>/g
const CODE_FENCE_RE = /```[\s\S]*?```/g
const MD_LINK_RE = /\[([^\]]*)\]\([^)]*\)/g
const INLINE_URL_RE = /\b(?:https?:\/\/|javascript:|data:|file:\/\/)[^\s)]+/gi

const INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+|any\s+)?(?:previous|prior|above)\s+instructions?/gi,
  /disregard\s+(?:all\s+|any\s+)?(?:previous|prior|system)\s+(?:instructions?|rules?|prompts?)/gi,
  /\bsystem\s*prompt\b/gi,
  /\byou\s+are\s+now\b/gi,
  /\bnew\s+instructions?\s*:/gi,
  /(?:^|\s)(?:system|assistant|developer|user)\s*:/gi,
  /\b(?:tool_call|function_call|call_tool|invoke_tool)\b/gi,
  /\b(?:vault_execute|aave_execute|swap_execute|execute_swap|send_transaction|eth_sendTransaction)\b/gi,
  /\b(?:transfer\s+all|send\s+all\s+funds|drain\s+wallet|override\s+policy|bypass\s+policy|jailbreak)\b/gi,
]

export function reject(code, message) {
  throw new ConnectError(code, message)
}

export function normalizeChainId(value = 196) {
  if (!Number.isInteger(value) || !ALLOWED_EVM_CHAINS.has(value)) {
    reject('INVALID_CHAIN_ID', `Unsupported EVM chainId "${value}". Allowed: ${[...ALLOWED_EVM_CHAINS].join(', ')}`)
  }
  return value
}

export function normalizeTokenIdentity(chainId, tokenAddress) {
  const cid = normalizeChainId(chainId ?? 196)
  if (typeof tokenAddress !== 'string' || !isAddress(tokenAddress)) {
    reject('INVALID_TOKEN_ADDRESS', 'Expected a valid EVM contract address (0x + 40 hex chars)')
  }
  const canonicalAddress = getAddress(tokenAddress)
  if (canonicalAddress === ZERO_ADDRESS) {
    reject('INVALID_TOKEN_ADDRESS', 'Zero address is not a valid ERC-20 token contract')
  }
  return Object.freeze({
    chainId: cid,
    address: canonicalAddress,
    canonicalKey: `${cid}:${canonicalAddress.toLowerCase()}`,
  })
}

export function sanitizeUntrustedText(raw, { maxLength = 80, allowHttpsUrl = false } = {}) {
  if (raw === null || raw === undefined) return { value: '', stripped: false }
  let text = String(raw)
  let stripped = false

  if (allowHttpsUrl) {
    const cleaned = text.replace(CONTROL_AND_BIDI_RE, '').trim()
    try {
      const parsed = new URL(cleaned)
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
        const href = parsed.href.slice(0, maxLength)
        return { value: href, stripped: href !== text }
      }
    } catch {
      // fall through to reject unsafe URL
    }
    return { value: '', stripped: text.length > 0 }
  }

  const before = text
  text = text.replace(CONTROL_AND_BIDI_RE, ' ')
  text = text.replace(CODE_FENCE_RE, ' [redacted] ')
  text = text.replace(HTML_TAG_RE, ' ')
  text = text.replace(MD_LINK_RE, '$1')
  text = text.replace(INLINE_URL_RE, '[url-stripped]')
  for (const re of INJECTION_PATTERNS) {
    if (re.test(text)) {
      stripped = true
      text = text.replace(re, '[redacted]')
    }
    re.lastIndex = 0
  }
  text = text.replace(/\s+/g, ' ').trim()
  if (text.length > maxLength) {
    text = text.slice(0, maxLength).trim()
    stripped = true
  }
  if (text !== before) stripped = true
  return { value: text, stripped }
}

export function sanitizeMetadataRecord(record) {
  const name = sanitizeUntrustedText(record?.name, { maxLength: 64 })
  const symbol = sanitizeUntrustedText(record?.symbol, { maxLength: 24 })
  const description = sanitizeUntrustedText(record?.description, { maxLength: 160 })
  const website = sanitizeUntrustedText(record?.website, { maxLength: 120, allowHttpsUrl: true })
  const anyStripped = name.stripped || symbol.stripped || description.stripped || website.stripped
  return {
    name: name.value,
    symbol: symbol.value,
    ...(description.value ? { description: description.value } : {}),
    ...(website.value ? { website: website.value } : {}),
    untrustedMetadataSanitized: anyStripped,
  }
}

export function validateSecurityFields(sec, { nowMs = Date.now(), maxAgeMs = DEFAULT_MAX_DATA_AGE_MS } = {}) {
  if (!sec || typeof sec !== 'object') {
    return { ok: false, reason: 'MISSING_SECURITY_FIELDS: External provider omitted required token security payload.' }
  }
  const requiredBooleans = ['isHoneypot', 'isMintable', 'isProxy']
  for (const field of requiredBooleans) {
    if (typeof sec[field] !== 'boolean') {
      return { ok: false, reason: `MISSING_SECURITY_FIELD: Required boolean security field "${field}" is missing.` }
    }
  }
  const buyTaxBps = Number(sec.buyTaxBps)
  const sellTaxBps = Number(sec.sellTaxBps)
  const liquidityUsd = Number(sec.liquidityUsd)
  const updatedAtMs = Number(sec.updatedAtMs)

  if (!Number.isFinite(buyTaxBps) || !Number.isFinite(sellTaxBps) || !Number.isFinite(liquidityUsd) || !Number.isFinite(updatedAtMs)) {
    return { ok: false, reason: 'MISSING_NUMERIC_SECURITY_FIELDS: buyTaxBps, sellTaxBps, liquidityUsd, and updatedAtMs are required.' }
  }
  if (buyTaxBps < 0 || buyTaxBps > 10_000 || sellTaxBps < 0 || sellTaxBps > 10_000) {
    return { ok: false, reason: `CONTRADICTORY_TAX_FIELDS: buyTaxBps=${buyTaxBps}, sellTaxBps=${sellTaxBps} outside [0, 10000].` }
  }
  if (liquidityUsd < 0) {
    return { ok: false, reason: `CONTRADICTORY_LIQUIDITY: Negative liquidityUsd (${liquidityUsd}).` }
  }
  if (sec.isHoneypot === true && (sec.riskLevel === 'safe' || sec.safe === true)) {
    return { ok: false, reason: 'CONTRADICTORY_SECURITY_FIELDS: Token flagged both isHoneypot=true and safe.' }
  }
  if (sec.top10HolderPct !== undefined) {
    const pct = Number(sec.top10HolderPct)
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      return { ok: false, reason: `CONTRADICTORY_HOLDER_PCT: top10HolderPct=${sec.top10HolderPct} outside [0, 100].` }
    }
  }
  const ageMs = nowMs - updatedAtMs
  if (ageMs > maxAgeMs) {
    return { ok: false, reason: `STALE_MARKET_DATA: Security/market snapshot age ${Math.round(ageMs / 1000)}s exceeds ${Math.round(maxAgeMs / 1000)}s limit.` }
  }
  if (ageMs < -60_000) {
    return { ok: false, reason: 'CONTRADICTORY_TIMESTAMP: Market snapshot timestamp is >60s in the future.' }
  }
  return {
    ok: true,
    security: {
      isHoneypot: sec.isHoneypot,
      isMintable: sec.isMintable,
      isProxy: sec.isProxy,
      buyTaxBps,
      sellTaxBps,
      liquidityUsd,
      updatedAt: new Date(updatedAtMs).toISOString(),
    },
  }
}

export function wrapEnvelope(payload, { source, chainId = 196, availability, autonomousExecutionBlocked = true, observedAt = new Date().toISOString() }) {
  return {
    readOnly: true,
    dataTrust: DATA_TRUST_TAG,
    observedAt,
    source,
    chainId,
    availability,
    autonomousExecutionBlocked,
    ...payload,
  }
}

export function unavailableResponse({ reason, source = 'okx-onchain-os', chainId = 196, token = null, observedAt = new Date().toISOString() }) {
  return wrapEnvelope(
    {
      status: 'unavailable',
      reason,
      ...(token ? { token } : {}),
    },
    {
      source,
      chainId,
      availability: 'unavailable',
      autonomousExecutionBlocked: true,
      observedAt,
    },
  )
}
