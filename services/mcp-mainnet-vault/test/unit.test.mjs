import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  assertLoopbackForkRpc,
  computeSlippageBps,
  loadVaultProfile,
  VaultProposalStore,
} from '../policy.mjs'
import { loadOperatorSigner } from '../client.mjs'
import { buildIsolatedVaultEnvironments } from '../host.mjs'
import { catalog, validate } from '../server.mjs'

const TEST_OP_KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d'
const TEST_OP_ADDR = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'

test('loadVaultProfile loads deployed mainnet-spark-vault-196.json and fails closed on unpublished fixture', () => {
  const deployed = loadVaultProfile({ env: {} })
  assert.equal(deployed.mode, 'mainnet-196')
  assert.equal(deployed.chainId, 196)
  assert.equal(deployed.tapeout.vaultCircuitId, 5n)
  assert.throws(
    () =>
      loadVaultProfile({
        manifestOverride: { schema: 'peridot-mainnet-spark-vault-manifest-v1', chainId: 196, status: 'awaiting-founder-approval', contracts: {} },
        env: {},
      }),
    (err) => err.code === 'NOT_DEPLOYED',
  )
})

test('assertLoopbackForkRpc rejects non-loopback or authenticated URLs', () => {
  assert.equal(assertLoopbackForkRpc('http://127.0.0.1:19750'), 'http://127.0.0.1:19750/')
  assert.throws(() => assertLoopbackForkRpc('https://rpc.xlayer.tech'), (e) => e.code === 'INVALID_FORK_RPC')
  assert.throws(() => assertLoopbackForkRpc('http://user:pass@127.0.0.1:8545'), (e) => e.code === 'INVALID_FORK_RPC')
})

test('catalog exposes exactly 8 bounded tools and validate rejects malformed inputs', () => {
  assert.equal(catalog.length, 8)
  validate('vault_read_portfolio', {})
  validate('vault_preview', { action: 'deposit', amountRaw: '1000000' })
  validate('vault_simulate', { action: 'redeem', amountRaw: '500000', minOutRaw: '495000', deadlineSeconds: 300 })
  validate('vault_test_unauthorized', { scenario: 'policy-slippage-deposit', execute: true })

  assert.throws(() => validate('unknown_tool', {}), (e) => e.code === 'UNKNOWN_TOOL')
  assert.throws(() => validate('vault_read_portfolio', { extra: 1 }), (e) => e.code === 'INVALID_ARGUMENT')
  assert.throws(() => validate('vault_preview', { action: 'swap', amountRaw: '1000' }), (e) => e.code === 'INVALID_ARGUMENT')
  assert.throws(() => validate('vault_preview', { action: 'deposit', amountRaw: '0' }), (e) => e.code === 'INVALID_AMOUNT')
  assert.throws(() => validate('vault_receipt', {}), (e) => e.code === 'INVALID_ARGUMENT')
  assert.throws(() => validate('vault_test_unauthorized', { scenario: 'bogus' }), (e) => e.code === 'INVALID_ARGUMENT')
})

test('loadOperatorSigner forbids using owner key as MCP operator signer', () => {
  assert.throws(
    () => loadOperatorSigner({ expectedOperator: TEST_OP_ADDR, ownerAddress: TEST_OP_ADDR, env: { MAINNET_OPERATOR_KEY: TEST_OP_KEY } }),
    (e) => e.code === 'OWNER_KEY_FORBIDDEN',
  )
})

test('buildIsolatedVaultEnvironments strips all secret key env vars from LLM host environment', () => {
  const { host, mcp } = buildIsolatedVaultEnvironments(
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
  assert.equal(host.SENTINEL_VAULT_MCP_SOCKET, '/tmp/host-abc/m.sock')
  assert.equal(mcp.MAINNET_OPERATOR_KEY, TEST_OP_KEY)
  assert.equal(mcp.ANTHROPIC_API_KEY, undefined)
})

test('computeSlippageBps uses ceiling rounding matching Solidity Math.mulDiv Ceil', () => {
  assert.equal(computeSlippageBps(1_000_000n, 1_000_000n), 0)
  assert.equal(computeSlippageBps(1_000_000n, 990_000n), 100)
  assert.equal(computeSlippageBps(1_000_000n, 989_999n), 101)
})

test('VaultProposalStore enforces single-use atomic reservation', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-store-'))
  try {
    const store = new VaultProposalStore(join(dir, 'p.sqlite'))
    const id = '0x' + '11'.repeat(32)
    store.propose(id, { action: 'deposit' })
    assert.equal(store.reserve(id, '0x' + 'aa'.repeat(32), 1, '0x' + '22'.repeat(20)), true)
    assert.equal(store.reserve(id, '0x' + 'bb'.repeat(32), 2, '0x' + '22'.repeat(20)), false)
    store.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
