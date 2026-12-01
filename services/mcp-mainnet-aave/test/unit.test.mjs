import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  AaveProposalStore,
  assertLoopbackForkRpc,
  computeLossBps,
  loadAaveProfile,
  rayToPctString,
} from '../policy.mjs'
import { loadOperatorSigner } from '../client.mjs'
import { buildIsolatedAaveEnvironments } from '../host.mjs'
import { catalog, validate } from '../server.mjs'

const TEST_OP_KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d'
const TEST_OP_ADDR = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'

test('loadAaveProfile loads live deployed mainnet-aave-196.json and fails closed on unpublished fixtures', () => {
  const live = loadAaveProfile({ env: {} })
  assert.equal(live.chainId, 196)
  assert.equal(live.tapeout.aaveCircuitId, 6n)
  assert.equal(live.contracts.MainnetAaveAccount, '0x4Cad2d82A85e3043B4f24c58D329C50D8f5E90d6')

  const dir = mkdtempSync(join(tmpdir(), 'aave-unpub-'))
  try {
    const manifestPath = join(dir, 'unpub.json')
    const raw = JSON.parse(readFileSync(new URL('../../../packages/chain-config/expansion/deployments/mainnet-aave-196.json', import.meta.url), 'utf8'))
    raw.status = 'awaiting-founder-approval'
    raw.contracts = null
    writeFileSync(manifestPath, JSON.stringify(raw, null, 2))
    assert.throws(
      () => loadAaveProfile({ manifestPath, env: {} }),
      (err) => err.code === 'NOT_DEPLOYED',
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('assertLoopbackForkRpc rejects non-loopback or authenticated URLs', () => {
  assert.equal(assertLoopbackForkRpc('http://127.0.0.1:19743'), 'http://127.0.0.1:19743/')
  assert.throws(() => assertLoopbackForkRpc('https://rpc.xlayer.tech'), (e) => e.code === 'INVALID_FORK_RPC')
  assert.throws(() => assertLoopbackForkRpc('http://user:pass@127.0.0.1:8545'), (e) => e.code === 'INVALID_FORK_RPC')
})

test('catalog exposes exactly 7 bounded tools and validate rejects malformed inputs', () => {
  assert.equal(catalog.length, 7)
  validate('aave_read_portfolio', {})
  validate('aave_read_reserve', {})
  validate('aave_read_grants', {})
  validate('aave_simulate', { action: 'supply', amountRaw: '1000000', minOutRaw: '995000', deadlineSeconds: 300 })
  validate('aave_test_unauthorized', { scenario: 'policy-loss-supply', execute: true })

  assert.throws(() => validate('unknown_tool', {}), (e) => e.code === 'UNKNOWN_TOOL')
  assert.throws(() => validate('aave_read_portfolio', { extra: 1 }), (e) => e.code === 'INVALID_ARGUMENT')
  assert.throws(() => validate('aave_simulate', { action: 'borrow', amountRaw: '1000', minOutRaw: '1000' }), (e) => e.code === 'INVALID_ARGUMENT')
  assert.throws(() => validate('aave_simulate', { action: 'supply', amountRaw: '0', minOutRaw: '1' }), (e) => e.code === 'INVALID_AMOUNT')
  assert.throws(() => validate('aave_receipt', {}), (e) => e.code === 'INVALID_ARGUMENT')
  assert.throws(() => validate('aave_test_unauthorized', { scenario: 'bogus' }), (e) => e.code === 'INVALID_ARGUMENT')
})

test('loadOperatorSigner forbids using owner key as MCP operator signer', () => {
  assert.throws(
    () => loadOperatorSigner({ expectedOperator: TEST_OP_ADDR, ownerAddress: TEST_OP_ADDR, env: { MAINNET_OPERATOR_KEY: TEST_OP_KEY } }),
    (e) => e.code === 'OWNER_KEY_FORBIDDEN',
  )
})

test('buildIsolatedAaveEnvironments strips all secret key env vars from LLM host environment', () => {
  const { host, mcp } = buildIsolatedAaveEnvironments(
    {
      PATH: '/usr/bin',
      MAINNET_OPERATOR_KEY: TEST_OP_KEY,
      MAINNET_OPERATOR_KEY_FILE: '/tmp/secret.key',
      MAINNET_MCP_EXECUTE: '1',
      ANTHROPIC_API_KEY: 'sk-test',
    },
    '/tmp/host-abc/m.sock',
  )
  assert.equal(host.MAINNET_OPERATOR_KEY, undefined)
  assert.equal(host.MAINNET_OPERATOR_KEY_FILE, undefined)
  assert.equal(host.MAINNET_MCP_EXECUTE, undefined)
  assert.equal(host.SENTINEL_AAVE_MCP_SOCKET, '/tmp/host-abc/m.sock')
  assert.equal(mcp.MAINNET_OPERATOR_KEY, TEST_OP_KEY)
  assert.equal(mcp.ANTHROPIC_API_KEY, undefined)
})

test('computeLossBps uses ceiling rounding matching Solidity Math.mulDiv Ceil and rayToPctString formats APY', () => {
  assert.equal(computeLossBps(1_000_000n, 1_000_000n), 0)
  assert.equal(computeLossBps(1_000_000n, 990_000n), 100)
  assert.equal(computeLossBps(1_000_000n, 989_999n), 101)
  assert.throws(() => computeLossBps(1_000_000n, 1_000_001n), (e) => e.code === 'INVALID_BOUNDS')
  assert.equal(rayToPctString(27419258808011643698284499n), '2.7419%')
})

test('AaveProposalStore enforces single-use atomic reservation', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aave-store-'))
  try {
    const store = new AaveProposalStore(join(dir, 'p.sqlite'))
    const id = '0x' + '11'.repeat(32)
    store.propose(id, { action: 'supply' })
    assert.equal(store.reserve(id, '0x' + 'aa'.repeat(32), 1, '0x' + '22'.repeat(20)), true)
    assert.equal(store.reserve(id, '0x' + 'bb'.repeat(32), 2, '0x' + '22'.repeat(20)), false)
    store.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
