import assert from 'node:assert/strict'
import test from 'node:test'
import {handleDiscovery,normalizeDiscovery} from './discovery.mjs'
import {createProvider} from './provider.mjs'
import {discoveryPlan} from './portfolio-prep/reads.mjs'

const start = Date.UTC(2026,11,1)
const token = {chainIndex:'196',tokenContractAddress:'0x'+'ab'.repeat(20),tokenSymbol:'ONE',
  liquidity:'2200000.000000000000000001',volume:'30000.0100',price:'1.2',change:'-0.3',holders:'20',
  firstTradeTime:String(start-60_000),riskLevelControl:'4',top10HoldPercent:'35'}
const env = {OKX_API_KEY:'synthetic-key',OKX_API_SECRET:'synthetic-secret',OKX_API_PASSPHRASE:'synthetic-passphrase',SENTINEL_ALPHA_OKX_DISCOVERY:'free-quota'}
function fixture() {
  let time=start, rows=[{...token}], status=200
  const calls=[]
  const now=()=>time
  const fetch=async (url,options)=>{
    calls.push({url,options})
    return Response.json({code:'0',data:rows},{status})
  }
  const opts={env,fetch,now}
  return {opts,calls,setStatus:value=>{status=value},advance:()=>{time+=61_000},setRows:value=>{rows=value},
    read:async category=>(await handleDiscovery(new URLSearchParams({chain:'196',category}),opts)).body}
}

test('discovery requests reject extra parameters, missing credentials and unverified account quota before transport',async()=>{
  const f=fixture(), valid=new URLSearchParams({chain:'196',category:'trending'})
  for (const [params,status] of [[new URLSearchParams('chain=196&chain=1'),400],[new URLSearchParams('chain=196&category=trending&url=x'),400]]) {
    assert.equal((await handleDiscovery(params,f.opts)).status,status)
  }
  assert.equal((await handleDiscovery(valid,{...f.opts,env:{}})).body.reason,'credentials-missing')
  assert.equal((await handleDiscovery(valid,{...f.opts,env:{...env,SENTINEL_ALPHA_OKX_DISCOVERY:undefined}})).body.reason,'account-free-quota-unverified')
  assert.equal((await f.read('smart-money')).reason,'premium-feed-not-enabled')
  assert.equal(f.calls.length,0)
})

test('one signed GET supplies all observed categories, decimal deltas and scoped token identity',async()=>{
  const f=fixture()
  const [trend,launch,risk,first]=await Promise.all(['trending','launches','risk','liquidity'].map(f.read))
  for (const r of [trend,launch,risk]) assert.equal(r.items[0].id,'196:'+token.tokenContractAddress)
  assert.equal(first.reason,'awaiting-second-observation')
  assert.equal(trend.items[0].providerAt,null)
  assert.equal(trend.items[0].risk,'flagged')
  assert.equal(f.calls.length,1)
  assert.equal(f.calls[0].options.method,'GET')
  assert.match(f.calls[0].url,/^https:\/\/web3\.okx\.com\/api\/v6\/dex\/market\/token\/hot-token\?rankingType=4&chainIndex=196&/)
  f.advance(); f.setRows([{...token,liquidity:'2200000.000000000000000002'}])
  const next=await f.read('liquidity')
  assert.equal(next.items[0].priorLiquidityUsd,token.liquidity)
  f.advance(); f.setRows([{...token,liquidity:'2200000.0000000000000000020',volume:'030000.01'}])
  assert.equal((await f.read('liquidity')).status,'empty')
})

test('upstream payment challenge is terminal and does not carry payment instructions or a stale success',async()=>{
  const f=fixture()
  await f.read('trending')
  f.advance(); f.setStatus(402)
  const result=await f.read('trending')
  assert.equal(result.status,'paid');assert.equal(result.reason,'payment-required');assert.deepEqual(result.items,[])
  assert.equal(f.calls.length,2)
  assert.ok(f.calls.every(({options})=>!Object.keys(options.headers).some(key=>/payment|wallet/i.test(key))))
})

test('old data retain their timestamp only after a transient failure and expire', async()=>{
  const f=fixture(), original=await f.read('trending')
  f.advance(); f.setStatus(503)
  const next=await f.read('trending')
  assert.equal(next.status,'stale');assert.equal(next.receivedAt,original.receivedAt)
  for(let i=0;i<16;i++) f.advance()
  assert.equal((await f.read('trending')).status,'unavailable')
})

test('malformed chain, duplicate, decimal, identity and credential echoes never escape',()=>{
  for(const rows of [[{...token,chainIndex:'1'}],[token,token],[{...token,liquidity:'1e2'}],[{...token,top10HoldPercent:'100.00000000000000000001'}],[{...token,tokenContractAddress:'0x0'}],[{...token,tokenSymbol:'synthetic-key'}]]) {
    assert.throws(()=>normalizeDiscovery(rows,'196',start,['synthetic-key']))
  }
  assert.equal(normalizeDiscovery([{...token,tokenSymbol:'<img onerror=alert(1)>',riskLevelControl:'0'}],'196',start)[0].symbol,'UNKNOWN')
  assert.throws(()=>normalizeDiscovery([{...token,tokenContractAddress:'0x'+'0'.repeat(40)}],'196',start))
})

test('a tampered discovery path is refused without spending a call', async()=>{
  const f=fixture()
  const provider=createProvider(f.opts)
  const result=await provider.read({...discoveryPlan('196'),path:'/api/v6/dex/swap'})
  assert.equal(result.status,'unavailable');assert.equal(f.calls.length,0)
})

test('normalizes OKX hot-token wrappers, native sentinels, negative-exponent prices, and bounded >30 result lists', () => {
  const nativeRow = { ...token, tokenContractAddress: '0x' + 'e'.repeat(40), tokenSymbol: 'OKB' }
  const microRow = { ...token, tokenContractAddress: '0x' + 'cd'.repeat(20), price: '3.45e-7', volume: undefined, volume24h: '1200.5', change: undefined, priceChange24h: '-1.25' }
  const wrapped = [{ list: [nativeRow, microRow] }]
  const out = normalizeDiscovery(wrapped, '196', start)
  assert.equal(out.length, 1, 'native sentinel row should be skipped cleanly')
  assert.equal(out[0].priceUsd, '0.000000345')
  assert.equal(out[0].volumeUsd, '1200.5')
  assert.equal(out[0].changePct, '-1.25')

  const fiftyRows = Array.from({ length: 50 }, (_, i) => ({
    ...token,
    tokenContractAddress: '0x' + (i + 1).toString(16).padStart(40, '0'),
  }))
  assert.equal(normalizeDiscovery(fiftyRows, '196', start).length, 30)
  const tooMany = Array.from({ length: 101 }, (_, i) => ({
    ...token,
    tokenContractAddress: '0x' + (i + 1).toString(16).padStart(40, '0'),
  }))
  assert.throws(() => normalizeDiscovery(tooMany, '196', start))
})
