// Strictly read-only Alpha Hunting tool context for services/mcp-alpha.
// Combines live X Layer 196 public RPC venue comparison (Aave V3 USDC + Spark spUSDC)
// with fail-closed OKX Onchain OS token analytics. ZERO signing keys, ZERO write tools.
import { createOkxMarketClient } from './okx-os.mjs'
import {
  buildPortfolioComparison,
  createReadOnlyClient,
  DEFAULT_MAINNET_RPC,
  loadPinnedVenues,
  readLiveAaveV3Usdc,
  readLiveSparkSpUsdc,
} from './rpc-venues.mjs'
import { unavailableResponse, wrapEnvelope } from './sanitize.mjs'

const RPC_SOURCE = 'xlayer-196-public-rpc'

export function createAlphaMcpContext(options = {}) {
  const env = options.env ?? process.env
  const rpcUrl = options.rpcUrl ?? env.ALPHA_MCP_RPC_URL ?? DEFAULT_MAINNET_RPC
  const rpcClient = options.rpcClient ?? createReadOnlyClient(rpcUrl)
  const venues = options.venues ?? loadPinnedVenues()
  const now = options.now ?? (() => Date.now())
  const okx = createOkxMarketClient({ env, replayFixture: options.replayFixture, now })

  return {
    async compare_lending_opportunities() {
      const observedAt = new Date(now()).toISOString()
      let live
      try {
        live = await readLiveAaveV3Usdc(rpcClient, venues)
      } catch (err) {
        return unavailableResponse({
          reason: `RPC_READ_FAILED: Unable to query live X Layer 196 Aave V3 USDC reserve (${err?.shortMessage ?? 'network error'}).`,
          source: RPC_SOURCE,
          chainId: 196,
          observedAt,
        })
      }
      if (!live.ok) {
        return unavailableResponse({
          reason: live.reason,
          source: RPC_SOURCE,
          chainId: 196,
          observedAt,
        })
      }
      return wrapEnvelope(
        {
          status: 'ok',
          opportunities: [live],
        },
        {
          source: RPC_SOURCE,
          chainId: 196,
          availability: 'live',
          autonomousExecutionBlocked: true,
          observedAt,
        },
      )
    },

    async compare_vault_opportunities() {
      const observedAt = new Date(now()).toISOString()
      let live
      try {
        live = await readLiveSparkSpUsdc(rpcClient, venues)
      } catch (err) {
        return unavailableResponse({
          reason: `RPC_READ_FAILED: Unable to query live X Layer 196 Spark spUSDC vault (${err?.shortMessage ?? 'network error'}).`,
          source: RPC_SOURCE,
          chainId: 196,
          observedAt,
        })
      }
      if (!live.ok) {
        return unavailableResponse({
          reason: live.reason,
          source: RPC_SOURCE,
          chainId: 196,
          observedAt,
        })
      }
      return wrapEnvelope(
        {
          status: 'ok',
          opportunities: [live],
        },
        {
          source: RPC_SOURCE,
          chainId: 196,
          availability: 'live',
          autonomousExecutionBlocked: true,
          observedAt,
        },
      )
    },

    async analyze_portfolio_opportunities({ capitalUsdc = 100 } = {}) {
      const observedAt = new Date(now()).toISOString()
      let aave
      let spark
      try {
        ;[aave, spark] = await Promise.all([
          readLiveAaveV3Usdc(rpcClient, venues),
          readLiveSparkSpUsdc(rpcClient, venues),
        ])
      } catch (err) {
        return unavailableResponse({
          reason: `RPC_READ_FAILED: Unable to query X Layer 196 live venues for portfolio analysis (${err?.shortMessage ?? 'network error'}).`,
          source: RPC_SOURCE,
          chainId: 196,
          observedAt,
        })
      }
      if (!aave.ok || !spark.ok) {
        return unavailableResponse({
          reason: !aave.ok ? aave.reason : spark.reason,
          source: RPC_SOURCE,
          chainId: 196,
          observedAt,
        })
      }
      const comparison = buildPortfolioComparison({
        aave,
        spark,
        capitalUsdc,
        okbUsdReference: venues.okbUsdReference,
      })
      return wrapEnvelope(
        {
          status: 'ok',
          blockNumbers: { aave: aave.blockNumber, spark: spark.blockNumber },
          comparison,
        },
        {
          source: RPC_SOURCE,
          chainId: 196,
          availability: 'live',
          autonomousExecutionBlocked: true,
          observedAt,
        },
      )
    },

    discover_trending_tokens: (args) => okx.discover_trending_tokens(args),
    discover_new_tokens: (args) => okx.discover_new_tokens(args),
    analyze_token: (args) => okx.analyze_token(args),
    read_token_liquidity: (args) => okx.read_token_liquidity(args),
    read_holder_concentration: (args) => okx.read_holder_concentration(args),
    read_market_signals: (args) => okx.read_market_signals(args),
  }
}
