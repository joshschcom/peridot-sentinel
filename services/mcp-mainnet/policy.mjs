// Fail-closed manifest loader, typed input validators, and single-use SQLite proposal journal
// for the X Layer 196 mainnet Sentinel Connect MCP server.
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { encodeFunctionData, getAddress, isAddress, keccak256, parseAbi, toHex } from 'viem'
import { ConnectError } from '../../packages/sentinel-sdk/index.mjs'

export const SWAP_OP = 5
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

function readJsonUrl(url) {
  return JSON.parse(readFileSync(url, 'utf8'))
}

function readJsonPath(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'))
}

export const abi = Object.freeze({
  MainnetSentinelAccount: readJsonUrl(new URL('abi/MainnetSentinelAccount.json', EXPANSION_DIR)),
  NativeExecutionPolicy: readJsonUrl(new URL('abi/NativeExecutionPolicy.json', EXPANSION_DIR)),
  SinglePoolSwapAdapter: readJsonUrl(new URL('abi/SinglePoolSwapAdapter.json', EXPANSION_DIR)),
  ChainlinkSwapQuoteSource: readJsonUrl(new URL('abi/ChainlinkSwapQuoteSource.json', EXPANSION_DIR)),
  ERC20: parseAbi([
    'function balanceOf(address owner) view returns (uint256)',
    'function allowance(address owner, address spender) view returns (uint256)',
    'function decimals() view returns (uint8)',
    'function symbol() view returns (string)',
  ]),
  NativeCPU: parseAbi([
    'function circuitInfo(uint256 id) view returns (uint32, uint32, uint32, uint32)',
    'function netlist(uint256 id) view returns (bytes)',
  ]),
})

export function parseRawAmount(value, max = (1n << 256n) - 1n) {
  if (typeof value !== 'string' || !UINT_RE.test(value)) {
    reject('INVALID_AMOUNT', 'Expected a positive base-10 integer string')
  }
  const n = BigInt(value)
  if (n <= 0n || n > max) {
    reject('INVALID_AMOUNT', 'Amount out of allowed uint256 range')
  }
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

export function parseTokenSymbol(value) {
  if (value !== 'WOKB' && value !== 'USDC') {
    reject('INVALID_ARGUMENT', 'Supported tokens are WOKB and USDC only')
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

function parseCircuitId(rawId, code, message) {
  if (rawId === null || rawId === undefined) reject(code, message)
  const text = String(rawId)
  if (!/^(?:0|[1-9][0-9]{0,18})$/.test(text)) reject(code, message)
  return BigInt(text)
}

function requireDeployedAddress(value, name) {
  if (typeof value !== 'string' || !isAddress(value)) {
    reject('NOT_DEPLOYED', `Mainnet pilot contract ${name} is not deployed in manifest`)
  }
  return getAddress(value)
}

/**
 * Load and validate mainnet-pilot-196.json + tapeout-196.json.
 * Fails closed whenever addresses or published EXECUTION circuit ID are null,
 * unless running in explicit loopback fork rehearsal mode with fork overrides.
 */
export function loadProfile({
  manifestPath,
  tapeoutPath,
  manifestOverride,
  tapeoutOverride,
  forkRpc,
  env = process.env,
} = {}) {
  const effectiveForkRpc = forkRpc ?? env.MAINNET_MCP_FORK_RPC ?? null
  const isFork = Boolean(effectiveForkRpc)
  const rpcUrl = isFork ? assertLoopbackForkRpc(effectiveForkRpc) : DEFAULT_MAINNET_RPC

  let pilot
  let tapeout
  try {
    pilot = manifestOverride
      ? structuredClone(manifestOverride)
      : manifestPath
        ? readJsonPath(manifestPath)
        : env.MAINNET_MCP_MANIFEST
          ? readJsonPath(env.MAINNET_MCP_MANIFEST)
          : readJsonUrl(new URL('deployments/mainnet-pilot-196.json', EXPANSION_DIR))
    tapeout = tapeoutOverride
      ? structuredClone(tapeoutOverride)
      : tapeoutPath
        ? readJsonPath(tapeoutPath)
        : readJsonUrl(new URL('tapeout-196.json', EXPANSION_DIR))
  } catch (err) {
    if (err instanceof ConnectError) throw err
    reject('MANIFEST_UNAVAILABLE', 'Unable to read mainnet-pilot-196.json or tapeout-196.json')
  }

  if (pilot?.schema !== 'peridot-mainnet-pilot-manifest-v1' || pilot?.chainId !== 196) {
    reject('MANIFEST_MISMATCH', 'Unexpected mainnet-pilot-196.json schema or chainId')
  }
  if (tapeout?.chainId !== 196 || !Array.isArray(tapeout?.circuits)) {
    reject('MANIFEST_MISMATCH', 'Unexpected tapeout-196.json schema or chainId')
  }

  const deps = pilot.pinnedDependencies
  if (!deps?.tokens?.WOKB || !deps?.tokens?.USDC || !deps?.uniswapV3 || !deps?.chainlink || !deps?.tapeout) {
    reject('MANIFEST_MISMATCH', 'Incomplete pinnedDependencies in mainnet-pilot-196.json')
  }

  const wokb = parseAddress(deps.tokens.WOKB.address, 'WOKB')
  const usdc = parseAddress(deps.tokens.USDC.address, 'USDC')
  const router = parseAddress(deps.uniswapV3.router, 'Uniswap V3 router')
  const pool = parseAddress(deps.uniswapV3.pool, 'Uniswap V3 pool')
  const cpu = parseAddress(deps.tapeout.cpu, 'TapeOut CPU #410')
  const tapeoutProcessor = parseAddress(tapeout.processor, 'tapeout-196 processor')
  if (cpu !== tapeoutProcessor || Number(deps.tapeout.cpuIndex) !== 410) {
    reject('MANIFEST_MISMATCH', 'TapeOut CPU #410 binding disagrees between manifests')
  }

  const execCircuitEntry = tapeout.circuits.find((c) => c.kind === 'EXECUTION')
  const netlistHash = parseBytes32(deps.tapeout.executionNetlistHash, 'executionNetlistHash')
  if (!execCircuitEntry || parseBytes32(execCircuitEntry.netlistHash, 'tapeout EXECUTION netlistHash') !== netlistHash) {
    reject('MANIFEST_MISMATCH', 'EXECUTION circuit netlist hash mismatch between manifests')
  }

  if (Number(deps.chainlink.policyMaxSlippageBps) !== 100 || Number(deps.chainlink.hardSlippageBps) !== 500) {
    reject('MANIFEST_MISMATCH', 'Unexpected slippage bounds in manifest')
  }

  // Contract addresses and EXECUTION circuit ID must be populated.
  // In live mainnet mode, both mainnet-pilot-196.json and tapeout-196.json must agree on published circuitId.
  const contracts = {
    ChainlinkSwapQuoteSource: requireDeployedAddress(pilot.contracts?.ChainlinkSwapQuoteSource, 'ChainlinkSwapQuoteSource'),
    SinglePoolSwapAdapter: requireDeployedAddress(pilot.contracts?.SinglePoolSwapAdapter, 'SinglePoolSwapAdapter'),
    NativeExecutionPolicy: requireDeployedAddress(pilot.contracts?.NativeExecutionPolicy, 'NativeExecutionPolicy'),
    MainnetSentinelAccount: requireDeployedAddress(pilot.contracts?.MainnetSentinelAccount, 'MainnetSentinelAccount'),
  }

  const pilotCircuitId = parseCircuitId(
    deps.tapeout.executionCircuitId,
    'CIRCUIT_NOT_PUBLISHED',
    'Mainnet EXECUTION circuit ID is not yet published in mainnet-pilot-196.json',
  )

  if (!isFork) {
    if (pilot.status !== 'deployed') {
      reject('NOT_DEPLOYED', `Mainnet pilot status is "${pilot.status ?? 'unknown'}", not "deployed"`)
    }
    if (pilot.rpcUrl !== DEFAULT_MAINNET_RPC) {
      reject('MANIFEST_MISMATCH', 'Mainnet pilot manifest must pin official X Layer 196 RPC')
    }
    const tapeoutPublishedId = parseCircuitId(
      execCircuitEntry.publishedId,
      'CIRCUIT_NOT_PUBLISHED',
      'EXECUTION circuit publishedId is null in tapeout-196.json',
    )
    if (tapeoutPublishedId !== pilotCircuitId) {
      reject('MANIFEST_MISMATCH', 'EXECUTION circuit ID disagrees between mainnet-pilot-196.json and tapeout-196.json')
    }
  }

  return Object.freeze({
    mode: isFork ? 'fork-rehearsal' : 'mainnet-196',
    isFork,
    chainId: isFork ? 31337 : 196,
    logicalChainId: 196,
    rpcUrl,
    contracts: Object.freeze(contracts),
    tokens: Object.freeze({
      WOKB: Object.freeze({ address: wokb, symbol: 'WOKB', decimals: Number(deps.tokens.WOKB.decimals) }),
      USDC: Object.freeze({ address: usdc, symbol: 'USDC', decimals: Number(deps.tokens.USDC.decimals) }),
    }),
    uniswapV3: Object.freeze({
      router,
      pool,
      fee: Number(deps.uniswapV3.fee),
    }),
    chainlink: Object.freeze({
      maxAgeSeconds: BigInt(deps.chainlink.maxAgeSeconds),
      policyMaxSlippageBps: 100,
      hardSlippageBps: 500,
    }),
    tapeout: Object.freeze({
      cpu,
      cpuIndex: 410,
      executionCircuitId: pilotCircuitId,
      executionNetlistHash: netlistHash,
      cpuCodeHash: parseBytes32(deps.tapeout.cpuCodeHash, 'cpuCodeHash'),
      beaconCodeHash: parseBytes32(deps.tapeout.beaconCodeHash, 'beaconCodeHash'),
      implementationCodeHash: parseBytes32(deps.tapeout.implementationCodeHash, 'implementationCodeHash'),
    }),
  })
}

export function encodeSwapCalldata(tokenInAddress, amountIn, minOut, deadline) {
  return encodeFunctionData({
    abi: abi.MainnetSentinelAccount,
    functionName: 'swapExactIn',
    args: [tokenInAddress, amountIn, minOut, BigInt(deadline)],
  })
}

export function encodeWithdrawCalldata(assetAddress, amount) {
  return encodeFunctionData({
    abi: abi.MainnetSentinelAccount,
    functionName: 'withdraw',
    args: [assetAddress, amount],
  })
}

export function computeSlippageBps(expectedOut, minOut) {
  if (expectedOut <= 0n) return 10_000
  if (minOut >= expectedOut) return 0
  const diff = expectedOut - minOut
  // Exact match to Solidity Math.mulDiv(expected - minOut, 10_000, expected, Math.Rounding.Ceil)
  return Number((diff * 10_000n + expectedOut - 1n) / expectedOut)
}

export function proposalIdOf(body) {
  return keccak256(toHex(JSON.stringify(body)))
}

export function campaignIdOf(profile) {
  return `peridot/mainnet-pilot/v1/${profile.mode}/${profile.contracts.MainnetSentinelAccount.toLowerCase()}`
}

export class MainnetProposalStore {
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
