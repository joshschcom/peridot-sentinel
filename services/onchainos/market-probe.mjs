// Sanitized, read-only OKX Onchain OS Market Discovery entitlement prober.
// Uses the shared rate-limited createProvider() with allowlisted GET/POST plans.
// NEVER returns credentials, authentication headers, raw provider text, or activates paid billing.
import { createProvider, hasCredentials } from './provider.mjs'
import {
  marketAdvancedInfoPlan,
  marketBasicInfoPlan,
  marketHotTokensPlan,
  marketPriceInfoPlan,
  pair,
} from './portfolio-prep/reads.mjs'

export const MARKET_PROBE_SCHEMA = 'peridot.okx-market-entitlement-probe/v1'

export async function probeMarketDiscoveryEntitlement({ env, fetch: request, now = Date.now }) {
  const probedAtUtc = new Date(now()).toISOString()
  if (!hasCredentials(env)) {
    return {
      schema: MARKET_PROBE_SCHEMA,
      probedAtUtc,
      credentialsPresent: false,
      probes: [],
    }
  }

  const provider = createProvider({ env, fetch: request, now })
  const subjectBudget = { remaining: 6 }
  const targets = [
    { id: 'hot-token-196', documentedTier: 'basic', plan: marketHotTokensPlan('196') },
    { id: 'hot-token-501', documentedTier: 'basic', plan: marketHotTokensPlan('501') },
    { id: 'basic-info-196', documentedTier: 'basic', plan: marketBasicInfoPlan('196', pair.WOKB) },
    { id: 'advanced-info-196', documentedTier: 'premium', plan: marketAdvancedInfoPlan('196', pair.WOKB) },
    { id: 'price-info-196', documentedTier: 'premium', plan: marketPriceInfoPlan('196', pair.WOKB) },
  ]

  const probes = []
  for (const t of targets) {
    const res = await provider.read(t.plan, subjectBudget)
    probes.push({
      id: t.id,
      endpoint: t.plan.path.split('?')[0],
      method: t.plan.method,
      documentedTier: t.documentedTier,
      entitled: res.status === 'ok',
      status: res.status,
      reason: res.status === 'ok' ? null : (res.reason ?? res.status),
      itemCount: res.status === 'ok' && Array.isArray(res.body?.data) ? res.body.data.length : null,
    })
  }

  return {
    schema: MARKET_PROBE_SCHEMA,
    probedAtUtc,
    credentialsPresent: true,
    probes,
  }
}
