// Full 10-step local Anvil X Layer 196 fork E2E test for all 8 Spark ERC-4626 MCP tools.
// ZERO mainnet transactions; runs strictly on a disposable loopback Anvil fork.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import {
  createPublicClient,
  createWalletClient,
  encodeDeployData,
  encodeFunctionData,
  getAddress,
  http,
  parseAbi,
  toHex,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { createHandler } from '../server.mjs'

const REPO_ROOT = resolve(new URL('../../..', import.meta.url).pathname)
const PUBLIC_RPC = 'https://rpc.xlayer.tech'
const PORT = 19735

// Standard Anvil test key #1 (disposable local fork operator ONLY — never holds mainnet funds)
const FORK_OP_KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d'
const FORK_OP_ADDR = privateKeyToAccount(FORK_OP_KEY).address

const FOUNDER = getAddress('0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937')
const LIVE_SWAP_ADAPTER = getAddress('0xEccBcD919d9A229CFb69D0a06696A2FAc7D9fC66')
const LIVE_EXEC_POLICY = getAddress('0x5d27B559D483b56D674929958015c1A8D24eFb48')
const WOKB = getAddress('0xe538905cf8410324e03A5A23C1c177a474D59b2b')
const USDC = getAddress('0xB6CEceAB302E2E4948951eE7843FC24E92933061')
const SP_USDC = getAddress('0xf90E63079D97a0A1f479b2b168457F420CAFf6ba')
const UNI_ROUTER = getAddress('0x4f0C28f5926AFDA16bf2506D5D9e57Ea190f9bcA')
const CPU_410 = getAddress('0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5')

const loadArtifact = (p) => JSON.parse(readFileSync(resolve(REPO_ROOT, 'contracts/expansion/out', p), 'utf8'))

const erc20Abi = parseAbi([
  'function deposit() payable',
  'function approve(address,uint256) returns (bool)',
  'function transfer(address,uint256) returns (bool)',
])
const routerAbi = parseAbi([
  'function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96)) payable returns (uint256)',
])

test('10-step live X Layer 196 fork E2E across all 8 Spark ERC-4626 MCP tools', { timeout: 180_000 }, async () => {
  const upstream = createPublicClient({ transport: http(PUBLIC_RPC, { retryCount: 2, timeout: 60_000 }) })
  const latest = await upstream.getBlock({ blockTag: 'latest' })
  const pin = await upstream.getBlock({ blockNumber: latest.number - 10n })

  const forkUrl = `http://127.0.0.1:${PORT}`
  const anvil = spawn(
    'anvil',
    [
      '--host', '127.0.0.1',
      '--port', String(PORT),
      '--chain-id', '31337',
      '--fork-url', PUBLIC_RPC,
      '--fork-block-number', String(pin.number),
      '--no-storage-caching',
      '--silent',
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  )
  const exited = once(anvil, 'exit')
  const tmpDir = mkdtempSync(join(tmpdir(), 'mcp-vault-e2e-'))
  let handler

  try {
    const node = createPublicClient({ transport: http(forkUrl, { retryCount: 0, timeout: 90_000 }), cacheTime: 0 })
    const wallet = createWalletClient({ transport: http(forkUrl, { retryCount: 0, timeout: 90_000 }) })
    for (let i = 0; i < 100; i++) {
      try {
        await node.request({ method: 'anvil_nodeInfo' })
        break
      } catch {
        await delay(200)
      }
    }

    const [funder] = await wallet.getAddresses()
    await node.request({ method: 'anvil_impersonateAccount', params: [FOUNDER] })

    const sendTx = async (actor, req) => {
      const hash = await wallet.sendTransaction({ account: actor, chain: null, gas: 6_000_000n, ...req })
      const r = await node.waitForTransactionReceipt({ hash })
      assert.equal(r.status, 'success', `setup tx reverted: ${hash}`)
      return r
    }

    // Step 1: Fabricate VAULT_POLICY_V1 (#5) & deploy P1 contracts on fresh 196 fork
    const proposal = JSON.parse(readFileSync(resolve(REPO_ROOT, 'evidence/release-20261130/contracts/tapeout-vault-circuit-proposal-196.json'), 'utf8'))
    await sendTx(FOUNDER, { to: CPU_410, data: proposal.unsignedTransaction.data, value: BigInt(proposal.unsignedTransaction.value) })

    const artPol = loadArtifact('NativeVaultPolicy.sol/NativeVaultPolicy.json')
    const artAdp = loadArtifact('MainnetSparkVaultAdapter.sol/MainnetSparkVaultAdapter.json')
    const artAcc = loadArtifact('MainnetVaultAccount.sol/MainnetVaultAccount.json')

    const rPol = await sendTx(funder, { data: encodeDeployData({ abi: artPol.abi, bytecode: artPol.bytecode.object, args: [5n] }) })
    const rAdp = await sendTx(funder, { data: encodeDeployData({ abi: artAdp.abi, bytecode: artAdp.bytecode.object, args: [SP_USDC, USDC] }) })
    const rAcc = await sendTx(funder, {
      data: encodeDeployData({
        abi: artAcc.abi,
        bytecode: artAcc.bytecode.object,
        args: [FOUNDER, LIVE_SWAP_ADAPTER, LIVE_EXEC_POLICY, rPol.contractAddress, rAdp.contractAddress],
      }),
    })
    const acctAddr = getAddress(rAcc.contractAddress)
    const adpAddr = getAddress(rAdp.contractAddress)
    const polAddr = getAddress(rPol.contractAddress)

    // Acquire 2.00 real USDC via Uniswap V3 and fund MainnetVaultAccount
    await sendTx(funder, { to: WOKB, data: encodeFunctionData({ abi: erc20Abi, functionName: 'deposit' }), value: 40_000_000_000_000_000n })
    await sendTx(funder, { to: WOKB, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [UNI_ROUTER, 40_000_000_000_000_000n] }) })
    await sendTx(funder, {
      to: UNI_ROUTER,
      data: encodeFunctionData({
        abi: routerAbi,
        functionName: 'exactInputSingle',
        args: [{ tokenIn: WOKB, tokenOut: USDC, fee: 500, recipient: acctAddr, amountIn: 40_000_000_000_000_000n, amountOutMinimum: 2_000_000n, sqrtPriceLimitX96: 0n }],
      }),
    })

    // Founder sets caps & grants FORK_OP_ADDR bounded VAULT_DEPOSIT (1.50/2.00 USDC) + VAULT_REDEEM (2.05M shares)
    const deadline = pin.timestamp + 86_400n
    await sendTx(FOUNDER, {
      to: acctAddr,
      data: encodeFunctionData({ abi: artAcc.abi, functionName: 'setVaultDepositLimits', args: [2_500_000n, 950_000_000_000_000_000n] }),
    })
    await sendTx(FOUNDER, {
      to: acctAddr,
      data: encodeFunctionData({ abi: artAcc.abi, functionName: 'setGrant', args: [FORK_OP_ADDR, adpAddr, 6, USDC, 1_500_000n, 2_000_000n, deadline] }),
    })
    await sendTx(FOUNDER, {
      to: acctAddr,
      data: encodeFunctionData({ abi: artAcc.abi, functionName: 'setGrant', args: [FORK_OP_ADDR, adpAddr, 7, SP_USDC, 2_050_000n, 2_050_000n, deadline] }),
    })

    // Build fork manifest override
    const baseManifest = JSON.parse(readFileSync(resolve(REPO_ROOT, 'packages/chain-config/expansion/deployments/mainnet-spark-vault-196.json'), 'utf8'))
    baseManifest.status = 'deployed'
    baseManifest.writesEnabled = true
    baseManifest.pinnedDependencies.tapeout.vaultCircuitId = '5'
    baseManifest.contracts = {
      NativeVaultPolicy: polAddr,
      MainnetSparkVaultAdapter: adpAddr,
      MainnetVaultAccount: acctAddr,
    }

    handler = createHandler({
      forkRpc: forkUrl,
      manifestOverride: baseManifest,
      operatorAddress: FORK_OP_ADDR,
      storePath: join(tmpDir, 'proposals.sqlite'),
      env: {
        MAINNET_OPERATOR_KEY: FORK_OP_KEY,
        MAINNET_MCP_EXECUTE: '1',
        MAINNET_MCP_ALLOW_MINED_REJECTION: '1',
        MAINNET_MCP_MAX_GAS_PRICE_WEI: '2000000000',
      },
    })

    const callTool = async (name, args = {}) => {
      const res = await handler.handle(name, args)
      assert(!res.isError, `${name} failed: ${res.content[0].text}`)
      return res.structuredContent.result
    }

    // Step 2: vault_read_portfolio
    const port1 = await callTool('vault_read_portfolio')
    assert(BigInt(port1.balances.usdcRaw) >= 2_000_000n)
    assert.equal(port1.balances.spUsdcSharesRaw, '0')
    assert.equal(port1.allowances.allZero, true)

    // Step 3: vault_read_spark
    const spark = await callTool('vault_read_spark')
    assert.equal(spark.sparkVault.identityVerified, true)
    assert.equal(spark.tapeoutVaultPolicy.circuitId, '5')
    assert.equal(spark.tapeoutVaultPolicy.gateCount, 66)
    assert.equal(spark.tapeoutVaultPolicy.runtimeVerified, true)

    // Step 4: vault_read_grants
    const grants1 = await callTool('vault_read_grants')
    assert.equal(grants1.grants.VAULT_DEPOSIT.active, true)
    assert.equal(grants1.grants.VAULT_DEPOSIT.maxPerCallRaw, '1500000')
    assert.equal(grants1.grants.VAULT_REDEEM.active, true)
    assert.equal(grants1.grants.SWAP_WOKB.active, false)

    // Step 5: vault_preview (deposit 1.00 USDC)
    const prevDep = await callTool('vault_preview', { action: 'deposit', amountRaw: '1000000' })
    assert(BigInt(prevDep.expectedOutRaw) > 900_000n)

    // Step 6: vault_simulate + vault_execute (deposit 1.00 USDC) + single-use replay rejection
    const simDep = await callTool('vault_simulate', {
      action: 'deposit',
      amountRaw: '1000000',
      minOutRaw: prevDep.suggestedConservativeMinOut50BpsRaw,
    })
    assert.equal(simDep.simulationPassed, true)
    const execDep = await callTool('vault_execute', { proposalId: simDep.proposalId })
    assert.equal(execDep.status, 'success')
    assert.equal(execDep.vaultSettled.operation, 6)
    assert.equal(execDep.zeroLeftoverAllowances, true)

    const replay = await handler.handle('vault_execute', { proposalId: simDep.proposalId })
    assert.equal(replay.isError, true)
    assert.equal(replay.structuredContent.error.code, 'PROPOSAL_ALREADY_USED')

    // Step 7: vault_receipt (deposit)
    const recDep = await callTool('vault_receipt', { proposalId: simDep.proposalId })
    assert.equal(recDep.status, 'success')
    assert.equal(recDep.grants.VAULT_DEPOSIT.remainingRaw, '1000000')
    assert.equal(recDep.allowances.allZero, true)

    // Step 8: vault_preview + vault_simulate + vault_execute + vault_receipt (redeem 0.50 spUSDC)
    const prevRed = await callTool('vault_preview', { action: 'redeem', amountRaw: '500000' })
    const simRed = await callTool('vault_simulate', {
      action: 'redeem',
      amountRaw: '500000',
      minOutRaw: prevRed.suggestedConservativeMinOut50BpsRaw,
    })
    const execRed = await callTool('vault_execute', { proposalId: simRed.proposalId })
    assert.equal(execRed.status, 'success')
    assert.equal(execRed.vaultSettled.operation, 7)
    assert.equal(execRed.zeroLeftoverAllowances, true)
    const recRed = await callTool('vault_receipt', { proposalId: simRed.proposalId })
    assert.equal(recRed.status, 'success')

    // Step 9: vault_test_unauthorized (all 4 scenarios, including live mined CPU #410 circuit #5 rejection!)
    const rejSlip = await callTool('vault_test_unauthorized', { scenario: 'policy-slippage-deposit', execute: true })
    assert.equal(rejSlip.status, 'reverted')
    assert.equal(rejSlip.simulatedRevert, 'VaultPolicyDenied')
    assert.equal(rejSlip.matchedExpected, true)
    assert.equal(rejSlip.stateUnchanged, true)

    const rejBudget = await callTool('vault_test_unauthorized', { scenario: 'excess-budget-deposit', execute: true })
    assert.equal(rejBudget.status, 'reverted')
    assert.equal(rejBudget.simulatedRevert, 'BudgetExceeded')
    assert.equal(rejBudget.matchedExpected, true)
    assert.equal(rejBudget.stateUnchanged, true)

    const rejSwap = await callTool('vault_test_unauthorized', { scenario: 'cross-op-swap', execute: true })
    assert.equal(rejSwap.status, 'reverted')
    assert.equal(rejSwap.simulatedRevert, 'OperatorNotAuthorized')
    assert.equal(rejSwap.matchedExpected, true)
    assert.equal(rejSwap.stateUnchanged, true)

    const rejOwner = await callTool('vault_test_unauthorized', { scenario: 'owner-withdraw', execute: false })
    assert.equal(rejOwner.simulatedRevert, 'OwnerOnly')
    assert.equal(rejOwner.matchedExpected, true)

    // Step 10: Final portfolio reconciliation
    const portFinal = await callTool('vault_read_portfolio')
    assert.equal(portFinal.allowances.allZero, true)
    assert(BigInt(portFinal.balances.spUsdcSharesRaw) > 0n)
  } finally {
    handler?.close()
    rmSync(tmpDir, { recursive: true, force: true })
    if (anvil.exitCode === null && anvil.signalCode === null) anvil.kill('SIGTERM')
    const t = setTimeout(() => anvil.kill('SIGKILL'), 5000)
    try {
      await exited
    } finally {
      clearTimeout(t)
    }
  }
})
