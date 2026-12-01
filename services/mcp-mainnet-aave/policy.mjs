// Fail-closed manifest loader, typed input validators, and single-use SQLite proposal journal
// for the X Layer 196 mainnet Aave V3 USDC Sentinel Connect MCP server.
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { decodeErrorResult, encodeFunctionData, getAddress, isAddress, keccak256, parseAbi, toHex } from 'viem'
import { ConnectError } from '../../packages/sentinel-sdk/index.mjs'

export const AAVE_SUPPLY_OP = 9
export const AAVE_WITHDRAW_OP = 10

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
  MainnetAaveAccount: readJsonUrl(new URL('abi/MainnetAaveAccount.json', EXPANSION_DIR)),
  NativeAavePolicy: readJsonUrl(new URL('abi/NativeAavePolicy.json', EXPANSION_DIR)),
  MainnetAaveV3Adapter: readJsonUrl(new URL('abi/MainnetAaveV3Adapter.json', EXPANSION_DIR)),
  ERC20: parseAbi([
    'function balanceOf(address owner) view returns (uint256)',
    'function allowance(address owner, address spender) view returns (uint256)',
    'function totalSupply() view returns (uint256)',
    'function decimals() view returns (uint8)',
    'function symbol() view returns (string)',
  ]),
  NativeCPU: parseAbi([
    'function circuitInfo(uint256 id) view returns (uint32, uint32, uint32, uint32)',
    'function netlist(uint256 id) view returns (bytes)',
  ]),
})

const COMBINED_ERROR_ABI = [
  ...abi.MainnetAaveAccount.filter((x) => x.type === 'error'),
  ...abi.NativeAavePolicy.filter((x) => x.type === 'error'),
  ...abi.MainnetAaveV3Adapter.filter((x) => x.type === 'error'),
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
    'AavePolicyDenied',
    'AaveEvaluationFailed',
    'InvalidAaveIdentity',
    'ReserveUnavailable',
    'SupplyLimitExceeded',
    'AaveBounds',
    'BudgetExceeded',
    'OperatorNotAuthorized',
    'OperatorExpired',
    'OwnerOnly',
    'SlippageExceeded',
    'IdentityMismatch',
    'AdapterChanged',
    'DeadlineExpired',
    'InsufficientInput',
    'UnexpectedSettlement',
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

export function parseAaveAction(value) {
  if (value !== 'supply' && value !== 'withdraw') {
    reject('INVALID_ARGUMENT', 'action must be "supply" or "withdraw"')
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
    reject('CIRCUIT_NOT_PUBLISHED', 'AAVE_LENDING_POLICY_V1 circuit ID is not yet published in mainnet-aave-196.json')
  }
  const text = String(rawId)
  if (!/^(?:0|[1-9][0-9]{0,18})$/.test(text)) {
    reject('CIRCUIT_NOT_PUBLISHED', 'Invalid AAVE_LENDING_POLICY_V1 circuit ID')
  }
  return BigInt(text)
}

function requireDeployedAddress(value, name) {
  if (typeof value !== 'string' || !isAddress(value)) {
    reject('NOT_DEPLOYED', `Aave contract ${name} is not deployed in manifest`)
  }
  return getAddress(value)
}

export function loadAaveProfile({ manifestPath, manifestOverride, forkRpc, env = process.env } = {}) {
  const effectiveForkRpc = forkRpc ?? env.MAINNET_AAVE_MCP_FORK_RPC ?? env.MAINNET_MCP_FORK_RPC ?? null
  const isFork = Boolean(effectiveForkRpc)
  const rpcUrl = isFork ? assertLoopbackForkRpc(effectiveForkRpc) : DEFAULT_MAINNET_RPC

  let doc
  try {
    doc = manifestOverride
      ? structuredClone(manifestOverride)
      : manifestPath
        ? readJsonPath(manifestPath)
        : env.MAINNET_AAVE_MCP_MANIFEST
          ? readJsonPath(env.MAINNET_AAVE_MCP_MANIFEST)
          : readJsonUrl(new URL('deployments/mainnet-aave-196.json', EXPANSION_DIR))
  } catch (err) {
    if (err instanceof ConnectError) throw err
    reject('MANIFEST_UNAVAILABLE', 'Unable to read mainnet-aave-196.json')
  }

  if (doc?.schema !== 'peridot-mainnet-aave-manifest-v1' || doc?.chainId !== 196) {
    reject('MANIFEST_MISMATCH', 'Unexpected mainnet-aave-196.json schema or chainId')
  }

  if (!isFork && doc.status !== 'deployed') {
    reject('NOT_DEPLOYED', `Mainnet Aave status is "${doc.status ?? 'unknown'}", not "deployed"`)
  }

  const deps = doc.pinnedDependencies
  if (!deps?.tokens?.USDC || !deps?.aaveV3 || !deps?.tapeout) {
    reject('MANIFEST_MISMATCH', 'Incomplete pinnedDependencies in mainnet-aave-196.json')
  }

  const contracts = {
    NativeAavePolicy: requireDeployedAddress(doc.contracts?.NativeAavePolicy, 'NativeAavePolicy'),
    MainnetAaveV3Adapter: requireDeployedAddress(doc.contracts?.MainnetAaveV3Adapter, 'MainnetAaveV3Adapter'),
    MainnetAaveAccount: requireDeployedAddress(doc.contracts?.MainnetAaveAccount, 'MainnetAaveAccount'),
  }

  const aaveCircuitId = parseCircuitId(deps.tapeout.aaveCircuitId)

  return Object.freeze({
    mode: isFork ? 'fork-rehearsal' : 'mainnet-196',
    isFork,
    chainId: isFork ? 31337 : 196,
    logicalChainId: 196,
    rpcUrl,
    contracts: Object.freeze(contracts),
    tokens: Object.freeze({
      USDC: Object.freeze({ address: parseAddress(deps.tokens.USDC.address, 'USDC'), symbol: 'USDC', decimals: 6 }),
      aToken: Object.freeze({
        address: parseAddress(deps.aaveV3.aToken, 'aToken'),
        symbol: deps.aaveV3.aTokenSymbol || 'aXlrUSDC',
        decimals: 6,
      }),
    }),
    aaveV3: Object.freeze({
      provider: parseAddress(deps.aaveV3.provider, 'PoolAddressesProvider'),
      pool: parseAddress(deps.aaveV3.pool, 'Pool'),
      poolImplementation: parseAddress(deps.aaveV3.poolImplementation, 'PoolImplementation'),
      dataProvider: parseAddress(deps.aaveV3.dataProvider, 'ProtocolDataProvider'),
      aToken: parseAddress(deps.aaveV3.aToken, 'aToken'),
      aTokenSymbol: deps.aaveV3.aTokenSymbol || 'aXlrUSDC',
      variableDebtToken: parseAddress(deps.aaveV3.variableDebtToken, 'variableDebtToken'),
    }),
    tapeout: Object.freeze({
      cpu: parseAddress(deps.tapeout.cpu, 'TapeOut CPU #410'),
      cpuIndex: 410,
      aaveCircuitId,
      aaveNetlistHash: parseBytes32(deps.tapeout.aaveNetlistHash, 'aaveNetlistHash'),
      aaveGateCount: Number(deps.tapeout.aaveGateCount ?? 58),
    }),
  })
}

export function encodeSupplyCalldata(assets, minATokens, deadline) {
  return encodeFunctionData({
    abi: abi.MainnetAaveAccount,
    functionName: 'supplyToAave',
    args: [assets, minATokens, BigInt(deadline)],
  })
}

export function encodeWithdrawFromAaveCalldata(assets, minAssetsOut, deadline) {
  return encodeFunctionData({
    abi: abi.MainnetAaveAccount,
    functionName: 'withdrawFromAave',
    args: [assets, minAssetsOut, BigInt(deadline)],
  })
}

export function encodeOwnerWithdrawCalldata(token, amount) {
  return encodeFunctionData({
    abi: abi.MainnetAaveAccount,
    functionName: 'withdraw',
    args: [token, amount],
  })
}

export function computeLossBps(assets, minOut) {
  if (assets <= 0n) return 10_000
  if (minOut > assets) reject('INVALID_BOUNDS', 'minOutRaw cannot exceed amountRaw for 1:1 Aave V3 accounting')
  if (minOut === assets) return 0
  const diff = assets - minOut
  return Number((diff * 10_000n + assets - 1n) / assets)
}

export function rayToPctString(ray) {
  const scaled = (BigInt(ray) * 10_000n) / 10n ** 25n // 1e27 ray -> percentage with 4 decimals (bps*100)
  const whole = scaled / 10_000n
  const frac = (scaled % 10_000n).toString().padStart(4, '0')
  return `${whole}.${frac}%`
}

export function proposalIdOf(body) {
  return keccak256(toHex(JSON.stringify(body)))
}

export class AaveProposalStore {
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
