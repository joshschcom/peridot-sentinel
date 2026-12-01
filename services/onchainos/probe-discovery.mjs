// Run only in an authorized operator process with its own injected read credentials.
import {canonical} from './portfolio-prep/reads.mjs'
import {createProvider,hasCredentials} from './provider.mjs'
import {handleDiscovery} from './discovery.mjs'

const env = {OKX_API_KEY:process.env.OKX_API_KEY,OKX_API_SECRET:process.env.OKX_API_SECRET ?? process.env.OKX_SECRET_KEY,
  OKX_API_PASSPHRASE:process.env.OKX_API_PASSPHRASE ?? process.env.OKX_PASSPHRASE,
  SENTINEL_ALPHA_OKX_DISCOVERY:process.env.SENTINEL_ALPHA_OKX_DISCOVERY}
const chain = process.argv[2] ?? '196'
if (!['196','1','501','8453'].includes(chain) || process.argv.length > 3) throw Error('Expected one supported chain index')
const report = {observedAt:new Date().toISOString(),chain,credentials:hasCredentials(env) ? 'present' : 'missing',
  marketChains:'unverified',discovery:'unverified',reason:null,items:null,quotaRemaining:null,paymentAttempted:false}
if (hasCredentials(env)) {
  const provider = createProvider({env,fetch,now:Date.now})
  const result = await provider.read(canonical({kind:'marketChains'}),{remaining:1})
  report.marketChains = result.status === 'ok'
    ? (result.body.data.some(row => row?.chainIndex === chain) ? 'listed' : 'not-listed') : result.status
  if (report.marketChains === 'listed') {
    const {body} = await handleDiscovery(new URLSearchParams({chain,category:'trending'}),{env})
    report.discovery = body.status
    report.reason = body.reason
    report.items = ['ok','empty'].includes(body.status) ? body.items.length : null
  } else report.reason = result.reason ?? 'chain-not-listed'
} else report.reason = 'credentials-missing'
console.log(JSON.stringify(report,null,2))
