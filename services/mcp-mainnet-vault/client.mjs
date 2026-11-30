// On-chain reader, profile verifier, and restricted operator signer loader for services/mcp-mainnet-vault.
import { readFileSync, statSync } from 'node:fs'
import { createPublicClient, createWalletClient, defineChain, getAddress, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { abi, parseAddress, reject, SWAP_OP, VAULT_DEPOSIT_OP, VAULT_REDEEM_OP, VAULT_WITHDRAW_OP } from './policy.mjs'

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

export async function verifyOnChainVaultProfile(client, profile, operatorAddress, blockNumber) {
  const c = profile.contracts
  const read = (address, contractAbi, functionName, args = []) =>
    client.readContract({ address, abi: contractAbi, functionName, args, blockNumber })

  const [
    owner,
    swapAdapter,
    executionPolicy,
    vaultPolicy,
    vaultAdapter,
    vaultAddr,
    vaultAsset,
    policyCpu,
    policyCpuIndex,
    policyNetlistHash,
    policyCircuitId,
    policyGateCount,
    adapterVault,
    adapterAsset,
    adapterImpl,
  ] = await Promise.all([
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'owner'),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'swapAdapter'),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'executionPolicy'),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'vaultPolicy'),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'vaultAdapter'),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'vault'),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'vaultAsset'),
    read(c.NativeVaultPolicy, abi.NativeVaultPolicy, 'CPU'),
    read(c.NativeVaultPolicy, abi.NativeVaultPolicy, 'CPU_INDEX'),
    read(c.NativeVaultPolicy, abi.NativeVaultPolicy, 'NETLIST_HASH'),
    read(c.NativeVaultPolicy, abi.NativeVaultPolicy, 'circuitId'),
    read(c.NativeVaultPolicy, abi.NativeVaultPolicy, 'GATE_COUNT'),
    read(c.MainnetSparkVaultAdapter, abi.MainnetSparkVaultAdapter, 'vault'),
    read(c.MainnetSparkVaultAdapter, abi.MainnetSparkVaultAdapter, 'asset'),
    read(c.MainnetSparkVaultAdapter, abi.MainnetSparkVaultAdapter, 'implementation'),
  ])

  try {
    await read(c.NativeVaultPolicy, abi.NativeVaultPolicy, 'checkRuntime')
  } catch {
    reject('TAPEOUT_RUNTIME_MISMATCH', 'NativeVaultPolicy.checkRuntime() failed for TapeOut CPU #410')
  }

  try {
    await read(c.MainnetSparkVaultAdapter, abi.MainnetSparkVaultAdapter, 'checkIdentity')
  } catch {
    reject('VAULT_IDENTITY_MISMATCH', 'MainnetSparkVaultAdapter.checkIdentity() failed for Spark spUSDC')
  }

  if (
    !eq(swapAdapter, c.SinglePoolSwapAdapter) ||
    !eq(executionPolicy, c.NativeExecutionPolicy) ||
    !eq(vaultPolicy, c.NativeVaultPolicy) ||
    !eq(vaultAdapter, c.MainnetSparkVaultAdapter) ||
    !eq(vaultAddr, profile.sparkVault.address) ||
    !eq(vaultAsset, profile.tokens.USDC.address) ||
    !eq(adapterVault, profile.sparkVault.address) ||
    !eq(adapterAsset, profile.tokens.USDC.address) ||
    !eq(policyCpu, profile.tapeout.cpu) ||
    Number(policyCpuIndex) !== profile.tapeout.cpuIndex ||
    policyNetlistHash.toLowerCase() !== profile.tapeout.vaultNetlistHash ||
    BigInt(policyCircuitId) !== profile.tapeout.vaultCircuitId ||
    Number(policyGateCount) !== profile.tapeout.vaultGateCount
  ) {
    reject('PROFILE_MISMATCH', 'On-chain MainnetVaultAccount bindings differ from pinned manifest')
  }

  if (operatorAddress && eq(owner, operatorAddress)) {
    reject('OWNER_KEY_FORBIDDEN', 'Configured MCP operator cannot be the MainnetVaultAccount owner')
  }

  return {
    owner: getAddress(owner),
    vaultPolicy: getAddress(vaultPolicy),
    vaultAdapter: getAddress(vaultAdapter),
    swapAdapter: getAddress(swapAdapter),
    executionPolicy: getAddress(executionPolicy),
    sparkVault: getAddress(vaultAddr),
    sparkImplementation: getAddress(adapterImpl),
    vaultAsset: getAddress(vaultAsset),
    circuitId: BigInt(policyCircuitId),
    gateCount: Number(policyGateCount),
    cpu: getAddress(policyCpu),
    cpuIndex: Number(policyCpuIndex),
    netlistHash: policyNetlistHash.toLowerCase(),
    runtimeVerified: true,
    vaultIdentityVerified: true,
  }
}

export async function readVaultSnapshot(client, profile, operatorAddress, blockNumber) {
  const c = profile.contracts
  const usdc = profile.tokens.USDC.address
  const wokb = profile.tokens.WOKB.address
  const spark = profile.sparkVault.address
  const read = (address, contractAbi, functionName, args = []) =>
    client.readContract({ address, abi: contractAbi, functionName, args, blockNumber })

  const [
    usdcBal,
    wokbBal,
    sharesBal,
    position,
    usdcToVaultAllowance,
    wokbToSwapAllowance,
    operatorEpoch,
    operatorCount,
    maxVaultPos,
    minSharesPerAssetWad,
    gDeposit,
    gRedeem,
    gWithdraw,
    gSwapWokb,
    gSwapUsdc,
    opUsdc,
    opShares,
  ] = await Promise.all([
    read(usdc, abi.ERC20, 'balanceOf', [c.MainnetVaultAccount]),
    read(wokb, abi.ERC20, 'balanceOf', [c.MainnetVaultAccount]),
    read(spark, abi.ERC20, 'balanceOf', [c.MainnetVaultAccount]),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'vaultPosition'),
    read(usdc, abi.ERC20, 'allowance', [c.MainnetVaultAccount, spark]),
    read(wokb, abi.ERC20, 'allowance', [c.MainnetVaultAccount, c.SinglePoolSwapAdapter]),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'operatorEpoch'),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'operatorCount'),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'maxVaultPositionAssets'),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'minVaultSharesPerAssetWad'),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'grants', [operatorAddress, c.MainnetSparkVaultAdapter, VAULT_DEPOSIT_OP, usdc]),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'grants', [operatorAddress, c.MainnetSparkVaultAdapter, VAULT_REDEEM_OP, spark]),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'grants', [operatorAddress, c.MainnetSparkVaultAdapter, VAULT_WITHDRAW_OP, spark]),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'grants', [operatorAddress, c.SinglePoolSwapAdapter, SWAP_OP, wokb]),
    read(c.MainnetVaultAccount, abi.MainnetVaultAccount, 'grants', [operatorAddress, c.SinglePoolSwapAdapter, SWAP_OP, usdc]),
    read(usdc, abi.ERC20, 'balanceOf', [operatorAddress]),
    read(spark, abi.ERC20, 'balanceOf', [operatorAddress]),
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
      wokbRaw: wokbBal.toString(),
      spUsdcSharesRaw: sharesBal.toString(),
    },
    vaultPosition: {
      sharesRaw: position[0].toString(),
      claimAssetsRaw: position[1].toString(),
      liquidSharesRaw: position[2].toString(),
      liquidAssetsRaw: position[3].toString(),
    },
    allowances: {
      usdcToSparkVaultRaw: usdcToVaultAllowance.toString(),
      wokbToSwapAdapterRaw: wokbToSwapAllowance.toString(),
      allZero: usdcToVaultAllowance === 0n && wokbToSwapAllowance === 0n,
    },
    limits: {
      maxVaultPositionAssetsRaw: maxVaultPos.toString(),
      minVaultSharesPerAssetWad: minSharesPerAssetWad.toString(),
    },
    operatorEpoch: operatorEpoch.toString(),
    operatorCount: operatorCount.toString(),
    grants: {
      VAULT_DEPOSIT: fmtGrant(gDeposit),
      VAULT_REDEEM: fmtGrant(gRedeem),
      VAULT_WITHDRAW: fmtGrant(gWithdraw),
      SWAP_WOKB: fmtGrant(gSwapWokb),
      SWAP_USDC: fmtGrant(gSwapUsdc),
    },
    operatorBalances: {
      usdcRaw: opUsdc.toString(),
      spUsdcSharesRaw: opShares.toString(),
    },
  }
}
