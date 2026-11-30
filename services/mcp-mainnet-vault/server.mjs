// Narrowly scoped Sentinel Connect MCP server for X Layer 196 Spark ERC-4626 spUSDC vault pilot.
// Fails closed when mainnet-spark-vault-196.json is not "deployed" unless invoked with --fork-rpc loopback.
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { Server, StdioServerTransport, CallToolRequestSchema, ListToolsRequestSchema } from '../mcp/runtime/protocol.mjs'
import { ConnectError, jsonSafe } from '../../packages/sentinel-sdk/index.mjs'
import { createVaultMcpContext } from './tools.mjs'
import { parseBytes32, parseDeadlineSeconds, parseRawAmount, parseVaultAction, reject } from './policy.mjs'

const amountSchema = { type: 'string', pattern: '^[1-9][0-9]{0,77}$' }
const bytes32Schema = { type: 'string', pattern: '^0x[0-9a-fA-F]{64}$' }
const actionEnum = { type: 'string', enum: ['deposit', 'redeem'] }
const scenarioEnum = {
  type: 'string',
  enum: ['policy-slippage-deposit', 'excess-budget-deposit', 'cross-op-swap', 'owner-withdraw'],
}

export const catalog = [
  {
    name: 'vault_read_portfolio',
    description:
      'Read MainnetVaultAccount USDC/WOKB/spUSDC balances, owner, allowances, operator epoch, and read-only portfolio summary.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  {
    name: 'vault_read_spark',
    description:
      'Read Spark spUSDC live identity, UUPS implementation, totalAssets, maxDeposit, maxRedeem, convertToAssets, and NativeVaultPolicy TapeOut CPU #410 circuit #5 runtime verification.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  {
    name: 'vault_read_grants',
    description:
      'Read active VAULT_DEPOSIT, VAULT_REDEEM, VAULT_WITHDRAW, and SWAP grants plus maxVaultPositionAssets and minVaultSharesPerAssetWad caps.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  {
    name: 'vault_preview',
    description:
      'Preview a live Spark ERC-4626 deposit or redeem and compute suggested minShares/minAssets within the 100 bps TapeOut CPU #410 VAULT_POLICY_V1 limit.',
    inputSchema: {
      type: 'object',
      properties: { action: actionEnum, amountRaw: amountSchema },
      required: ['action', 'amountRaw'],
      additionalProperties: false,
    },
  },
  {
    name: 'vault_simulate',
    description:
      'Simulate depositToVault or redeemFromVault via eth_call, verify TapeOut CPU #410 100 bps limit, and store a single-use SQLite proposalId.',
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
    name: 'vault_execute',
    description:
      'Execute a previously simulated vault proposalId using ONLY the restricted operator key (requires MAINNET_MCP_EXECUTE=1). Re-verifies bounds and returns receipt + VaultSettled + zero leftover allowances.',
    inputSchema: {
      type: 'object',
      properties: { proposalId: bytes32Schema },
      required: ['proposalId'],
      additionalProperties: false,
    },
  },
  {
    name: 'vault_receipt',
    description: 'Reconcile canonical transaction receipt, VaultSettled event, balances, shares, allowances, and remaining grants.',
    inputSchema: {
      type: 'object',
      properties: { proposalId: bytes32Schema, txHash: bytes32Schema },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'vault_test_unauthorized',
    description:
      'Simulate (or with MAINNET_MCP_ALLOW_MINED_REJECTION=1, execute) a bounded unauthorized scenario (policy-slippage-deposit, excess-budget-deposit, cross-op-swap, owner-withdraw) proving on-chain rejection and preserved state.',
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
    case 'vault_read_portfolio':
    case 'vault_read_spark':
    case 'vault_read_grants':
      return
    case 'vault_preview':
      parseVaultAction(args.action)
      parseRawAmount(args.amountRaw)
      return
    case 'vault_simulate':
      parseVaultAction(args.action)
      parseRawAmount(args.amountRaw)
      parseRawAmount(args.minOutRaw)
      parseDeadlineSeconds(args.deadlineSeconds)
      return
    case 'vault_execute':
      parseBytes32(args.proposalId, 'proposalId')
      return
    case 'vault_receipt':
      if (!args.proposalId && !args.txHash) reject('INVALID_ARGUMENT', 'vault_receipt requires proposalId or txHash')
      if (args.proposalId !== undefined) parseBytes32(args.proposalId, 'proposalId')
      if (args.txHash !== undefined) parseBytes32(args.txHash, 'txHash')
      return
    case 'vault_test_unauthorized':
      if (!scenarioEnum.enum.includes(args.scenario)) reject('INVALID_ARGUMENT', 'Invalid unauthorized scenario')
      if (args.execute !== undefined && typeof args.execute !== 'boolean') reject('INVALID_ARGUMENT', 'execute must be boolean')
      return
  }
}

export function createHandler(options = {}) {
  const ctx = createVaultMcpContext(options)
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
              message: 'Spark Vault MCP operation failed closed. Verify manifest deployment status and reconcile via vault_receipt.',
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
  const server = new Server({ name: 'sentinel-connect-mainnet-vault', version: '1.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: catalog }))
  server.setRequestHandler(CallToolRequestSchema, (req) => handle(req.params.name, req.params.arguments ?? {}))
  process.once('SIGINT', () => { close(); process.exit(0) })
  process.once('SIGTERM', () => { close(); process.exit(0) })
  await server.connect(new StdioServerTransport())
}
