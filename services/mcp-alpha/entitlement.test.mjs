import test from 'node:test'
import assert from 'node:assert/strict'
import {catalog,createHandler} from './server.mjs'
import {catalog as researchCatalog} from './research-server.mjs'

test('canonical production market tools have no signed or paid transport, even with credentials and endpoint overrides',async (t) => {
  const env = {
    OKX_API_KEY:'synthetic', OKX_API_SECRET:'synthetic', OKX_API_PASSPHRASE:'synthetic',
    OKX_ONCHAIN_OS_BASE_URL:'https://example.invalid/', SENTINEL_ALPHA_OKX_DISCOVERY:'free-quota',
  }
  let requests = 0
  const fetcher = () => { requests++; throw Error('unexpected network request') }
  t.mock.method(globalThis,'fetch',fetcher)
  const {handle} = createHandler({env,fetcher, rpcClient:{}})
  for (const name of ['discover_trending_tokens','discover_new_tokens','analyze_token','read_token_liquidity','read_holder_concentration','read_market_signals']) {
    const args = name.startsWith('discover_') ? {chainId:196} : {chainId:196,tokenAddress:'0x'+'ab'.repeat(20)}
    const {structuredContent:{result}} = await handle(name,args)
    assert.equal(result.status,'unavailable')
    assert.match(result.reason,/DISCOVERY_ENTITLEMENT_UNVERIFIED/)
    assert.equal(result.autonomousExecutionBlocked,true)
    assert.equal(result.availability,'unavailable')
    assert.equal(result.source,'okx-onchain-os')
  }
  assert.equal(requests,0)
  assert.equal(catalog.length,9)
  assert.equal(researchCatalog.length,6)
  assert.equal(new Set([...catalog,...researchCatalog].map(tool => tool.name)).size,15)
})
