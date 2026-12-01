// Authenticated read-only OKX Onchain OS market analytics client for services/mcp-alpha.
// Strictly READ-ONLY. Fails closed whenever credentials, endpoint tier, or security fields
// are missing, stale, or contradictory. NEVER fabricates token opportunities or safety scores.
import { createHmac } from 'node:crypto'
import {
  normalizeChainId,
  normalizeTokenIdentity,
  sanitizeMetadataRecord,
  sanitizeUntrustedText,
  unavailableResponse,
  validateSecurityFields,
  wrapEnvelope,
} from './sanitize.mjs'

export const DEFAULT_OKX_BASE_URL = 'https://web3.okx.com'
const SOURCE = 'okx-onchain-os'

export function readOkxCredentials(env = process.env) {
  const apiKey = (env.OKX_API_KEY ?? '').trim()
  const apiSecret = (env.OKX_API_SECRET ?? env.OKX_SECRET_KEY ?? '').trim()
  const passphrase = (env.OKX_API_PASSPHRASE ?? env.OKX_PASSPHRASE ?? '').trim()
  if (!apiKey || !apiSecret || !passphrase) return null
  return { apiKey, apiSecret, passphrase }
}

function buildOkxHeaders(creds, method, requestPath, timestamp) {
  const prehash = `${timestamp}${method.toUpperCase()}${requestPath}`
  const sign = createHmac('sha256', creds.apiSecret).update(prehash).digest('base64')
  return {
    'OK-ACCESS-KEY': creds.apiKey,
    'OK-ACCESS-SIGN': sign,
    'OK-ACCESS-TIMESTAMP': timestamp,
    'OK-ACCESS-PASSPHRASE': creds.passphrase,
    Accept: 'application/json',
  }
}

export function createOkxMarketClient({ env = process.env, fetcher = fetch, now = () => Date.now() } = {}) {
  const baseUrl = (env.OKX_ONCHAIN_OS_BASE_URL ?? DEFAULT_OKX_BASE_URL).replace(/\/+$/, '')

  async function requestJson(requestPath, { chainId, token = null }) {
    const observedAt = new Date(now()).toISOString()
    const creds = readOkxCredentials(env)
    if (!creds) {
      return {
        ok: false,
        response: unavailableResponse({
          reason:
            'MISSING_OKX_ONCHAIN_OS_CREDENTIALS: Set OKX_API_KEY, OKX_API_SECRET, and OKX_API_PASSPHRASE on the server to query live OKX Onchain OS endpoints. Synthetic data is forbidden.',
          source: SOURCE,
          chainId,
          token,
          observedAt,
        }),
      }
    }

    const timestamp = new Date(now()).toISOString()
    let res
    try {
      res = await fetcher(`${baseUrl}${requestPath}`, {
        method: 'GET',
        headers: buildOkxHeaders(creds, 'GET', requestPath, timestamp),
        signal: AbortSignal.timeout(12_000),
      })
    } catch {
      return {
        ok: false,
        response: unavailableResponse({
          reason: 'UPSTREAM_NETWORK_ERROR: Failed to reach OKX Onchain OS market endpoint.',
          source: SOURCE,
          chainId,
          token,
          observedAt,
        }),
      }
    }

    if (!res || !res.ok) {
      const code = res?.status ?? 'unknown'
      return {
        ok: false,
        response: unavailableResponse({
          reason: `UPSTREAM_ENDPOINT_UNAVAILABLE: OKX Onchain OS returned HTTP ${code} (tier/auth/rate-limit unavailable).`,
          source: SOURCE,
          chainId,
          token,
          observedAt,
        }),
      }
    }

    let body
    try {
      body = await res.json()
    } catch {
      return {
        ok: false,
        response: unavailableResponse({
          reason: 'MALFORMED_UPSTREAM_JSON: OKX Onchain OS returned non-JSON payload.',
          source: SOURCE,
          chainId,
          token,
          observedAt,
        }),
      }
    }

    if (body?.code !== undefined && String(body.code) !== '0') {
      const safeMsg = sanitizeUntrustedText(body.msg ?? 'upstream error', { maxLength: 100 }).value
      return {
        ok: false,
        response: unavailableResponse({
          reason: `UPSTREAM_API_ERROR_${body.code}: ${safeMsg}`,
          source: SOURCE,
          chainId,
          token,
          observedAt,
        }),
      }
    }

    return { ok: true, data: body?.data ?? null, observedAt }
  }

  function normalizeListItems(rawList, chainId, observedAt) {
    if (!Array.isArray(rawList)) {
      return unavailableResponse({
        reason: 'MISSING_LIST_PAYLOAD: Upstream did not return an array of token records.',
        source: SOURCE,
        chainId,
        observedAt,
      })
    }
    const items = []
    let droppedForMissingOrInvalidSecurity = 0

    for (const raw of rawList) {
      let identity
      try {
        identity = normalizeTokenIdentity(chainId, raw?.tokenContractAddress ?? raw?.address)
      } catch {
        droppedForMissingOrInvalidSecurity++
        continue
      }
      const sec = validateSecurityFields(raw?.security, { nowMs: now() })
      if (!sec.ok) {
        droppedForMissingOrInvalidSecurity++
        continue
      }
      const meta = sanitizeMetadataRecord(raw)
      const priceUsd = Number(raw?.priceUsd)
      const volume24hUsd = Number(raw?.volume24hUsd)
      items.push({
        token: identity,
        metadata: meta,
        metrics: {
          priceUsd: Number.isFinite(priceUsd) && priceUsd >= 0 ? priceUsd : null,
          volume24hUsd: Number.isFinite(volume24hUsd) && volume24hUsd >= 0 ? volume24hUsd : null,
        },
        security: sec.security,
      })
    }

    if (items.length === 0 && rawList.length > 0) {
      return unavailableResponse({
        reason: `FAIL_CLOSED_SECURITY_GATE: All ${rawList.length} candidate token records lacked valid, fresh, non-contradictory security fields.`,
        source: SOURCE,
        chainId,
        observedAt,
      })
    }

    return wrapEnvelope(
      {
        status: 'ok',
        count: items.length,
        droppedForMissingOrInvalidSecurity,
        items,
      },
      {
        source: SOURCE,
        chainId,
        availability: 'live',
        autonomousExecutionBlocked: true,
        observedAt,
      },
    )
  }

  return {
    async discover_trending_tokens({ chainId = 196, limit = 10 }) {
      const cid = normalizeChainId(chainId)
      const q = `/api/v5/dex/market/token/trending?chainIndex=${cid}&limit=${limit}`
      const res = await requestJson(q, { chainId: cid })
      if (!res.ok) return res.response
      return normalizeListItems(res.data, cid, res.observedAt)
    },

    async discover_new_tokens({ chainId = 196, limit = 10 }) {
      const cid = normalizeChainId(chainId)
      const q = `/api/v5/dex/market/token/new?chainIndex=${cid}&limit=${limit}`
      const res = await requestJson(q, { chainId: cid })
      if (!res.ok) return res.response
      return normalizeListItems(res.data, cid, res.observedAt)
    },

    async analyze_token({ chainId = 196, tokenAddress }) {
      const token = normalizeTokenIdentity(chainId, tokenAddress)
      const q = `/api/v5/dex/market/token/analysis?chainIndex=${token.chainId}&tokenContractAddress=${token.address}`
      const res = await requestJson(q, { chainId: token.chainId, token })
      if (!res.ok) return res.response

      const item = Array.isArray(res.data) ? res.data[0] : res.data
      const sec = validateSecurityFields(item?.security, { nowMs: now() })
      if (!sec.ok) {
        return unavailableResponse({
          reason: sec.reason,
          source: SOURCE,
          chainId: token.chainId,
          token,
          observedAt: res.observedAt,
        })
      }

      const meta = sanitizeMetadataRecord(item)
      const priceUsd = Number(item?.priceUsd)
      const marketCapUsd = Number(item?.marketCapUsd)
      return wrapEnvelope(
        {
          status: 'ok',
          token,
          metadata: meta,
          market: {
            priceUsd: Number.isFinite(priceUsd) && priceUsd >= 0 ? priceUsd : null,
            marketCapUsd: Number.isFinite(marketCapUsd) && marketCapUsd >= 0 ? marketCapUsd : null,
          },
          security: sec.security,
        },
        {
          source: SOURCE,
          chainId: token.chainId,
          availability: 'live',
          autonomousExecutionBlocked: true,
          observedAt: res.observedAt,
        },
      )
    },

    async read_token_liquidity({ chainId = 196, tokenAddress }) {
      const token = normalizeTokenIdentity(chainId, tokenAddress)
      const q = `/api/v5/dex/market/token/liquidity?chainIndex=${token.chainId}&tokenContractAddress=${token.address}`
      const res = await requestJson(q, { chainId: token.chainId, token })
      if (!res.ok) return res.response

      const item = Array.isArray(res.data) ? res.data[0] : res.data
      const sec = validateSecurityFields(item?.security, { nowMs: now() })
      if (!sec.ok) {
        return unavailableResponse({
          reason: sec.reason,
          source: SOURCE,
          chainId: token.chainId,
          token,
          observedAt: res.observedAt,
        })
      }
      const pools = Array.isArray(item?.pools)
        ? item.pools.slice(0, 10).map((p) => ({
            dex: sanitizeUntrustedText(p?.dex, { maxLength: 40 }).value,
            poolAddress: typeof p?.poolAddress === 'string' ? sanitizeUntrustedText(p.poolAddress, { maxLength: 64 }).value : '',
            liquidityUsd: Number.isFinite(Number(p?.liquidityUsd)) && Number(p.liquidityUsd) >= 0 ? Number(p.liquidityUsd) : null,
          }))
        : []

      return wrapEnvelope(
        {
          status: 'ok',
          token,
          totalLiquidityUsd: sec.security.liquidityUsd,
          poolCount: pools.length,
          pools,
          security: sec.security,
        },
        {
          source: SOURCE,
          chainId: token.chainId,
          availability: 'live',
          autonomousExecutionBlocked: true,
          observedAt: res.observedAt,
        },
      )
    },

    async read_holder_concentration({ chainId = 196, tokenAddress }) {
      const token = normalizeTokenIdentity(chainId, tokenAddress)
      const q = `/api/v5/dex/market/token/holders?chainIndex=${token.chainId}&tokenContractAddress=${token.address}`
      const res = await requestJson(q, { chainId: token.chainId, token })
      if (!res.ok) return res.response

      const item = Array.isArray(res.data) ? res.data[0] : res.data
      const sec = validateSecurityFields(item?.security, { nowMs: now() })
      if (!sec.ok) {
        return unavailableResponse({
          reason: sec.reason,
          source: SOURCE,
          chainId: token.chainId,
          token,
          observedAt: res.observedAt,
        })
      }
      const top10Pct = Number(item?.top10HolderPct ?? item?.security?.top10HolderPct)
      const holderCount = Number(item?.holderCount)
      if (!Number.isFinite(top10Pct) || top10Pct < 0 || top10Pct > 100 || !Number.isFinite(holderCount) || holderCount < 0) {
        return unavailableResponse({
          reason: 'MISSING_OR_INVALID_HOLDER_METRICS: top10HolderPct or holderCount missing or out of bounds.',
          source: SOURCE,
          chainId: token.chainId,
          token,
          observedAt: res.observedAt,
        })
      }

      return wrapEnvelope(
        {
          status: 'ok',
          token,
          holderCount,
          top10HolderPct: top10Pct,
          security: sec.security,
        },
        {
          source: SOURCE,
          chainId: token.chainId,
          availability: 'live',
          autonomousExecutionBlocked: true,
          observedAt: res.observedAt,
        },
      )
    },

    async read_market_signals({ chainId = 196, tokenAddress }) {
      const token = normalizeTokenIdentity(chainId, tokenAddress)
      const q = `/api/v5/dex/market/token/signals?chainIndex=${token.chainId}&tokenContractAddress=${token.address}`
      const res = await requestJson(q, { chainId: token.chainId, token })
      if (!res.ok) return res.response

      const item = Array.isArray(res.data) ? res.data[0] : res.data
      const sec = validateSecurityFields(item?.security, { nowMs: now() })
      if (!sec.ok) {
        return unavailableResponse({
          reason: sec.reason,
          source: SOURCE,
          chainId: token.chainId,
          token,
          observedAt: res.observedAt,
        })
      }
      const signals = Array.isArray(item?.signals)
        ? item.signals.slice(0, 10).map((s) => ({
            type: sanitizeUntrustedText(s?.type, { maxLength: 32 }).value,
            summary: sanitizeUntrustedText(s?.summary, { maxLength: 140 }).value,
          }))
        : []

      return wrapEnvelope(
        {
          status: 'ok',
          token,
          signalCount: signals.length,
          signals,
          security: sec.security,
        },
        {
          source: SOURCE,
          chainId: token.chainId,
          availability: 'live',
          autonomousExecutionBlocked: true,
          observedAt: res.observedAt,
        },
      )
    },
  }
}
