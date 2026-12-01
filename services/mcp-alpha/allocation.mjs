import {tokenIdentity} from '../onchainos/discovery.mjs'

const chains = ['196', '1', '501', '8453']
const MAX_AGE_MS = 300_000
const MAX_ASSETS = 40
const usdPattern = '^(0|[1-9][0-9]{0,59})(\\.[0-9]{1,18})?$'
const basisPoints = {type:'integer', minimum:0, maximum:10000}
const identity = {chain:{type:'string',enum:chains},address:{type:'string',minLength:32,maxLength:44}}

function rowsSchema(field, valueSchema) {
  return {type:'array',minItems:1,maxItems:MAX_ASSETS,items:{type:'object',additionalProperties:false,
    properties:{...identity,[field]:valueSchema},required:['chain','address',field]}}
}

export const allocationTool = {
  name:'analyze_allocation_drift',
  description:'Compare target weights with an explicitly supplied USD holdings snapshot. Include zero-valued holdings for known unheld target assets. Returns observed drift only.',
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  inputSchema:{type:'object',additionalProperties:false,required:['targets','holdings','source','observedAt','thresholdBps'],properties:{
    targets:rowsSchema('targetBps',basisPoints),holdings:rowsSchema('valueUsd',{type:'string',pattern:usdPattern}),
    source:{type:'string',enum:['manual','wallet-snapshot']},observedAt:{type:'string',format:'date-time'},
    thresholdBps:{...basisPoints,minimum:1},
  }},
}

function requireKeys(input, keys) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== keys.length || keys.some(k => !Object.hasOwn(input,k))) throw Error('Invalid fields')
}

function assetMap(rows, field, parse) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ASSETS) throw Error('Invalid holdings or targets size')
  const map = new Map()
  for (const row of rows) {
    requireKeys(row,['chain','address',field])
    if (!chains.includes(row.chain)) throw Error('Unsupported chain')
    const address = tokenIdentity(row.chain,row.address)
    const id = row.chain + ':' + address
    if (map.has(id)) throw Error('Duplicate asset identity')
    map.set(id,parse(row[field]))
  }
  return map
}

function weight(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 10000) throw Error('Invalid basis points')
  return value
}

const USD_PATTERN = new RegExp(usdPattern)
function valueUsd18(value) {
  if (typeof value !== 'string' || !USD_PATTERN.test(value)) throw Error('Invalid USD valuation')
  const [whole, fraction=''] = value.split('.')
  return BigInt(whole + fraction.padEnd(18,'0'))
}

export function analyzeAllocationDrift(input, now = Date.now()) {
  requireKeys(input,allocationTool.inputSchema.required)
  const {source,observedAt,thresholdBps} = input
  if (!['manual','wallet-snapshot'].includes(source) || weight(thresholdBps) === 0) throw Error('Invalid source or threshold')
  if (typeof observedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(observedAt)) throw Error('Expected UTC timestamp')
  const time = Date.parse(observedAt)
  const iso = observedAt.includes('.') ? observedAt : observedAt.replace('Z','.000Z')
  if (!Number.isSafeInteger(time) || new Date(time).toISOString() !== iso || time > now) throw Error('Invalid observation time')
  const targets = assetMap(input.targets,'targetBps',weight)
  if ([...targets.values()].reduce((a,b) => a+b,0) !== 10000) throw Error('Targets must total 10000 basis points')
  const holdings = assetMap(input.holdings,'valueUsd',valueUsd18)
  const base = {schema:'peridot.allocation-observation/v1',source:'caller-supplied',sourceType:source,observedAt:iso,
    evaluatedAt:new Date(now).toISOString(),maxAgeMs:MAX_AGE_MS,thresholdBps,items:[]}
  if (now-time > MAX_AGE_MS) return {...base,status:'stale',reason:'holdings-observation-expired'}
  if ([...targets.keys()].some(id => !holdings.has(id))) return {...base,status:'unavailable',reason:'target-holding-missing'}
  const total = [...holdings.values()].reduce((a,b) => a+b,0n)
  if (total === 0n) return {...base,status:'unavailable',reason:'zero-total-value'}
  const rows = [...holdings].map(([id,value]) => {
    const targetBps = targets.get(id) ?? 0
    const scaled = value * 10000n
    const delta = scaled - BigInt(targetBps) * total
    return {id,targetBps,actualBps:Number(scaled/total),remainder:scaled%total,
      outsideThreshold:(delta<0n ? -delta : delta) >= BigInt(thresholdBps)*total}
  })
  // Largest remainders preserve the displayed total. IDs resolve ties independently of input order.
  const remaining = 10000-rows.reduce((sum,row) => sum+row.actualBps,0)
  rows.sort((a,b) => a.remainder === b.remainder ? (a.id < b.id ? -1 : 1) : a.remainder>b.remainder ? -1 : 1)
  for (let i=0;i<remaining;i++) rows[i].actualBps++
  const items = rows.sort((a,b) => a.id<b.id ? -1 : 1).map(({id,targetBps,actualBps,outsideThreshold}) =>
    ({id,targetBps,actualBps,driftBps:actualBps-targetBps,outsideThreshold}))
  return {...base,status:'ok',reason:null,items}
}
