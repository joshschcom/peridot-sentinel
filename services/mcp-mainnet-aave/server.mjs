// Narrowly scoped Sentinel Connect MCP server for X Layer 196 Aave V3 USDC lending pilot.
// Fails closed when mainnet-aave-196.json is not "deployed" unless invoked with --fork-rpc loopback.
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { Server, StdioServerTransport, CallToolRequestSchema, ListToolsRequestSchema } from '../mcp/runtime/protocol.mjs'
import { ConnectError, jsonSafe } from '../../packages/sentinel-sdk/index.mjs'
import { createAaveMcpContext } from './tools.mjs'
import { parseAaveAction, parseBytes32, parseDeadlineSeconds, parseRawAmount, reject } from './policy.mjs'

const amountSchema = { type: 'string', pattern: '^[1-9][0-9]{0,77}$' }
const bytes32Schema = { type: 'string', pattern: '^0x[0-9a-fA-F]{64}$' }
const actionEnum = { type: 'string', enum: ['supply', 'withdraw'] }
const scenarioEnum = {
  type: 'string',
  enum: ['policy-loss-supply', 'excess-budget-supply', 'supply-limit-exceeded', 'owner-withdraw'],
}

export const catalog = [
  {
    name: 'aave_read_portfolio',
    description:
      'Read MainnetAaveAccount idle USDC and aXlrUSDC balances, aavePosition(), owner, allowances, operator epoch, and read-only portfolio summary.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  {
    name: 'aave_read_reserve',
    description:
      'Read live Aave V3 USDC reserveStatus (active, frozen, paused, supplyCap, supply/borrow APY, availableLiquidity), Pool + EIP-1967 impl + aXlrUSDC identity, and NativeAavePolicy TapeOut CPU #410 circuit #6 runtime verification.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  {
    name: 'aave_read_grants',
    description:
      'Read active AAVE_SUPPLY (op=9, USDC) and AAVE_WITHDRAW (op=10, aXlrUSDC) operator grants plus owner maxSupplyAssets cap.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  {
    name: 'aave_simulate',
    description:
      'Simulate supplyToAave or withdrawFromAave via eth_call, verify TapeOut CPU #410 AAVE_LENDING_POLICY_V1 100 bps limit, and store a single-use SQLite proposalId.',
    inputSchema: {
      type: 'object',
      properties: {
        action: actionEnum,
        amountRaw: amountSchema,
        minOutRaw: amountSchema,
        deadlineSeconds: { type: 'integer', minimum: 60, maximum: 1800 },
      },
      required: ['action', 'amountRaw', 'minOutRaw'],
      additionalProperties: false,
    },
  },
  {
    name: 'aave_execute',
    description:
      'Execute a previously simulated Aave proposalId using ONLY the restricted operator key (requires MAINNET_MCP_EXECUTE=1). Re-verifies bounds and returns receipt + AaveSettled + zero leftover allowances.',
    inputSchema: {
      type: 'object',
      properties: { proposalId: bytes32Schema },
      required: ['proposalId'],
      additionalProperties: false,
    },
  },
  {
    name: 'aave_receipt',
    description: 'Reconcile canonical transaction receipt, AaveSettled event, USDC/aXlrUSDC balances, position, allowances, and remaining grants.',
    inputSchema: {
      type: 'object',
      properties: { proposalId: bytes32Schema, txHash: bytes32Schema },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'aave_test_unauthorized',
    description:
      'Simulate (or with MAINNET_MCP_ALLOW_MINED_REJECTION=1, execute) a bounded unauthorized scenario (policy-loss-supply, excess-budget-supply, supply-limit-exceeded, owner-withdraw) proving on-chain rejection and preserved state.',
    inputSchema: {
      type: 'object',
      properties: { scenario: scenarioEnum, execute: { type: 'boolean' } },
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
    case 'aave_read_portfolio':
    case 'aave_read_reserve':
    case 'aave_read_grants':
      return
    case 'aave_simulate':
      parseAaveAction(args.action)
      parseRawAmount(args.amountRaw)
      parseRawAmount(args.minOutRaw)
      parseDeadlineSeconds(args.deadlineSeconds)
      return
    case 'aave_execute':
      parseBytes32(args.proposalId, 'proposalId')
      return
    case 'aave_receipt':
      if (!args.proposalId && !args.txHash) reject('INVALID_ARGUMENT', 'aave_receipt requires proposalId or txHash')
      if (args.proposalId !== undefined) parseBytes32(args.proposalId, 'proposalId')
      if (args.txHash !== undefined) parseBytes32(args.txHash, 'txHash')
      return
    case 'aave_test_unauthorized':
      if (!scenarioEnum.enum.includes(args.scenario)) reject('INVALID_ARGUMENT', 'Invalid unauthorized scenario')
      if (args.execute !== undefined && typeof args.execute !== 'boolean') reject('INVALID_ARGUMENT', 'execute must be boolean')
      return
  }
}

export function createHandler(options = {}) {
  const ctx = createAaveMcpContext(options)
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
              message: 'Aave V3 MCP operation failed closed. Verify manifest deployment status and reconcile via aave_receipt.',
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
  const server = new Server({ name: 'sentinel-connect-mainnet-aave', version: '1.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: catalog }))
  server.setRequestHandler(CallToolRequestSchema, (req) => handle(req.params.name, req.params.arguments ?? {}))
  process.once('SIGINT', () => { close(); process.exit(0) })
  process.once('SIGTERM', () => { close(); process.exit(0) })
  await server.connect(new StdioServerTransport())
}
