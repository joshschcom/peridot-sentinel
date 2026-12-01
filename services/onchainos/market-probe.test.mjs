import assert from 'node:assert/strict'
import test from 'node:test'
import { MARKET_PROBE_SCHEMA, probeMarketDiscoveryEntitlement } from './market-probe.mjs'

const env = {
  OKX_API_KEY: 'fixture-key-alpha',
  OKX_API_SECRET: 'fixture-secret-alpha',
  OKX_API_PASSPHRASE: 'fixture-pass-alpha',
}

test('probeMarketDiscoveryEntitlement reports credentialsPresent=false without calling fetch when creds missing', async () => {
  let calls = 0
  const out = await probeMarketDiscoveryEntitlement({
    env: {},
    fetch: async () => { calls++; return new Response(null, { status: 200 }) },
    now: () => Date.parse('2026-12-01T14:00:00.000Z'),
  })
  assert.equal(calls, 0)
  assert.equal(out.schema, MARKET_PROBE_SCHEMA)
  assert.equal(out.credentialsPresent, false)
  assert.deepEqual(out.probes, [])
})

test('probeMarketDiscoveryEntitlement distinguishes basic-ok vs premium not-entitled and leaks zero secrets', async () => {
  const seen = []
  const out = await probeMarketDiscoveryEntitlement({
    env,
    now: () => Date.parse('2026-12-01T14:00:00.000Z'),
    fetch: async (url, opts) => {
      seen.push({ url, method: opts.method, hasBody: Boolean(opts.body) })
      if (url.includes('/hot-token')) return Response.json({ code: '0', data: [{ tokenSymbol: 'OKB' }, { tokenSymbol: 'USDC' }] })
      if (url.includes('/basic-info')) return Response.json({ code: '0', data: [{ tokenSymbol: 'WOKB' }] })
      if (url.includes('/advanced-info')) return new Response(env.OKX_API_SECRET, { status: 403 })
      if (url.includes('/price-info')) return Response.json({ code: '50120', msg: env.OKX_API_PASSPHRASE, data: null })
      return new Response(null, { status: 404 })
    },
  })

  assert.equal(out.credentialsPresent, true)
  assert.equal(seen.length, 5)
  assert.equal(out.probes.find((p) => p.id === 'hot-token-196')?.entitled, true)
  assert.equal(out.probes.find((p) => p.id === 'hot-token-196')?.itemCount, 2)
  assert.equal(out.probes.find((p) => p.id === 'basic-info-196')?.entitled, true)
  assert.equal(out.probes.find((p) => p.id === 'advanced-info-196')?.status, 'not-entitled')
  assert.equal(out.probes.find((p) => p.id === 'price-info-196')?.status, 'not-entitled')

  const serialized = JSON.stringify(out)
  assert(!serialized.includes(env.OKX_API_KEY))
  assert(!serialized.includes(env.OKX_API_SECRET))
  assert(!serialized.includes(env.OKX_API_PASSPHRASE))
})
