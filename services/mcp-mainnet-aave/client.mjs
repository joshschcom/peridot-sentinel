// On-chain reader, profile verifier, and restricted operator signer loader for services/mcp-mainnet-aave.
import { readFileSync, statSync } from 'node:fs'
import { createPublicClient, createWalletClient, defineChain, getAddress, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { AAVE_SUPPLY_OP, AAVE_WITHDRAW_OP, abi, parseAddress, reject } from './policy.mjs'

const eq = (a, b) => getAddress(a) === getAddress(b)

export function makeChain(profile, chainId) {
  return defineChain({
    id: chainId,
    name: profile.isFork ? 'X Layer 196 Local Fork' : 'X Layer Mainnet',
    nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
    rpcUrls: { default: { http: [profile.rpcUrl] } },
  })
}

export function createRpcClient(profile) {
  return createPublicClient({
    transport: http(profile.rpcUrl, { retryCount: 1, timeout: 20_000 }),
    cacheTime: 0,
  })
}

export async function verifyRpcChain(client, profile) {
  const actualChainId = await client.getChainId()
  if (profile.isFork) {
    if (actualChainId !== 31337 && actualChainId !== 196) {
      reject('WRONG_CHAIN', `Expected loopback fork chain 31337 or 196, got ${actualChainId}`)
    }
    const meta = await client.request({ method: 'anvil_metadata' }).catch(() => null)
    if (!meta || typeof meta !== 'object') {
      reject('INVALID_FORK_RPC', 'Fork mode requires a local Anvil node exposing anvil_metadata')
    }
    return actualChainId
  }
  if (actualChainId !== 196) reject('WRONG_CHAIN', `Expected X Layer mainnet 196, got ${actualChainId}`)
  return actualChainId
}

function readRawOperatorKey(env) {
  let raw = (env.MAINNET_OPERATOR_KEY ?? '').trim()
  if (!raw && env.MAINNET_OPERATOR_KEY_FILE) {
    const p = env.MAINNET_OPERATOR_KEY_FILE
    const mode = statSync(p).mode & 0o777
    if ((mode & 0o077) !== 0) reject('SIGNER_UNAVAILABLE', 'MAINNET_OPERATOR_KEY_FILE must be chmod 600')
    raw = readFileSync(p, 'utf8').trim()
  }
  return raw.replace(/^0x/i, '')
}

export function resolveOperatorAddress({ operatorAddress, env = process.env } = {}) {
  const key = readRawOperatorKey(env)
  let derived = null
  if (key) {
    if (!/^[0-9a-f]{64}$/i.test(key)) reject('SIGNER_UNAVAILABLE', 'MAINNET_OPERATOR_KEY must be a 32-byte hex private key')
    derived = privateKeyToAccount(`0x${key}`).address
  }
  const configured = operatorAddress ?? env.MAINNET_OPERATOR_ADDRESS ?? null
  if (configured) {
    const parsed = parseAddress(configured, 'MAINNET_OPERATOR_ADDRESS')
    if (derived && !eq(derived, parsed)) {
      reject('SIGNER_MISMATCH', 'MAINNET_OPERATOR_KEY address does not match MAINNET_OPERATOR_ADDRESS')
    }
    return parsed
  }
  if (derived) return derived
  reject('OPERATOR_UNCONFIGURED', 'Set MAINNET_OPERATOR_ADDRESS (or MAINNET_OPERATOR_KEY / MAINNET_OPERATOR_KEY_FILE)')
}

export function loadOperatorSigner({ expectedOperator, ownerAddress, env = process.env }) {
  const key = readRawOperatorKey(env)
  if (!/^[0-9a-f]{64}$/i.test(key)) {
    reject('SIGNER_UNAVAILABLE', 'Restricted MAINNET_OPERATOR_KEY (or MAINNET_OPERATOR_KEY_FILE) is required')
  }
  const signer = privateKeyToAccount(`0x${key}`)
  if (!eq(signer.address, expectedOperator)) {
    reject('SIGNER_MISMATCH', 'Operator key does not match configured operator address')
  }
  if (eq(signer.address, ownerAddress)) {
    reject('OWNER_KEY_FORBIDDEN', 'Owner key must NEVER be used as the MCP operator signer')
  }
  return signer
}

export function createOperatorWallet(profile, chainId, signer) {
  return createWalletClient({
    chain: makeChain(profile, chainId),
    account: signer,
    transport: http(profile.rpcUrl, { retryCount: 0, timeout: 30_000 }),
  })
}

export async function verifyOnChainAaveProfile(client, profile, operatorAddress, blockNumber) {
  const c = profile.contracts
  const read = (address, contractAbi, functionName, args = []) =>
    client.readContract({ address, abi: contractAbi, functionName, args, blockNumber })

  const [
    owner,
    aaveAdapter,
    aavePolicy,
    acctPool,
    acctAsset,
    acctAToken,
    policyCpu,
    policyCpuIndex,
    policyNetlistHash,
    policyCircuitId,
    policyGateCount,
    adapterProvider,
    adapterDataProvider,
    adapterPool,
    adapterPoolImpl,
    adapterAsset,
    adapterAToken,
  ] = await Promise.all([
    read(c.MainnetAaveAccount, abi.MainnetAaveAccount, 'owner'),
    read(c.MainnetAaveAccount, abi.MainnetAaveAccount, 'aaveAdapter'),
    read(c.MainnetAaveAccount, abi.MainnetAaveAccount, 'aavePolicy'),
    read(c.MainnetAaveAccount, abi.MainnetAaveAccount, 'pool'),
    read(c.MainnetAaveAccount, abi.MainnetAaveAccount, 'asset'),
    read(c.MainnetAaveAccount, abi.MainnetAaveAccount, 'aToken'),
    read(c.NativeAavePolicy, abi.NativeAavePolicy, 'CPU'),
    read(c.NativeAavePolicy, abi.NativeAavePolicy, 'CPU_INDEX'),
    read(c.NativeAavePolicy, abi.NativeAavePolicy, 'NETLIST_HASH'),
    read(c.NativeAavePolicy, abi.NativeAavePolicy, 'circuitId'),
    read(c.NativeAavePolicy, abi.NativeAavePolicy, 'GATE_COUNT'),
    read(c.MainnetAaveV3Adapter, abi.MainnetAaveV3Adapter, 'provider'),
    read(c.MainnetAaveV3Adapter, abi.MainnetAaveV3Adapter, 'dataProvider'),
    read(c.MainnetAaveV3Adapter, abi.MainnetAaveV3Adapter, 'pool'),
    read(c.MainnetAaveV3Adapter, abi.MainnetAaveV3Adapter, 'poolImplementation'),
    read(c.MainnetAaveV3Adapter, abi.MainnetAaveV3Adapter, 'asset'),
    read(c.MainnetAaveV3Adapter, abi.MainnetAaveV3Adapter, 'aToken'),
  ])

  try {
    await read(c.NativeAavePolicy, abi.NativeAavePolicy, 'checkRuntime')
  } catch {
    reject('TAPEOUT_RUNTIME_MISMATCH', 'NativeAavePolicy.checkRuntime() failed for TapeOut CPU #410')
  }

  try {
    await read(c.MainnetAaveV3Adapter, abi.MainnetAaveV3Adapter, 'checkIdentity')
  } catch {
    reject('AAVE_IDENTITY_MISMATCH', 'MainnetAaveV3Adapter.checkIdentity() failed for Aave V3 USDC')
  }

  if (
    !eq(aaveAdapter, c.MainnetAaveV3Adapter) ||
    !eq(aavePolicy, c.NativeAavePolicy) ||
    !eq(acctPool, profile.aaveV3.pool) ||
    !eq(acctAsset, profile.tokens.USDC.address) ||
    !eq(acctAToken, profile.aaveV3.aToken) ||
    !eq(adapterProvider, profile.aaveV3.provider) ||
    !eq(adapterDataProvider, profile.aaveV3.dataProvider) ||
    !eq(adapterPool, profile.aaveV3.pool) ||
    !eq(adapterPoolImpl, profile.aaveV3.poolImplementation) ||
    !eq(adapterAsset, profile.tokens.USDC.address) ||
    !eq(adapterAToken, profile.aaveV3.aToken) ||
    !eq(policyCpu, profile.tapeout.cpu) ||
    Number(policyCpuIndex) !== profile.tapeout.cpuIndex ||
    policyNetlistHash.toLowerCase() !== profile.tapeout.aaveNetlistHash ||
    BigInt(policyCircuitId) !== profile.tapeout.aaveCircuitId ||
    Number(policyGateCount) !== profile.tapeout.aaveGateCount
  ) {
    reject('PROFILE_MISMATCH', 'On-chain MainnetAaveAccount bindings differ from pinned manifest')
  }

  if (operatorAddress && eq(owner, operatorAddress)) {
    reject('OWNER_KEY_FORBIDDEN', 'Configured MCP operator cannot be the MainnetAaveAccount owner')
  }

  return {
    owner: getAddress(owner),
    aavePolicy: getAddress(aavePolicy),
    aaveAdapter: getAddress(aaveAdapter),
    provider: getAddress(adapterProvider),
    dataProvider: getAddress(adapterDataProvider),
    pool: getAddress(adapterPool),
    poolImplementation: getAddress(adapterPoolImpl),
    asset: getAddress(adapterAsset),
    aToken: getAddress(adapterAToken),
    circuitId: BigInt(policyCircuitId),
    gateCount: Number(policyGateCount),
    cpu: getAddress(policyCpu),
    cpuIndex: Number(policyCpuIndex),
    netlistHash: policyNetlistHash.toLowerCase(),
    runtimeVerified: true,
    aaveIdentityVerified: true,
  }
}

export async function readAaveSnapshot(client, profile, operatorAddress, blockNumber) {
  const c = profile.contracts
  const usdc = profile.tokens.USDC.address
  const aToken = profile.aaveV3.aToken
  const pool = profile.aaveV3.pool
  const read = (address, contractAbi, functionName, args = []) =>
    client.readContract({ address, abi: contractAbi, functionName, args, blockNumber })

  const [
    usdcBal,
    aTokenBal,
    position,
    usdcToPoolAllowance,
    operatorEpoch,
    operatorCount,
    maxSupplyAssets,
    gSupply,
    gWithdraw,
    opUsdc,
    opAToken,
  ] = await Promise.all([
    read(usdc, abi.ERC20, 'balanceOf', [c.MainnetAaveAccount]),
    read(aToken, abi.ERC20, 'balanceOf', [c.MainnetAaveAccount]),
    read(c.MainnetAaveAccount, abi.MainnetAaveAccount, 'aavePosition'),
    read(usdc, abi.ERC20, 'allowance', [c.MainnetAaveAccount, pool]),
    read(c.MainnetAaveAccount, abi.MainnetAaveAccount, 'operatorEpoch'),
    read(c.MainnetAaveAccount, abi.MainnetAaveAccount, 'operatorCount'),
    read(c.MainnetAaveAccount, abi.MainnetAaveAccount, 'maxSupplyAssets'),
    read(c.MainnetAaveAccount, abi.MainnetAaveAccount, 'grants', [operatorAddress, c.MainnetAaveV3Adapter, AAVE_SUPPLY_OP, usdc]),
    read(c.MainnetAaveAccount, abi.MainnetAaveAccount, 'grants', [operatorAddress, c.MainnetAaveV3Adapter, AAVE_WITHDRAW_OP, aToken]),
    read(usdc, abi.ERC20, 'balanceOf', [operatorAddress]),
    read(aToken, abi.ERC20, 'balanceOf', [operatorAddress]),
  ])

  const fmtGrant = (g) => ({
    maxPerCallRaw: g[0].toString(),
    remainingRaw: g[1].toString(),
    expiry: g[2].toString(),
    active: g[2] > 0n,
  })

  return {
    balances: {
      usdcRaw: usdcBal.toString(),
      aTokenRaw: aTokenBal.toString(),
    },
    aavePosition: {
      aTokenBalanceRaw: position[0].toString(),
      underlyingAvailableRaw: position[1].toString(),
    },
    allowances: {
      usdcToAavePoolRaw: usdcToPoolAllowance.toString(),
      allZero: usdcToPoolAllowance === 0n,
    },
    limits: {
      maxSupplyAssetsRaw: maxSupplyAssets.toString(),
    },
    operatorEpoch: operatorEpoch.toString(),
    operatorCount: operatorCount.toString(),
    grants: {
      AAVE_SUPPLY: fmtGrant(gSupply),
      AAVE_WITHDRAW: fmtGrant(gWithdraw),
    },
    operatorBalances: {
      usdcRaw: opUsdc.toString(),
      aTokenRaw: opAToken.toString(),
    },
  }
}
