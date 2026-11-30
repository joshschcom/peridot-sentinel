// Fail-closed manifest loader, typed input validators, and single-use SQLite proposal journal
// for the X Layer 196 mainnet Spark ERC-4626 Sentinel Connect MCP server.
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { decodeErrorResult, encodeFunctionData, getAddress, isAddress, keccak256, parseAbi, toHex } from 'viem'
import { ConnectError } from '../../packages/sentinel-sdk/index.mjs'

export const SWAP_OP = 5
export const VAULT_DEPOSIT_OP = 6
export const VAULT_REDEEM_OP = 7
export const VAULT_WITHDRAW_OP = 8

export const DEFAULT_MAINNET_RPC = 'https://rpc.xlayer.tech'
export const DEFAULT_MAX_GAS_PRICE_WEI = 1_000_000_000n // 1 gwei ceiling
export const DEFAULT_MAX_FEE_WEI = 2_000_000_000_000_000n // 0.002 OKB per tx ceiling
export const DEFAULT_DEADLINE_SECONDS = 300
export const MIN_DEADLINE_SECONDS = 60
export const MAX_DEADLINE_SECONDS = 1800

const EXPANSION_DIR = new URL('../../packages/chain-config/expansion/', import.meta.url)
const BYTES32_RE = /^0x[0-9a-f]{64}$/i
const UINT_RE = /^(?:[1-9][0-9]{0,77})$/

export function reject(code, message) {
  throw new ConnectError(code, message)
}

const readJsonUrl = (url) => JSON.parse(readFileSync(url, 'utf8'))
const readJsonPath = (p) => JSON.parse(readFileSync(p, 'utf8'))

export const abi = Object.freeze({
  MainnetVaultAccount: readJsonUrl(new URL('abi/MainnetVaultAccount.json', EXPANSION_DIR)),
  NativeVaultPolicy: readJsonUrl(new URL('abi/NativeVaultPolicy.json', EXPANSION_DIR)),
  NativeExecutionPolicy: readJsonUrl(new URL('abi/NativeExecutionPolicy.json', EXPANSION_DIR)),
  MainnetSparkVaultAdapter: readJsonUrl(new URL('abi/MainnetSparkVaultAdapter.json', EXPANSION_DIR)),
  SinglePoolSwapAdapter: readJsonUrl(new URL('abi/SinglePoolSwapAdapter.json', EXPANSION_DIR)),
  ERC20: parseAbi([
    'function balanceOf(address owner) view returns (uint256)',
    'function allowance(address owner, address spender) view returns (uint256)',
    'function decimals() view returns (uint8)',
    'function symbol() view returns (string)',
  ]),
  SparkVault: parseAbi([
    'function name() view returns (string)',
    'function symbol() view returns (string)',
    'function decimals() view returns (uint8)',
    'function asset() view returns (address)',
    'function getImplementation() view returns (address)',
    'function totalAssets() view returns (uint256)',
    'function totalSupply() view returns (uint256)',
    'function maxDeposit(address receiver) view returns (uint256)',
    'function maxRedeem(address owner) view returns (uint256)',
    'function maxWithdraw(address owner) view returns (uint256)',
    'function convertToAssets(uint256 shares) view returns (uint256)',
    'function convertToShares(uint256 assets) view returns (uint256)',
    'function previewDeposit(uint256 assets) view returns (uint256)',
    'function previewRedeem(uint256 shares) view returns (uint256)',
    'function balanceOf(address owner) view returns (uint256)',
  ]),
  NativeCPU: parseAbi([
    'function circuitInfo(uint256 id) view returns (uint32, uint32, uint32, uint32)',
    'function netlist(uint256 id) view returns (bytes)',
  ]),
})

const COMBINED_ERROR_ABI = [
  ...abi.MainnetVaultAccount.filter((x) => x.type === 'error'),
  ...abi.NativeVaultPolicy.filter((x) => x.type === 'error'),
  ...abi.NativeExecutionPolicy.filter((x) => x.type === 'error'),
  ...abi.MainnetSparkVaultAdapter.filter((x) => x.type === 'error'),
]

export function decodeRevertData(data) {
  if (!data || typeof data !== 'string' || !data.startsWith('0x') || data.length < 10) return null
  try {
    const decoded = decodeErrorResult({ abi: COMBINED_ERROR_ABI, data })
    return decoded.errorName
  } catch {
    return data.slice(0, 10)
  }
}

export function extractRevertError(err) {
  const candidates = [err?.data, err?.cause?.data, err?.cause?.raw, err?.walk?.((e) => e?.data)?.data]
  for (const c of candidates) {
    if (typeof c === 'string' && c.startsWith('0x') && c.length >= 10) {
      const name = decodeRevertData(c)
      if (name) return name
    }
  }
  const msg = String(err?.shortMessage ?? err?.message ?? '')
  for (const known of [
    'VaultPolicyDenied',
    'VaultEvaluationFailed',
    'ExecutionPolicyDenied',
    'BudgetExceeded',
    'OperatorNotAuthorized',
    'OperatorExpired',
    'OwnerOnly',
    'VaultDepositLimit',
    'VaultBounds',
    'SlippageExceeded',
    'IdentityMismatch',
    'InvalidVaultIdentity',
    'AdapterChanged',
  ]) {
    if (msg.includes(known)) return known
  }
  return 'Reverted'
}

export function parseRawAmount(value, max = (1n << 256n) - 1n) {
  if (typeof value !== 'string' || !UINT_RE.test(value)) {
    reject('INVALID_AMOUNT', 'Expected a positive base-10 integer string')
  }
  const n = BigInt(value)
  if (n <= 0n || n > max) reject('INVALID_AMOUNT', 'Amount out of allowed uint256 range')
  return n
}

export function parseBytes32(value, label = 'identifier') {
  if (typeof value !== 'string' || !BYTES32_RE.test(value)) {
    reject('INVALID_ARGUMENT', `Expected a 32-byte hex ${label}`)
  }
  return value.toLowerCase()
}

export function parseAddress(value, label = 'address') {
  if (typeof value !== 'string' || !isAddress(value)) {
    reject('INVALID_ARGUMENT', `Expected a valid EVM ${label}`)
  }
  return getAddress(value)
}

export function parseVaultAction(value) {
  if (value !== 'deposit' && value !== 'redeem') {
    reject('INVALID_ARGUMENT', 'action must be "deposit" or "redeem"')
  }
  return value
}

export function parseDeadlineSeconds(value) {
  if (value === undefined) return DEFAULT_DEADLINE_SECONDS
  if (!Number.isInteger(value) || value < MIN_DEADLINE_SECONDS || value > MAX_DEADLINE_SECONDS) {
    reject('INVALID_ARGUMENT', `deadlineSeconds must be an integer between ${MIN_DEADLINE_SECONDS} and ${MAX_DEADLINE_SECONDS}`)
  }
  return value
}

export function assertLoopbackForkRpc(rpcUrl) {
  let parsed
  try {
    parsed = new URL(rpcUrl)
  } catch {
    reject('INVALID_FORK_RPC', 'Fork RPC must be a valid loopback http:// URL')
  }
  const allowedHosts = new Set(['127.0.0.1', 'localhost', '[::1]'])
  if (parsed.protocol !== 'http:' || !allowedHosts.has(parsed.hostname) || parsed.username || parsed.password) {
    reject('INVALID_FORK_RPC', 'Fork RPC must be an unauthenticated loopback http://127.0.0.1 or http://localhost URL')
  }
  return parsed.href
}

function parseCircuitId(rawId) {
  if (rawId === null || rawId === undefined) {
    reject('CIRCUIT_NOT_PUBLISHED', 'VAULT_POLICY_V1 circuit ID is not yet published in mainnet-spark-vault-196.json')
  }
  const text = String(rawId)
  if (!/^(?:0|[1-9][0-9]{0,18})$/.test(text)) {
    reject('CIRCUIT_NOT_PUBLISHED', 'Invalid VAULT_POLICY_V1 circuit ID')
  }
  return BigInt(text)
}

function requireDeployedAddress(value, name) {
  if (typeof value !== 'string' || !isAddress(value)) {
    reject('NOT_DEPLOYED', `Spark vault contract ${name} is not deployed in manifest`)
  }
  return getAddress(value)
}

export function loadVaultProfile({ manifestPath, manifestOverride, forkRpc, env = process.env } = {}) {
  const effectiveForkRpc = forkRpc ?? env.MAINNET_VAULT_MCP_FORK_RPC ?? env.MAINNET_MCP_FORK_RPC ?? null
  const isFork = Boolean(effectiveForkRpc)
  const rpcUrl = isFork ? assertLoopbackForkRpc(effectiveForkRpc) : DEFAULT_MAINNET_RPC

  let doc
  try {
    doc = manifestOverride
      ? structuredClone(manifestOverride)
      : manifestPath
        ? readJsonPath(manifestPath)
        : env.MAINNET_VAULT_MCP_MANIFEST
          ? readJsonPath(env.MAINNET_VAULT_MCP_MANIFEST)
          : readJsonUrl(new URL('deployments/mainnet-spark-vault-196.json', EXPANSION_DIR))
  } catch (err) {
    if (err instanceof ConnectError) throw err
    reject('MANIFEST_UNAVAILABLE', 'Unable to read mainnet-spark-vault-196.json')
  }

  if (doc?.schema !== 'peridot-mainnet-spark-vault-manifest-v1' || doc?.chainId !== 196) {
    reject('MANIFEST_MISMATCH', 'Unexpected mainnet-spark-vault-196.json schema or chainId')
  }

  if (!isFork && doc.status !== 'deployed') {
    reject('NOT_DEPLOYED', `Mainnet Spark vault status is "${doc.status ?? 'unknown'}", not "deployed"`)
  }

  const deps = doc.pinnedDependencies
  if (!deps?.tokens?.USDC || !deps?.tokens?.WOKB || !deps?.sparkVault || !deps?.tapeout || !deps?.liveSwapPilot) {
    reject('MANIFEST_MISMATCH', 'Incomplete pinnedDependencies in mainnet-spark-vault-196.json')
  }

  const contracts = {
    NativeVaultPolicy: requireDeployedAddress(doc.contracts?.NativeVaultPolicy, 'NativeVaultPolicy'),
    MainnetSparkVaultAdapter: requireDeployedAddress(doc.contracts?.MainnetSparkVaultAdapter, 'MainnetSparkVaultAdapter'),
    MainnetVaultAccount: requireDeployedAddress(doc.contracts?.MainnetVaultAccount, 'MainnetVaultAccount'),
    SinglePoolSwapAdapter: requireDeployedAddress(deps.liveSwapPilot.SinglePoolSwapAdapter, 'SinglePoolSwapAdapter'),
    NativeExecutionPolicy: requireDeployedAddress(deps.liveSwapPilot.NativeExecutionPolicy, 'NativeExecutionPolicy'),
  }

  const vaultCircuitId = parseCircuitId(deps.tapeout.vaultCircuitId)

  return Object.freeze({
    mode: isFork ? 'fork-rehearsal' : 'mainnet-196',
    isFork,
    chainId: isFork ? 31337 : 196,
    logicalChainId: 196,
    rpcUrl,
    contracts: Object.freeze(contracts),
    tokens: Object.freeze({
      USDC: Object.freeze({ address: parseAddress(deps.tokens.USDC.address, 'USDC'), symbol: 'USDC', decimals: 6 }),
      WOKB: Object.freeze({ address: parseAddress(deps.tokens.WOKB.address, 'WOKB'), symbol: 'WOKB', decimals: 18 }),
    }),
    sparkVault: Object.freeze({
      address: parseAddress(deps.sparkVault.address, 'sparkVault'),
      symbol: 'spUSDC',
      decimals: 6,
      implementation: parseAddress(deps.sparkVault.implementation, 'sparkImpl'),
    }),
    tapeout: Object.freeze({
      cpu: parseAddress(deps.tapeout.cpu, 'TapeOut CPU #410'),
      cpuIndex: 410,
      vaultCircuitId,
      vaultNetlistHash: parseBytes32(deps.tapeout.vaultNetlistHash, 'vaultNetlistHash'),
      vaultGateCount: Number(deps.tapeout.vaultGateCount ?? 66),
    }),
  })
}

export function encodeDepositCalldata(assets, minShares, deadline) {
  return encodeFunctionData({
    abi: abi.MainnetVaultAccount,
    functionName: 'depositToVault',
    args: [assets, minShares, BigInt(deadline)],
  })
}

export function encodeRedeemCalldata(shares, minAssets, deadline) {
  return encodeFunctionData({
    abi: abi.MainnetVaultAccount,
    functionName: 'redeemFromVault',
    args: [shares, minAssets, BigInt(deadline)],
  })
}

export function encodeSwapCalldata(tokenIn, amountIn, minOut, deadline) {
  return encodeFunctionData({
    abi: abi.MainnetVaultAccount,
    functionName: 'swapExactIn',
    args: [tokenIn, amountIn, minOut, BigInt(deadline)],
  })
}

export function encodeWithdrawCalldata(asset, amount) {
  return encodeFunctionData({
    abi: abi.MainnetVaultAccount,
    functionName: 'withdraw',
    args: [asset, amount],
  })
}

export function computeSlippageBps(expectedOut, minOut) {
  if (expectedOut <= 0n) return 10_000
  if (minOut >= expectedOut) return 0
  const diff = expectedOut - minOut
  return Number((diff * 10_000n + expectedOut - 1n) / expectedOut)
}

export function proposalIdOf(body) {
  return keccak256(toHex(JSON.stringify(body)))
}

export class VaultProposalStore {
  constructor(dbPath) {
    mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(dbPath)
    this.db.exec('PRAGMA busy_timeout=2000')
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS proposal(
        id TEXT PRIMARY KEY,
        body TEXT NOT NULL,
        hash TEXT UNIQUE,
        nonce INTEGER,
        target TEXT,
        settled TEXT,
        created_at TEXT NOT NULL
      )
    `)
  }

  propose(id, body) {
    this.db
      .prepare('INSERT OR IGNORE INTO proposal(id, body, created_at) VALUES(?, ?, ?)')
      .run(id, JSON.stringify(body), new Date().toISOString())
  }

  get(id) {
    return this.db.prepare('SELECT * FROM proposal WHERE id=?').get(id) ?? null
  }

  byHash(hash) {
    return this.db.prepare('SELECT * FROM proposal WHERE lower(hash)=lower(?)').get(hash) ?? null
  }

  reserve(id, hash, nonce, target) {
    const res = this.db
      .prepare('UPDATE proposal SET hash=?, nonce=?, target=? WHERE id=? AND hash IS NULL')
      .run(hash, Number(nonce), target, id)
    return res.changes === 1
  }

  settle(id, hash, result) {
    this.db
      .prepare('UPDATE proposal SET settled=? WHERE id=? AND hash=?')
      .run(JSON.stringify(result), id, hash)
  }

  close() {
    this.db.close()
  }
}

export function defaultStorePath() {
  return fileURLToPath(new URL('.state/proposals.sqlite', import.meta.url))
}
