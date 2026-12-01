import test from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {Client,StdioClientTransport} from '../mcp/runtime/protocol.mjs'
import {catalog,handle} from './research-server.mjs'

test('MCP catalog contains only typed observations; token reads bind exact chain and address', async()=>{
  const address='0x'+'ab'.repeat(20)
  const opts={env:{OKX_API_KEY:'synthetic-key',OKX_API_SECRET:'synthetic-secret',OKX_API_PASSPHRASE:'synthetic-passphrase',SENTINEL_ALPHA_OKX_DISCOVERY:'free-quota'},
    fetch:async()=>Response.json({code:'0',data:[{chainIndex:'196',tokenContractAddress:address,tokenSymbol:'ONE',top10HoldPercent:'42.30',liquidity:'123.456'}]})}
  const parsed=response=>response.structuredContent.result
  assert.ok(catalog.every(tool=>tool.annotations.readOnlyHint && !tool.annotations.destructiveHint))
  const holder=parsed(await handle('read_sampled_concentration',{chain:'196',address},opts))
  assert.deepEqual(holder.item,{id:'196:'+address,top10HoldPct:'42.30'})
  const liquidity=parsed(await handle('read_sampled_liquidity',{chain:'196',address},opts))
  assert.equal(liquidity.item.liquidityUsd,'123.456')
  assert.equal(liquidity.item.priorReceivedAt,null)
  assert.equal(parsed(await handle('inspect_sampled_token',{chain:'196',address:'0x'+'ef'.repeat(20)},opts)).reason,'token-outside-observed-sample')
  assert.equal((await handle('execute_swap',{chain:'196'},opts)).isError,true)
  assert.equal((await handle('inspect_sampled_token',{chain:'196',address,url:'external'},opts)).isError,true)
})

test('stdio client discovers six read-only research tools and receives a scoped missing-account response',async()=>{
  const client=new Client({name:'alpha-test',version:'1'})
  try {
    await client.connect(new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('./research-server.mjs',import.meta.url))],env:{},stderr:'pipe'}))
    const {tools}=await client.listTools()
    assert.deepEqual(tools.map(t=>t.name),catalog.map(t=>t.name))
    assert.equal(tools.length,6)
    const response=await client.callTool({name:'read_trending_token_sample',arguments:{chain:'196'}})
    assert.equal(response.structuredContent.result.reason,'credentials-missing')
    assert.deepEqual(response.structuredContent.result.items,[])
    const asset={chain:'196',address:'0x'+'ab'.repeat(20)}
    const drift=await client.callTool({name:'analyze_allocation_drift',arguments:{
      targets:[{...asset,targetBps:10000}],holdings:[{...asset,valueUsd:'1.00'}],
      source:'manual',observedAt:new Date().toISOString(),thresholdBps:100,
    }})
    assert.equal(drift.structuredContent.result.status,'ok')
    assert.equal(drift.structuredContent.result.items[0].driftBps,0)
  } finally {await client.close()}
})
