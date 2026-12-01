// Strictly READ-ONLY Alpha Hunting MCP Server for Peridot Sentinel (X Layer 196).
// ZERO signing keys, ZERO transaction tools, untrusted-data sanitization + fail-closed market gating.
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { Server, StdioServerTransport, CallToolRequestSchema, ListToolsRequestSchema } from '../mcp/runtime/protocol.mjs'
import { ConnectError, jsonSafe } from '../../packages/sentinel-sdk/index.mjs'
import { createAlphaMcpContext } from './tools.mjs'
import { normalizeChainId, normalizeTokenIdentity, reject } from './sanitize.mjs'

const chainIdSchema = { type: 'integer', enum: [196, 1, 8453, 42161, 10, 56, 137] }
const addressSchema = { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' }
const limitSchema = { type: 'integer', minimum: 1, maximum: 25 }

export const catalog = [
  {
    name: 'compare_lending_opportunities',
    description:
      'Read-only live X Layer 196 Aave V3 USDC reserve comparison (supply/borrow APY, available liquidity, utilization, caps, and pinned runtime codehash verification).',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  {
    name: 'compare_vault_opportunities',
    description:
      'Read-only live X Layer 196 Spark spUSDC ERC-4626 vault comparison (exchange rate, TVL, immediate cash, maxDeposit, and pinned UUPS implementation codehash verification).',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  {
    name: 'analyze_portfolio_opportunities',
    description:
      'Read-only comparison of live Spark spUSDC vs Aave V3 USDC yield, liquidity, and gas hurdles, noting strictly independent Sentinel accounts (MainnetVaultAccount vs MainnetAaveAccount) with zero silent inter-account transfers.',
    inputSchema: {
      type: 'object',
      properties: {
        capitalUsdc: { type: 'number', minimum: 1, maximum: 10000000 },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'discover_trending_tokens',
    description:
      'Read-only trending token discovery via authenticated OKX Onchain OS. Normalizes tokens by (chainId, checksum address), sanitizes untrusted metadata, and fails closed when credentials or security fields are unavailable.',
    inputSchema: {
      type: 'object',
      properties: { chainId: chainIdSchema, limit: limitSchema },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'discover_new_tokens',
    description:
      'Read-only new token discovery via authenticated OKX Onchain OS. Fails closed when credentials, endpoint tier, or security fields are missing/stale/contradictory.',
    inputSchema: {
      type: 'object',
      properties: { chainId: chainIdSchema, limit: limitSchema },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'analyze_token',
    description:
      'Read-only security and market analysis for a canonical (chainId, EVM contract address) via authenticated OKX Onchain OS. Fails closed on missing/stale/contradictory security fields.',
    inputSchema: {
      type: 'object',
      properties: { chainId: chainIdSchema, tokenAddress: addressSchema },
      required: ['tokenAddress'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_token_liquidity',
    description:
      'Read-only DEX liquidity depth lookup for a canonical (chainId, EVM contract address) via authenticated OKX Onchain OS. Fails closed when unavailable.',
    inputSchema: {
      type: 'object',
      properties: { chainId: chainIdSchema, tokenAddress: addressSchema },
      required: ['tokenAddress'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_holder_concentration',
    description:
      'Read-only holder concentration lookup for a canonical (chainId, EVM contract address) via authenticated OKX Onchain OS. Fails closed when unavailable.',
    inputSchema: {
      type: 'object',
      properties: { chainId: chainIdSchema, tokenAddress: addressSchema },
      required: ['tokenAddress'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_market_signals',
    description:
      'Read-only market signal feed for a canonical (chainId, EVM contract address) via authenticated OKX Onchain OS. Sanitizes untrusted text and fails closed when unavailable.',
    inputSchema: {
      type: 'object',
      properties: { chainId: chainIdSchema, tokenAddress: addressSchema },
      required: ['tokenAddress'],
      additionalProperties: false,
    },
  },
]

export function validate(name, args) {
  const tool = catalog.find((t) => t.name === name)
  if (!tool) reject('UNKNOWN_TOOL', `Unknown read-only alpha tool "${name}"`)
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    reject('INVALID_ARGUMENT', 'Tool arguments must be a JSON object')
  }
  const allowedKeys = new Set(Object.keys(tool.inputSchema.properties))
  for (const key of Object.keys(args)) {
    if (!allowedKeys.has(key)) reject('INVALID_ARGUMENT', `Unexpected argument "${key}" for ${name}`)
  }
  for (const req of tool.inputSchema.required) {
    if (!Object.hasOwn(args, req)) reject('INVALID_ARGUMENT', `Missing required argument "${req}" for ${name}`)
  }

  switch (name) {
    case 'compare_lending_opportunities':
    case 'compare_vault_opportunities':
      return
    case 'analyze_portfolio_opportunities':
      if (args.capitalUsdc !== undefined) {
        if (typeof args.capitalUsdc !== 'number' || !Number.isFinite(args.capitalUsdc) || args.capitalUsdc < 1 || args.capitalUsdc > 10_000_000) {
          reject('INVALID_ARGUMENT', 'capitalUsdc must be a finite number between 1 and 10000000')
        }
      }
      return
    case 'discover_trending_tokens':
    case 'discover_new_tokens':
      if (args.chainId !== undefined) normalizeChainId(args.chainId)
      if (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 25)) {
        reject('INVALID_ARGUMENT', 'limit must be an integer between 1 and 25')
      }
      return
    case 'analyze_token':
    case 'read_token_liquidity':
    case 'read_holder_concentration':
    case 'read_market_signals':
      normalizeTokenIdentity(args.chainId ?? 196, args.tokenAddress)
      return
  }
}

export function createHandler(options = {}) {
  const ctx = createAlphaMcpContext(options)
  async function handle(name, args = {}) {
    try {
      validate(name, args)
      const value = await ctx[name](args)
      const result = jsonSafe(value)
      return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: { result } }
    } catch (e) {
      const error =
        e instanceof ConnectError
          ? { code: e.code, message: e.message }
          : { code: 'REQUEST_FAILED', message: 'Read-only Alpha MCP tool failed closed.' }
      return { isError: true, content: [{ type: 'text', text: JSON.stringify(error) }], structuredContent: { error } }
    }
  }
  return { handle }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: {
      rpc: { type: 'string' },
    },
    strict: true,
  })
  const { handle } = createHandler({ rpcUrl: values.rpc })
  const server = new Server({ name: 'sentinel-connect-alpha-readonly', version: '1.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: catalog }))
  server.setRequestHandler(CallToolRequestSchema, (req) => handle(req.params.name, req.params.arguments ?? {}))
  await server.connect(new StdioServerTransport())
}
