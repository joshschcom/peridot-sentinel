// An independent, read-only MCP process. Only normalized observations from the discovery reader leave it.
import {pathToFileURL} from 'node:url'
import {Server, StdioServerTransport, CallToolRequestSchema, ListToolsRequestSchema} from '../mcp/runtime/protocol.mjs'
import {allocationTool,analyzeAllocationDrift} from './allocation.mjs'
import {handleDiscovery,tokenIdentity} from '../onchainos/discovery.mjs'

const chains = ['196','1','501','8453']
const operations = {
  read_trending_token_sample: {category:'trending',description:'Read the one-hour OKX trending token sample.'},
  read_recent_launch_sample: {category:'launches',description:'Find tokens in the trending sample whose first observed trade occurred in the past 24 hours.'},
  inspect_sampled_token: {category:'trending',token:true,description:'Inspect available market data and provider risk flags for one exact token in the trending sample.'},
  read_sampled_liquidity: {category:'trending',token:true,description:'Read current liquidity and previous observation for an exact token in the trending sample.'},
  read_sampled_concentration: {category:'trending',token:true,description:'Read the reported top-ten holder percentage for one exact token in the trending sample.'},
}
export const catalog = Object.entries(operations).map(([name,op]) => ({
  name,description:op.description,annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:true},
  inputSchema:{type:'object',additionalProperties:false,properties:{chain:{type:'string',enum:chains},
    ...(op.token ? {address:{type:'string',minLength:32,maxLength:44}} : {})},required:op.token ? ['chain','address'] : ['chain']},
}))

catalog.push(allocationTool)

export async function handle(name,args,options = {}) {
  const error = reason => ({isError:true,content:[{type:'text',text:reason}]})
  if (name === allocationTool.name) {
    try {
      const result = analyzeAllocationDrift(args,(options.now ?? Date.now)())
      return {content:[{type:'text',text:JSON.stringify(result)}],structuredContent:{result}}
    } catch { return error('Invalid targets, holdings, source, timestamp or threshold') }
  }
  if (!Object.hasOwn(operations,name) || !args || typeof args !== 'object' || Array.isArray(args)) return error('Invalid request')
  const op = operations[name]
  if (!chains.includes(args.chain) || Object.keys(args).length !== (op.token ? 2 : 1)) return error('Invalid arguments')
  let address
  if (op.token) {
    try { address = tokenIdentity(args.chain,args.address) } catch { return error('Invalid token identity') }
  }
  const {body} = await handleDiscovery(new URLSearchParams({chain:args.chain,category:op.category}),options)
  let result = body
  if (op.token && ['ok','empty','stale'].includes(body.status)) {
    const row = body.items.find(item => item.address === address)
    const {items,...base} = body
    if (!row) result = {...base,status:'unavailable',reason:'token-outside-observed-sample',item:null}
    else if (name === 'read_sampled_concentration') result = {...base,item:{id:row.id,top10HoldPct:row.top10HoldPct},
      ...(row.top10HoldPct === null ? {status:'unavailable',reason:'concentration-unavailable'} : {})}
    else if (name === 'read_sampled_liquidity') result = {...base,item:{id:row.id,liquidityUsd:row.liquidityUsd,priorLiquidityUsd:row.priorLiquidityUsd,priorReceivedAt:row.priorReceivedAt},
      ...(row.liquidityUsd === null ? {status:'unavailable',reason:'liquidity-unavailable'} : {})}
    else result = {...base,item:row}
  }
  return {content:[{type:'text',text:JSON.stringify(result)}],structuredContent:{result}}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = {
    OKX_API_KEY:process.env.OKX_API_KEY,
    OKX_API_SECRET:process.env.OKX_API_SECRET ?? process.env.OKX_SECRET_KEY,
    OKX_API_PASSPHRASE:process.env.OKX_API_PASSPHRASE ?? process.env.OKX_PASSPHRASE,
    SENTINEL_ALPHA_OKX_DISCOVERY:process.env.SENTINEL_ALPHA_OKX_DISCOVERY,
  }
  const server = new Server({name:'sentinel-alpha-research',version:'1.0.0'},{capabilities:{tools:{}}})
  server.setRequestHandler(ListToolsRequestSchema,async () => ({tools:catalog}))
  server.setRequestHandler(CallToolRequestSchema,req => handle(req.params.name,req.params.arguments,{env}))
  await server.connect(new StdioServerTransport())
}
