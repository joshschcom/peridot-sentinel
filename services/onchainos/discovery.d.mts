export type DiscoveryChain = '196' | '1' | '501' | '8453'
export type DiscoveryCategory = 'trending' | 'launches' | 'liquidity' | 'risk' | 'smart-money' | 'lending' | 'vaults' | 'allocation'
export interface DiscoveryItem {
  id: string
  chain: DiscoveryChain
  address: string
  symbol: string
  priceUsd: string | null
  liquidityUsd: string | null
  volumeUsd: string | null
  changePct: string | null
  holders: string | null
  top10HoldPct: string | null
  priorVolumeUsd: string | null
  priorLiquidityUsd: string | null
  priorReceivedAt: string | null
  firstTradeAt: string | null
  providerAt: null
  risk: 'unknown' | 'flagged'
  riskFlags: string[]
}
export interface DiscoveryResponse {
  schema: 'peridot.discovery/v1'
  source: 'OKX Onchain OS'
  chain: DiscoveryChain
  category: DiscoveryCategory
  receivedAt: string
  status: 'ok' | 'empty' | 'stale' | 'unavailable' | 'paid' | 'unsupported' | 'rate-limited'
  reason: string | null
  items: DiscoveryItem[]
}
export function handleDiscovery(params: URLSearchParams, opts?: {
  env?: Record<string, string | undefined>
  fetch?: typeof fetch
  now?: () => number
}): Promise<{status: 200; body: DiscoveryResponse} | {status: 400; body: {error: string}}>
