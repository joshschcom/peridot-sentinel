// Read-only OKX Onchain OS quote adapter for services/mcp-mainnet.
// Uses authenticated local OKX reader when server env holds OKX_API_* (e.g., via with-okx-env.sh),
// otherwise falls back to the public read-only Vercel quote route.
// NEVER exposes credentials, signing headers, or raw provider errors to the LLM.
import { quote as localOkxQuote, pair as okxPair } from '../onchainos/quote.mjs'

export const DEFAULT_VERCEL_ORIGIN = 'https://peridot-sentinel.vercel.app'
const UNSIGNED_RE = /^(?:0|[1-9][0-9]{0,77})$/
const SECRET_PATTERN = /(?:OK[-_]ACCESS[-_]|OKX_API_|Bearer\s+|-----BEGIN.*PRIVATE KEY|(?:api[-_ ]?key|passphrase|secret[-_ ]?key))/i

function hasLocalOkxEnv(env) {
  return ['OKX_API_KEY', 'OKX_API_SECRET', 'OKX_API_PASSPHRASE'].every(
    (k) => typeof env?.[k] === 'string' && env[k].trim().length > 0,
  )
}

function validatePositiveUint(value) {
  return typeof value === 'string' && UNSIGNED_RE.test(value) && BigInt(value) > 0n && BigInt(value) < (1n << 256n)
}

export async function fetchOkxQuote({
  from,
  amountInRaw,
  env = process.env,
  fetchImpl = globalThis.fetch,
  vercelOrigin = env.MAINNET_MCP_VERCEL_ORIGIN ?? DEFAULT_VERCEL_ORIGIN,
  localQuoteFn = localOkxQuote,
} = {}) {
  const requestedAt = new Date().toISOString()
  const tokenIn = from === 'WOKB' ? okxPair.WOKB : okxPair.USDC
  const tokenOut = from === 'WOKB' ? okxPair.USDC : okxPair.WOKB

  // Path A: Authenticated local OKX Onchain OS (credentials stay strictly in server process)
  if (hasLocalOkxEnv(env)) {
    try {
      const q = await localQuoteFn(from, amountInRaw, { env, fetch: fetchImpl })
      if (!q || !validatePositiveUint(q.amountOut)) {
        return {
          source: 'OKX Onchain OS',
          via: 'okx-authenticated-local',
          chainId: 196,
          status: 'unavailable',
          reason: 'malformed-quote',
          tokenIn,
          tokenOut,
          amountInRaw,
          amountOutRaw: null,
          observedAt: requestedAt,
        }
      }
      return {
        source: 'OKX Onchain OS',
        via: 'okx-authenticated-local',
        chainId: 196,
        status: 'ok',
        reason: null,
        tokenIn,
        tokenOut,
        amountInRaw,
        amountOutRaw: q.amountOut,
        observedAt: q.observedAt ?? requestedAt,
      }
    } catch {
      return {
        source: 'OKX Onchain OS',
        via: 'okx-authenticated-local',
        chainId: 196,
        status: 'unavailable',
        reason: 'okx-quote-unavailable',
        tokenIn,
        tokenOut,
        amountInRaw,
        amountOutRaw: null,
        observedAt: requestedAt,
      }
    }
  }

  // Path B: Read-only hosted Vercel OKX quote route (no credentials required in server env)
  try {
    const origin = new URL(vercelOrigin)
    if (origin.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(origin.hostname)) {
      throw Error('Invalid quote origin')
    }
    const url = new URL(`/api/onchainos/quote?from=${encodeURIComponent(from)}&amount=${encodeURIComponent(amountInRaw)}`, origin)
    const response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) {
      return {
        source: 'OKX Onchain OS',
        via: 'vercel-readonly-route',
        chainId: 196,
        status: 'unavailable',
        reason: `http-${response.status}`,
        tokenIn,
        tokenOut,
        amountInRaw,
        amountOutRaw: null,
        observedAt: requestedAt,
      }
    }
    const text = await response.text()
    if (SECRET_PATTERN.test(text)) {
      return {
        source: 'OKX Onchain OS',
        via: 'vercel-readonly-route',
        chainId: 196,
        status: 'unavailable',
        reason: 'sanitization-failed',
        tokenIn,
        tokenOut,
        amountInRaw,
        amountOutRaw: null,
        observedAt: requestedAt,
      }
    }
    const body = JSON.parse(text)
    if (
      body?.schema !== 'peridot.okx-quote/v1' ||
      body?.chainId !== 196 ||
      body?.tokenIn?.toLowerCase() !== tokenIn ||
      body?.tokenOut?.toLowerCase() !== tokenOut ||
      body?.amountIn !== amountInRaw
    ) {
      return {
        source: 'OKX Onchain OS',
        via: 'vercel-readonly-route',
        chainId: 196,
        status: 'unavailable',
        reason: 'malformed-route-response',
        tokenIn,
        tokenOut,
        amountInRaw,
        amountOutRaw: null,
        observedAt: requestedAt,
      }
    }
    if (body.status !== 'ok' || !validatePositiveUint(body.amountOut)) {
      return {
        source: 'OKX Onchain OS',
        via: 'vercel-readonly-route',
        chainId: 196,
        status: 'unavailable',
        reason: typeof body.reason === 'string' && /^[a-z0-9-]{1,40}$/.test(body.reason) ? body.reason : 'quote-unavailable',
        tokenIn,
        tokenOut,
        amountInRaw,
        amountOutRaw: null,
        observedAt: typeof body.observedAt === 'string' ? body.observedAt : requestedAt,
      }
    }
    return {
      source: 'OKX Onchain OS',
      via: 'vercel-readonly-route',
      chainId: 196,
      status: 'ok',
      reason: null,
      tokenIn,
      tokenOut,
      amountInRaw,
      amountOutRaw: body.amountOut,
      observedAt: typeof body.observedAt === 'string' ? body.observedAt : requestedAt,
    }
  } catch {
    return {
      source: 'OKX Onchain OS',
      via: 'vercel-readonly-route',
      chainId: 196,
      status: 'unavailable',
      reason: 'route-unreachable',
      tokenIn,
      tokenOut,
      amountInRaw,
      amountOutRaw: null,
      observedAt: requestedAt,
    }
  }
}
