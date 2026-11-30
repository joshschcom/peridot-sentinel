// Narrowly scoped Sentinel Connect MCP server for X Layer 196 Mainnet Pilot.
// Fails closed when mainnet-pilot-196.json or tapeout-196.json are unpublished,
// unless invoked with an explicit loopback --fork-rpc rehearsal flag.
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { Server, StdioServerTransport, CallToolRequestSchema, ListToolsRequestSchema } from '../mcp/runtime/protocol.mjs'
import { ConnectError, jsonSafe } from '../../packages/sentinel-sdk/index.mjs'
import { createMainnetContext } from './tools.mjs'
import { parseAddress, parseBytes32, parseDeadlineSeconds, parseRawAmount, parseTokenSymbol, reject } from './policy.mjs'

const amountSchema = { type: 'string', pattern: '^[1-9][0-9]{0,77}$' }
const bytes32Schema = { type: 'string', pattern: '^0x[0-9a-fA-F]{64}$' }
const addressSchema = { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' }
const tokenEnumSchema = { type: 'string', enum: ['WOKB', 'USDC'] }

export const catalog = [
  {
    name: 'mainnet_read_account',
    description:
      'Read MainnetSentinelAccount WOKB/USDC balances, owner, pinned SinglePoolSwapAdapter, NativeExecutionPolicy, TapeOut CPU #410 circuit ID & runtime verification, allowances, and operator epoch.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  {
    name: 'mainnet_read_grant',
    description:
      'Read the active operator swap grant (maxPerCall, remaining, expiry, epoch) on MainnetSentinelAccount.',
    inputSchema: {
      type: 'object',
      properties: {
        operator: addressSchema,
        tokenIn: tokenEnumSchema,
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'mainnet_okx_quote',
    description:
      'Fetch an informational WOKB/USDC quote on X Layer 196 via server-side OKX Onchain OS credentials or the read-only hosted Vercel quote route. Never exposes credentials.',
    inputSchema: {
      type: 'object',
      properties: {
        from: tokenEnumSchema,
        amountInRaw: amountSchema,
      },
      required: ['from', 'amountInRaw'],
      additionalProperties: false,
    },
  },
  {
    name: 'mainnet_simulate_swap',
    description:
      'Simulate a bounded WOKB/USDC swap via eth_call against MainnetSentinelAccount, check Chainlink executionQuote and TapeOut CPU #410 100 bps slippage limit, and save a local proposalId.',
    inputSchema: {
      type: 'object',
      properties: {
        tokenIn: tokenEnumSchema,
        amountInRaw: amountSchema,
        minOutRaw: amountSchema,
        deadlineSeconds: { type: 'integer', minimum: 60, maximum: 1800 },
      },
      required: ['tokenIn', 'amountInRaw', 'minOutRaw'],
      additionalProperties: false,
    },
  },
  {
    name: 'mainnet_execute_swap',
    description:
      'Execute a previously simulated swap proposalId using ONLY the restricted operator key (never owner key). Requires explicit MAINNET_MCP_EXECUTE=1 opt-in and re-verifies all bounds before signing.',
    inputSchema: {
      type: 'object',
      properties: {
        proposalId: bytes32Schema,
      },
      required: ['proposalId'],
      additionalProperties: false,
    },
  },
  {
    name: 'mainnet_receipt',
    description:
      'Read canonical transaction receipt, SwapSettled event (or decoded revert), updated WOKB/USDC balances, remaining grant, and zero leftover allowances.',
    inputSchema: {
      type: 'object',
      properties: {
        proposalId: bytes32Schema,
        txHash: bytes32Schema,
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'mainnet_test_unauthorized',
    description:
      'Simulate (or with explicit opt-in, execute) a narrowly scoped unauthorized action (excess-budget, policy-slippage on TapeOut CPU #410, or owner-withdraw) to prove on-chain rejection and unchanged state.',
    inputSchema: {
      type: 'object',
      properties: {
        scenario: { type: 'string', enum: ['excess-budget', 'policy-slippage', 'owner-withdraw'] },
        execute: { type: 'boolean' },
      },
      required: ['scenario'],
      additionalProperties: false,
    },
  },
]

export function validate(name, args) {
  const tool = catalog.find((t) => t.name === name)
  if (!tool) reject('UNKNOWN_TOOL', `Unknown tool "${name}"`)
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
    case 'mainnet_read_account':
      return
    case 'mainnet_read_grant':
      if (args.operator !== undefined) parseAddress(args.operator, 'operator')
      if (args.tokenIn !== undefined) parseTokenSymbol(args.tokenIn)
      return
    case 'mainnet_okx_quote':
      parseTokenSymbol(args.from)
      parseRawAmount(args.amountInRaw)
      return
    case 'mainnet_simulate_swap':
      parseTokenSymbol(args.tokenIn)
      parseRawAmount(args.amountInRaw)
      parseRawAmount(args.minOutRaw)
      parseDeadlineSeconds(args.deadlineSeconds)
      return
    case 'mainnet_execute_swap':
      parseBytes32(args.proposalId, 'proposalId')
      return
    case 'mainnet_receipt':
      if (!args.proposalId && !args.txHash) {
        reject('INVALID_ARGUMENT', 'mainnet_receipt requires proposalId or txHash')
      }
      if (args.proposalId !== undefined) parseBytes32(args.proposalId, 'proposalId')
      if (args.txHash !== undefined) parseBytes32(args.txHash, 'txHash')
      return
    case 'mainnet_test_unauthorized':
      if (!['excess-budget', 'policy-slippage', 'owner-withdraw'].includes(args.scenario)) {
        reject('INVALID_ARGUMENT', 'scenario must be excess-budget, policy-slippage, or owner-withdraw')
      }
      if (args.execute !== undefined && typeof args.execute !== 'boolean') {
        reject('INVALID_ARGUMENT', 'execute must be a boolean')
      }
      return
  }
}

export function createHandler(options = {}) {
  const ctx = createMainnetContext(options)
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
          : {
              code: 'REQUEST_FAILED',
              message: 'Mainnet MCP read, simulation, or submission failed closed. Check deployment status and reconcile via mainnet_receipt.',
            }
      return { isError: true, content: [{ type: 'text', text: JSON.stringify(error) }], structuredContent: { error } }
    }
  }
  return { handle, close: ctx.close }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: {
      'fork-rpc': { type: 'string' },
      manifest: { type: 'string' },
      operator: { type: 'string' },
      'store-path': { type: 'string' },
    },
    strict: true,
  })
  const { handle, close } = createHandler({
    forkRpc: values['fork-rpc'],
    manifestPath: values.manifest,
    operatorAddress: values.operator,
    storePath: values['store-path'],
  })
  const server = new Server({ name: 'sentinel-connect-mainnet', version: '1.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: catalog }))
  server.setRequestHandler(CallToolRequestSchema, (req) => handle(req.params.name, req.params.arguments ?? {}))
  process.once('SIGINT', () => { close(); process.exit(0) })
  process.once('SIGTERM', () => { close(); process.exit(0) })
  await server.connect(new StdioServerTransport())
}
