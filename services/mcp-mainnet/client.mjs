// On-chain reader, profile verifier, and restricted operator signer loader for services/mcp-mainnet.
import { createPublicClient, createWalletClient, defineChain, getAddress, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { abi, parseAddress, reject, SWAP_OP } from './policy.mjs'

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
    // Require local Anvil metadata in fork mode so it can never silently target a real RPC.
    const meta = await client.request({ method: 'anvil_metadata' }).catch(() => null)
    if (!meta || typeof meta !== 'object') {
      reject('INVALID_FORK_RPC', 'Fork mode requires a local Anvil node exposing anvil_metadata')
    }
    return actualChainId
  }
  if (actualChainId !== 196) {
    reject('WRONG_CHAIN', `Expected X Layer mainnet 196, got ${actualChainId}`)
  }
  return actualChainId
}

export function resolveOperatorAddress({ operatorAddress, env = process.env } = {}) {
  const key = (env.MAINNET_OPERATOR_KEY ?? '').trim().replace(/^0x/i, '')
  let derived = null
  if (key) {
    if (!/^[0-9a-f]{64}$/i.test(key)) {
      reject('SIGNER_UNAVAILABLE', 'MAINNET_OPERATOR_KEY must be a 32-byte hex private key')
    }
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
  reject('OPERATOR_UNCONFIGURED', 'Set MAINNET_OPERATOR_ADDRESS (or MAINNET_OPERATOR_KEY for execution)')
}

export function loadOperatorSigner({ expectedOperator, ownerAddress, env = process.env }) {
  const key = (env.MAINNET_OPERATOR_KEY ?? '').trim().replace(/^0x/i, '')
  if (!/^[0-9a-f]{64}$/i.test(key)) {
    reject('SIGNER_UNAVAILABLE', 'Restricted MAINNET_OPERATOR_KEY is required in server environment')
  }
  const signer = privateKeyToAccount(`0x${key}`)
  if (!eq(signer.address, expectedOperator)) {
    reject('SIGNER_MISMATCH', 'MAINNET_OPERATOR_KEY does not match configured operator')
  }
  if (eq(signer.address, ownerAddress)) {
    reject('OWNER_KEY_FORBIDDEN', 'Owner key must NEVER be used as the MCP operator signer')
  }
  return signer
}

export function createOperatorWallet(profile, chainId, signer) {
  const chain = makeChain(profile, chainId)
  return createWalletClient({
    chain,
    account: signer,
    transport: http(profile.rpcUrl, { retryCount: 0, timeout: 30_000 }),
  })
}

export async function verifyOnChainProfile(client, profile, operatorAddress, blockNumber) {
  const c = profile.contracts
  const read = (address, contractAbi, functionName, args = []) =>
    client.readContract({ address, abi: contractAbi, functionName, args, blockNumber })

  const [
    owner,
    swapAdapter,
    executionPolicy,
    token0,
    token1,
    swapMaxAge,
    policyCpu,
    policyCpuIndex,
    policyNetlistHash,
    policyCircuitId,
    adapterPool,
  ] = await Promise.all([
    read(c.MainnetSentinelAccount, abi.MainnetSentinelAccount, 'owner'),
    read(c.MainnetSentinelAccount, abi.MainnetSentinelAccount, 'swapAdapter'),
    read(c.MainnetSentinelAccount, abi.MainnetSentinelAccount, 'executionPolicy'),
    read(c.MainnetSentinelAccount, abi.MainnetSentinelAccount, 'token0'),
    read(c.MainnetSentinelAccount, abi.MainnetSentinelAccount, 'token1'),
    read(c.MainnetSentinelAccount, abi.MainnetSentinelAccount, 'swapMaxAge'),
    read(c.NativeExecutionPolicy, abi.NativeExecutionPolicy, 'CPU'),
    read(c.NativeExecutionPolicy, abi.NativeExecutionPolicy, 'CPU_INDEX'),
    read(c.NativeExecutionPolicy, abi.NativeExecutionPolicy, 'NETLIST_HASH'),
    read(c.NativeExecutionPolicy, abi.NativeExecutionPolicy, 'circuitId'),
    read(c.SinglePoolSwapAdapter, abi.SinglePoolSwapAdapter, 'pool'),
  ])

  // Explicitly invoke checkRuntime() to re-verify TapeOut CPU #410 proxy, beacon, and implementation codehashes.
  try {
    await read(c.NativeExecutionPolicy, abi.NativeExecutionPolicy, 'checkRuntime')
  } catch {
    reject('TAPEOUT_RUNTIME_MISMATCH', 'NativeExecutionPolicy.checkRuntime() failed for TapeOut CPU #410')
  }

  const pairSet = new Set([getAddress(token0), getAddress(token1)])
  if (
    !eq(swapAdapter, c.SinglePoolSwapAdapter) ||
    !eq(executionPolicy, c.NativeExecutionPolicy) ||
    !pairSet.has(profile.tokens.WOKB.address) ||
    !pairSet.has(profile.tokens.USDC.address) ||
    !eq(adapterPool, profile.uniswapV3.pool) ||
    !eq(policyCpu, profile.tapeout.cpu) ||
    Number(policyCpuIndex) !== profile.tapeout.cpuIndex ||
    policyNetlistHash.toLowerCase() !== profile.tapeout.executionNetlistHash ||
    BigInt(policyCircuitId) !== profile.tapeout.executionCircuitId
  ) {
    reject('PROFILE_MISMATCH', 'On-chain bindings differ from pinned mainnet-pilot-196 manifest')
  }

  if (operatorAddress && eq(owner, operatorAddress)) {
    reject('OWNER_KEY_FORBIDDEN', 'Configured MCP operator cannot be the MainnetSentinelAccount owner')
  }

  return {
    owner: getAddress(owner),
    swapAdapter: getAddress(swapAdapter),
    executionPolicy: getAddress(executionPolicy),
    token0: getAddress(token0),
    token1: getAddress(token1),
    swapMaxAge: BigInt(swapMaxAge),
    circuitId: BigInt(policyCircuitId),
    cpu: getAddress(policyCpu),
    cpuIndex: Number(policyCpuIndex),
    netlistHash: policyNetlistHash.toLowerCase(),
    runtimeVerified: true,
  }
}

export async function readAccountSnapshot(client, profile, operatorAddress, blockNumber) {
  const c = profile.contracts
  const wokb = profile.tokens.WOKB.address
  const usdc = profile.tokens.USDC.address
  const read = (address, contractAbi, functionName, args = []) =>
    client.readContract({ address, abi: contractAbi, functionName, args, blockNumber })

  const [
    wokbBalance,
    usdcBalance,
    wokbAccountAllowance,
    usdcAccountAllowance,
    wokbAdapterAllowance,
    usdcAdapterAllowance,
    operatorEpoch,
    operatorCount,
    wokbGrant,
    usdcGrant,
  ] = await Promise.all([
    read(wokb, abi.ERC20, 'balanceOf', [c.MainnetSentinelAccount]),
    read(usdc, abi.ERC20, 'balanceOf', [c.MainnetSentinelAccount]),
    read(wokb, abi.ERC20, 'allowance', [c.MainnetSentinelAccount, c.SinglePoolSwapAdapter]),
    read(usdc, abi.ERC20, 'allowance', [c.MainnetSentinelAccount, c.SinglePoolSwapAdapter]),
    read(wokb, abi.ERC20, 'allowance', [c.SinglePoolSwapAdapter, profile.uniswapV3.router]),
    read(usdc, abi.ERC20, 'allowance', [c.SinglePoolSwapAdapter, profile.uniswapV3.router]),
    read(c.MainnetSentinelAccount, abi.MainnetSentinelAccount, 'operatorEpoch'),
    read(c.MainnetSentinelAccount, abi.MainnetSentinelAccount, 'operatorCount'),
    read(c.MainnetSentinelAccount, abi.MainnetSentinelAccount, 'grants', [operatorAddress, c.SinglePoolSwapAdapter, SWAP_OP, wokb]),
    read(c.MainnetSentinelAccount, abi.MainnetSentinelAccount, 'grants', [operatorAddress, c.SinglePoolSwapAdapter, SWAP_OP, usdc]),
  ])

  const formatGrant = (g) => ({
    maxPerCallRaw: BigInt(g[0]),
    remainingRaw: BigInt(g[1]),
    expiry: BigInt(g[2]),
  })

  return {
    balances: {
      WOKB: BigInt(wokbBalance),
      USDC: BigInt(usdcBalance),
    },
    allowances: {
      accountToAdapterWokb: BigInt(wokbAccountAllowance),
      accountToAdapterUsdc: BigInt(usdcAccountAllowance),
      adapterToRouterWokb: BigInt(wokbAdapterAllowance),
      adapterToRouterUsdc: BigInt(usdcAdapterAllowance),
    },
    operatorEpoch: BigInt(operatorEpoch),
    operatorCount: BigInt(operatorCount),
    grants: {
      WOKB: formatGrant(wokbGrant),
      USDC: formatGrant(usdcGrant),
    },
  }
}
