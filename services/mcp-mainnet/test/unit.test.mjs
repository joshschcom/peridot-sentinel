import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { privateKeyToAccount } from 'viem/accounts'
import {
  assertLoopbackForkRpc,
  computeSlippageBps,
  loadProfile,
  MainnetProposalStore,
} from '../policy.mjs'
import { loadOperatorSigner, resolveOperatorAddress } from '../client.mjs'
import { fetchOkxQuote } from '../okx-quote.mjs'
import { catalog, createHandler, validate } from '../server.mjs'
import { buildIsolatedEnvironments } from '../host.mjs'

const EXPANSION = new URL('../../../packages/chain-config/expansion/', import.meta.url)
const basePilot = JSON.parse(readFileSync(new URL('deployments/mainnet-pilot-196.json', EXPANSION), 'utf8'))
const baseTapeout = JSON.parse(readFileSync(new URL('tapeout-196.json', EXPANSION), 'utf8'))

const SYNTHETIC_DEPLOYED = {
  ...structuredClone(basePilot),
  status: 'deployed',
  pinnedDependencies: {
    ...structuredClone(basePilot.pinnedDependencies),
    tapeout: {
      ...structuredClone(basePilot.pinnedDependencies.tapeout),
      executionCircuitId: '2',
    },
  },
  contracts: {
    ChainlinkSwapQuoteSource: '0x8438Ad1C834623CfF278AB6829a248E37C2D7E3f',
    SinglePoolSwapAdapter: '0xBC9129Dc0487fc2E169941C75aABC539f208fb01',
    NativeExecutionPolicy: '0x6e989C01a3e3A94C973A62280a72EC335598490e',
    MainnetSentinelAccount: '0xF6168876932289D073567f347121A267095f3DD6',
  },
}

const SYNTHETIC_TAPEOUT = {
  ...structuredClone(baseTapeout),
  status: 'published',
  circuits: baseTapeout.circuits.map((c) => (c.kind === 'EXECUTION' ? { ...c, publishedId: '2' } : { ...c })),
}

const OWNER_KEY = '0x' + '11'.repeat(32)
const OPERATOR_KEY = '0x' + '22'.repeat(32)
const OWNER_ADDR = privateKeyToAccount(OWNER_KEY).address
const OPERATOR_ADDR = privateKeyToAccount(OPERATOR_KEY).address

test('loads checked-in deployed mainnet-pilot-196.json and fails closed on awaiting-founder-deployment', () => {
  const deployed = loadProfile({ env: {} })
  assert.equal(deployed.mode, 'mainnet-196')
  assert.equal(deployed.chainId, 196)
  assert.equal(deployed.tapeout.executionCircuitId, 4n)

  const awaiting = structuredClone(SYNTHETIC_DEPLOYED)
  awaiting.status = 'awaiting-founder-deployment'
  assert.throws(() => loadProfile({ manifestOverride: awaiting, env: {} }), (err) => err.code === 'NOT_DEPLOYED')
})

test('fails closed when EXECUTION circuit ID is null or disagrees between manifests', () => {
  const noCircuit = structuredClone(SYNTHETIC_DEPLOYED)
  noCircuit.pinnedDependencies.tapeout.executionCircuitId = null
  assert.throws(
    () => loadProfile({ manifestOverride: noCircuit, tapeoutOverride: SYNTHETIC_TAPEOUT, env: {} }),
    (err) => err.code === 'CIRCUIT_NOT_PUBLISHED',
  )

  // Pilot has circuitId=2, unpublished tapeout has publishedId=null -> fail closed in live mode
  const unpublishedTapeout = structuredClone(baseTapeout)
  unpublishedTapeout.circuits = unpublishedTapeout.circuits.map((c) =>
    c.kind === 'EXECUTION' ? { ...c, publishedId: null } : c,
  )
  assert.throws(
    () => loadProfile({ manifestOverride: SYNTHETIC_DEPLOYED, tapeoutOverride: unpublishedTapeout, env: {} }),
    (err) => err.code === 'CIRCUIT_NOT_PUBLISHED',
  )

  // Mismatched IDs between manifests -> fail closed
  const mismatchTapeout = structuredClone(SYNTHETIC_TAPEOUT)
  mismatchTapeout.circuits = mismatchTapeout.circuits.map((c) =>
    c.kind === 'EXECUTION' ? { ...c, publishedId: '99' } : c,
  )
  assert.throws(
    () => loadProfile({ manifestOverride: SYNTHETIC_DEPLOYED, tapeoutOverride: mismatchTapeout, env: {} }),
    (err) => err.code === 'MANIFEST_MISMATCH',
  )

  // Both populated and matching -> succeeds
  const live = loadProfile({ manifestOverride: SYNTHETIC_DEPLOYED, tapeoutOverride: SYNTHETIC_TAPEOUT, env: {} })
  assert.equal(live.mode, 'mainnet-196')
  assert.equal(live.chainId, 196)
  assert.equal(live.tapeout.executionCircuitId, 2n)
})

test('fork-rpc mode strictly requires loopback http URL and accepts fork-fabricated circuit ID', () => {
  for (const bad of ['https://rpc.xlayer.tech', 'http://10.0.0.1:8545', 'https://127.0.0.1:8545', 'http://user:pass@127.0.0.1:8545']) {
    assert.throws(() => assertLoopbackForkRpc(bad), (err) => err.code === 'INVALID_FORK_RPC')
  }
  const fork = loadProfile({
    forkRpc: 'http://127.0.0.1:19718',
    manifestOverride: SYNTHETIC_DEPLOYED,
    tapeoutOverride: baseTapeout, // allowed in explicit fork mode even before public publication
    env: {},
  })
  assert.equal(fork.mode, 'fork-rehearsal')
  assert.equal(fork.isFork, true)
  assert.equal(fork.rpcUrl, 'http://127.0.0.1:19718/')
})

test('catalog exposes exactly the 7 bounded typed tools and validator rejects malformed inputs', () => {
  assert.deepEqual(
    catalog.map((t) => t.name),
    [
      'mainnet_read_account',
      'mainnet_read_grant',
      'mainnet_okx_quote',
      'mainnet_simulate_swap',
      'mainnet_execute_swap',
      'mainnet_receipt',
      'mainnet_test_unauthorized',
    ],
  )
  validate('mainnet_read_account', {})
  validate('mainnet_read_grant', { tokenIn: 'WOKB' })
  validate('mainnet_okx_quote', { from: 'WOKB', amountInRaw: '1000000000000000000' })
  validate('mainnet_simulate_swap', { tokenIn: 'WOKB', amountInRaw: '50000000000000000', minOutRaw: '4000000', deadlineSeconds: 300 })
  validate('mainnet_execute_swap', { proposalId: '0x' + 'ab'.repeat(32) })
  validate('mainnet_receipt', { txHash: '0x' + 'cd'.repeat(32) })
  validate('mainnet_test_unauthorized', { scenario: 'policy-slippage', execute: false })

  assert.throws(() => validate('arbitrary_send', {}), (e) => e.code === 'UNKNOWN_TOOL')
  assert.throws(() => validate('mainnet_read_account', { extra: 1 }), (e) => e.code === 'INVALID_ARGUMENT')
  assert.throws(() => validate('mainnet_okx_quote', { from: 'ETH', amountInRaw: '1' }), (e) => e.code === 'INVALID_ARGUMENT')
  assert.throws(() => validate('mainnet_okx_quote', { from: 'WOKB', amountInRaw: '0' }), (e) => e.code === 'INVALID_AMOUNT')
  assert.throws(() => validate('mainnet_simulate_swap', { tokenIn: 'WOKB', amountInRaw: '1', minOutRaw: '1', deadlineSeconds: 10 }), (e) => e.code === 'INVALID_ARGUMENT')
  assert.throws(() => validate('mainnet_receipt', {}), (e) => e.code === 'INVALID_ARGUMENT')
  assert.throws(() => validate('mainnet_test_unauthorized', { scenario: 'withdraw-all' }), (e) => e.code === 'INVALID_ARGUMENT')
})

test('operator signer rejects owner key and mainnet_execute_swap fails closed without MAINNET_MCP_EXECUTE=1', async () => {
  assert.throws(
    () => loadOperatorSigner({ expectedOperator: OWNER_ADDR, ownerAddress: OWNER_ADDR, env: { MAINNET_OPERATOR_KEY: OWNER_KEY } }),
    (e) => e.code === 'OWNER_KEY_FORBIDDEN',
  )
  assert.throws(
    () => loadOperatorSigner({ expectedOperator: OPERATOR_ADDR, ownerAddress: OWNER_ADDR, env: {} }),
    (e) => e.code === 'SIGNER_UNAVAILABLE',
  )
  const resolved = resolveOperatorAddress({ env: { MAINNET_OPERATOR_KEY: OPERATOR_KEY } })
  assert.equal(resolved, OPERATOR_ADDR)

  const dir = mkdtempSync(join(tmpdir(), 'mcp-mainnet-unit-'))
  try {
    const { handle, close } = createHandler({
      forkRpc: 'http://127.0.0.1:19799',
      manifestOverride: SYNTHETIC_DEPLOYED,
      tapeoutOverride: baseTapeout,
      operatorAddress: OPERATOR_ADDR,
      storePath: join(dir, 'p.sqlite'),
      env: { MAINNET_OPERATOR_KEY: OPERATOR_KEY }, // MAINNET_MCP_EXECUTE intentionally absent
    })
    try {
      const res = await handle('mainnet_execute_swap', { proposalId: '0x' + '12'.repeat(32) })
      assert.equal(res.isError, true)
      assert.equal(res.structuredContent.error.code, 'EXECUTION_DISABLED')
    } finally {
      close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('mainnet_okx_quote supports local OKX and Vercel read-only fallback with strict sanitization', async () => {
  // 1. Authenticated local path (never exposes credentials)
  const localRes = await fetchOkxQuote({
    from: 'WOKB',
    amountInRaw: '50000000000000000',
    env: { OKX_API_KEY: 'k', OKX_API_SECRET: 's', OKX_API_PASSPHRASE: 'p' },
    localQuoteFn: async () => ({ amountOut: '4225000', observedAt: '2026-11-30T12:00:00.000Z' }),
  })
  assert.equal(localRes.status, 'ok')
  assert.equal(localRes.via, 'okx-authenticated-local')
  assert.equal(localRes.amountOutRaw, '4225000')
  assert(!JSON.stringify(localRes).includes('OKX_API'))

  // 2. Read-only Vercel fallback path
  const vercelRes = await fetchOkxQuote({
    from: 'WOKB',
    amountInRaw: '50000000000000000',
    env: {},
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          schema: 'peridot.okx-quote/v1',
          status: 'ok',
          reason: null,
          chainId: 196,
          tokenIn: '0xe538905cf8410324e03a5a23c1c177a474d59b2b',
          amountIn: '50000000000000000',
          tokenOut: '0xb6ceceab302e2e4948951ee7843fc24e92933061',
          amountOut: '4226100',
          observedAt: '2026-11-30T12:01:00.000Z',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
  })
  assert.equal(vercelRes.status, 'ok')
  assert.equal(vercelRes.via, 'vercel-readonly-route')
  assert.equal(vercelRes.amountOutRaw, '4226100')

  // 3. Sanitizes any response accidentally containing credential markers
  const leaky = await fetchOkxQuote({
    from: 'WOKB',
    amountInRaw: '50000000000000000',
    env: {},
    fetchImpl: async () => new Response('{"debug":"OK-ACCESS-PASSPHRASE leaked"}', { status: 200 }),
  })
  assert.equal(leaky.status, 'unavailable')
  assert.equal(leaky.reason, 'sanitization-failed')
  assert.equal(leaky.amountOutRaw, null)
})

test('host environment isolation strips operator key and OKX secrets from LLM process', () => {
  const { host, mcp } = buildIsolatedEnvironments(
    {
      PATH: '/usr/bin',
      ANTHROPIC_API_KEY: 'claude-host-auth',
      MAINNET_OPERATOR_KEY: OPERATOR_KEY,
      OKX_API_KEY: 'secret-okx-key',
      OKX_API_SECRET: 'secret-okx-sec',
      OKX_API_PASSPHRASE: 'secret-okx-pass',
      MAINNET_MCP_EXECUTE: '1',
    },
    '/tmp/test.sock',
  )
  assert.equal(host.SENTINEL_MAINNET_MCP_SOCKET, '/tmp/test.sock')
  assert.equal(host.ANTHROPIC_API_KEY, 'claude-host-auth')
  for (const forbidden of ['MAINNET_OPERATOR_KEY', 'OKX_API_KEY', 'OKX_API_SECRET', 'OKX_API_PASSPHRASE', 'MAINNET_MCP_EXECUTE']) {
    assert.equal(Object.hasOwn(host, forbidden), false, `Host env must not include ${forbidden}`)
  }
  assert.equal(mcp.MAINNET_OPERATOR_KEY, OPERATOR_KEY)
  assert.equal(mcp.OKX_API_KEY, 'secret-okx-key')
  assert.equal(Object.hasOwn(mcp, 'ANTHROPIC_API_KEY'), false)
})

test('computeSlippageBps matches Solidity Ceil rounding and SQLite store enforces single reservation', () => {
  assert.equal(computeSlippageBps(10_000n, 10_000n), 0)
  assert.equal(computeSlippageBps(10_000n, 9_900n), 100)
  assert.equal(computeSlippageBps(10_000n, 9_899n), 101)
  assert.equal(computeSlippageBps(4_228_651n, 4_188_479n), 95)

  const dir = mkdtempSync(join(tmpdir(), 'mcp-mainnet-db-'))
  try {
    const store = new MainnetProposalStore(join(dir, 'proposals.sqlite'))
    try {
      const id = '0x' + 'aa'.repeat(32)
      const txHash = '0x' + 'bb'.repeat(32)
      store.propose(id, { test: true })
      assert.equal(store.reserve(id, txHash, 7, SYNTHETIC_DEPLOYED.contracts.MainnetSentinelAccount), true)
      assert.equal(store.reserve(id, '0x' + 'cc'.repeat(32), 8, SYNTHETIC_DEPLOYED.contracts.MainnetSentinelAccount), false)
      assert.equal(store.byHash(txHash).id, id)
    } finally {
      store.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
