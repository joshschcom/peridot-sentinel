// Full 9-step local Anvil X Layer 196 fork E2E test for all 7 Aave V3 USDC MCP tools.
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
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { createHandler } from '../server.mjs'

const REPO_ROOT = resolve(new URL('../../..', import.meta.url).pathname)
const PUBLIC_RPC = 'https://rpc.xlayer.tech'
const PORT = 19743

// Standard Anvil test key #1 (disposable local fork operator ONLY — never holds mainnet funds)
const FORK_OP_KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d'
const FORK_OP_ADDR = privateKeyToAccount(FORK_OP_KEY).address

const FOUNDER = getAddress('0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937')
const WOKB = getAddress('0xe538905cf8410324e03A5A23C1c177a474D59b2b')
const USDC = getAddress('0xB6CEceAB302E2E4948951eE7843FC24E92933061')
const UNI_ROUTER = getAddress('0x4f0C28f5926AFDA16bf2506D5D9e57Ea190f9bcA')
const CPU_410 = getAddress('0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5')

const AAVE_PROVIDER = getAddress('0xdFf435BCcf782f11187D3a4454d96702eD78e092')
const AAVE_DATA_PROVIDER = getAddress('0x6C505C31714f14e8af2A03633EB2Cdfb4959138F')
const AAVE_ATOKEN = getAddress('0x7Da9B238CBd6A227ff054704Ec5cF7e700f03414')

const loadArtifact = (p) => JSON.parse(readFileSync(resolve(REPO_ROOT, 'contracts/expansion/out', p), 'utf8'))

const erc20Abi = parseAbi([
  'function deposit() payable',
  'function approve(address,uint256) returns (bool)',
])
const routerAbi = parseAbi([
  'function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96)) payable returns (uint256)',
])

test('9-step live X Layer 196 fork E2E across all 7 Aave V3 USDC MCP tools', { timeout: 180_000 }, async () => {
  const upstream = createPublicClient({ transport: http(PUBLIC_RPC, { retryCount: 2, timeout: 60_000 }) })
  const latest = await upstream.getBlock({ blockTag: 'latest' })
  const pin = await upstream.getBlock({ blockNumber: latest.number - 10n })

  const forkUrl = `http://127.0.0.1:${PORT}`
  const busy = await fetch(forkUrl, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false)
  assert(!busy, `Port ${PORT} already in use`)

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
  const tmpDir = mkdtempSync(join(tmpdir(), 'mcp-aave-e2e-'))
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

    // Step 1: Fabricate AAVE_LENDING_POLICY_V1 (#6, 58 NAND) & deploy P2 contracts on fresh 196 fork
    const proposal = JSON.parse(readFileSync(resolve(REPO_ROOT, 'evidence/release-20261130/contracts/tapeout-aave-circuit-proposal-196.json'), 'utf8'))
    await sendTx(FOUNDER, { to: CPU_410, data: proposal.unsignedTransaction.data, value: BigInt(proposal.unsignedTransaction.value) })

    const baseManifest = JSON.parse(readFileSync(resolve(REPO_ROOT, 'packages/chain-config/expansion/deployments/mainnet-aave-196.json'), 'utf8'))
    const poolImpl = getAddress(baseManifest.pinnedDependencies.aaveV3.poolImplementation)

    const artPol = loadArtifact('NativeAavePolicy.sol/NativeAavePolicy.json')
    const artAdp = loadArtifact('MainnetAaveV3Adapter.sol/MainnetAaveV3Adapter.json')
    const artAcc = loadArtifact('MainnetAaveAccount.sol/MainnetAaveAccount.json')

    const rPol = await sendTx(funder, { data: encodeDeployData({ abi: artPol.abi, bytecode: artPol.bytecode.object, args: [6n] }) })
    const rAdp = await sendTx(funder, {
      data: encodeDeployData({ abi: artAdp.abi, bytecode: artAdp.bytecode.object, args: [AAVE_PROVIDER, AAVE_DATA_PROVIDER, USDC, poolImpl] }),
    })
    const rAcc = await sendTx(funder, {
      data: encodeDeployData({ abi: artAcc.abi, bytecode: artAcc.bytecode.object, args: [FOUNDER, rAdp.contractAddress, rPol.contractAddress] }),
    })
    const acctAddr = getAddress(rAcc.contractAddress)
    const adpAddr = getAddress(rAdp.contractAddress)
    const polAddr = getAddress(rPol.contractAddress)

    // Acquire real USDC (>= 2.00 USDC) via Uniswap V3 and fund MainnetAaveAccount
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

    // Founder sets cap (1.20 USDC so supply-limit-exceeded can also be proved!) and grants FORK_OP_ADDR
    const deadline = pin.timestamp + 86_400n
    await sendTx(FOUNDER, {
      to: acctAddr,
      data: encodeFunctionData({ abi: artAcc.abi, functionName: 'setSupplyLimit', args: [1_200_000n] }),
    })
    await sendTx(FOUNDER, {
      to: acctAddr,
      data: encodeFunctionData({ abi: artAcc.abi, functionName: 'setGrant', args: [FORK_OP_ADDR, adpAddr, 9, USDC, 1_500_000n, 2_000_000n, deadline] }),
    })
    await sendTx(FOUNDER, {
      to: acctAddr,
      data: encodeFunctionData({ abi: artAcc.abi, functionName: 'setGrant', args: [FORK_OP_ADDR, adpAddr, 10, AAVE_ATOKEN, 1_500_000n, 2_000_000n, deadline] }),
    })

    // Build fork manifest override
    baseManifest.status = 'deployed'
    baseManifest.writesEnabled = true
    baseManifest.pinnedDependencies.tapeout.aaveCircuitId = '6'
    baseManifest.contracts = {
      NativeAavePolicy: polAddr,
      MainnetAaveV3Adapter: adpAddr,
      MainnetAaveAccount: acctAddr,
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

    // Step 2: aave_read_portfolio
    const port1 = await callTool('aave_read_portfolio')
    assert(BigInt(port1.balances.usdcRaw) >= 2_000_000n)
    assert.equal(port1.balances.aTokenRaw, '0')
    assert.equal(port1.allowances.allZero, true)

    // Step 3: aave_read_reserve
    const resInfo = await callTool('aave_read_reserve')
    assert.equal(resInfo.aaveV3Reserve.identityVerified, true)
    assert.equal(resInfo.aaveV3Reserve.active, true)
    assert.equal(resInfo.aaveV3Reserve.paused, false)
    assert.equal(resInfo.aaveV3Reserve.borrowingEnabledOnAccount, false)
    assert(BigInt(resInfo.aaveV3Reserve.availableLiquidityRaw) > 1_000_000_000_000n)
    assert.equal(resInfo.tapeoutAavePolicy.circuitId, '6')
    assert.equal(resInfo.tapeoutAavePolicy.gateCount, 58)
    assert.equal(resInfo.tapeoutAavePolicy.runtimeVerified, true)

    // Step 4: aave_read_grants
    const grants1 = await callTool('aave_read_grants')
    assert.equal(grants1.grants.AAVE_SUPPLY.active, true)
    assert.equal(grants1.grants.AAVE_SUPPLY.maxPerCallRaw, '1500000')
    assert.equal(grants1.grants.AAVE_WITHDRAW.active, true)
    assert.equal(grants1.limits.maxSupplyAssetsRaw, '1200000')

    // Step 5: aave_simulate + aave_execute (supply 1.00 USDC -> aXlrUSDC) + single-use replay rejection
    const simSup = await callTool('aave_simulate', {
      action: 'supply',
      amountRaw: '1000000',
      minOutRaw: '999998',
    })
    assert.equal(simSup.simulationPassed, true)
    assert.equal(simSup.aaveCircuitId, '6')
    const execSup = await callTool('aave_execute', { proposalId: simSup.proposalId })
    assert.equal(execSup.status, 'success')
    assert.equal(execSup.aaveSettled.operation, 9)
    assert.equal(execSup.zeroLeftoverAllowances, true)

    const replay = await handler.handle('aave_execute', { proposalId: simSup.proposalId })
    assert.equal(replay.isError, true)
    assert.equal(replay.structuredContent.error.code, 'PROPOSAL_ALREADY_USED')

    // Step 6: aave_receipt (supply)
    const recSup = await callTool('aave_receipt', { proposalId: simSup.proposalId })
    assert.equal(recSup.status, 'success')
    assert.equal(recSup.grants.AAVE_SUPPLY.remainingRaw, '1000000')
    assert.equal(recSup.allowances.allZero, true)
    assert(BigInt(recSup.balances.aTokenRaw) >= 999_998n)

    // Step 7: aave_simulate + aave_execute + aave_receipt (withdraw 0.40 USDC from Aave V3)
    const simWdr = await callTool('aave_simulate', {
      action: 'withdraw',
      amountRaw: '400000',
      minOutRaw: '399998',
    })
    const execWdr = await callTool('aave_execute', { proposalId: simWdr.proposalId })
    assert.equal(execWdr.status, 'success')
    assert.equal(execWdr.aaveSettled.operation, 10)
    assert.equal(execWdr.zeroLeftoverAllowances, true)
    const recWdr = await callTool('aave_receipt', { proposalId: simWdr.proposalId })
    assert.equal(recWdr.status, 'success')
    assert.equal(recWdr.grants.AAVE_WITHDRAW.remainingRaw, '1600000')

    // Step 8: aave_test_unauthorized (all 4 scenarios, including live mined CPU #410 circuit #6 rejection!)
    const rejLoss = await callTool('aave_test_unauthorized', { scenario: 'policy-loss-supply', execute: true })
    assert.equal(rejLoss.status, 'reverted')
    assert.equal(rejLoss.simulatedRevert, 'AavePolicyDenied')
    assert.equal(rejLoss.matchedExpected, true)
    assert.equal(rejLoss.stateUnchanged, true)

    const rejBudget = await callTool('aave_test_unauthorized', { scenario: 'excess-budget-supply', execute: true })
    assert.equal(rejBudget.status, 'reverted')
    assert.equal(rejBudget.simulatedRevert, 'BudgetExceeded')
    assert.equal(rejBudget.matchedExpected, true)
    assert.equal(rejBudget.stateUnchanged, true)

    const rejCap = await callTool('aave_test_unauthorized', { scenario: 'supply-limit-exceeded', execute: true })
    assert.equal(rejCap.status, 'reverted')
    assert.equal(rejCap.simulatedRevert, 'SupplyLimitExceeded')
    assert.equal(rejCap.matchedExpected, true)
    assert.equal(rejCap.stateUnchanged, true)

    const rejOwner = await callTool('aave_test_unauthorized', { scenario: 'owner-withdraw', execute: false })
    assert.equal(rejOwner.simulatedRevert, 'OwnerOnly')
    assert.equal(rejOwner.matchedExpected, true)

    // Step 9: Final portfolio reconciliation
    const portFinal = await callTool('aave_read_portfolio')
    assert.equal(portFinal.allowances.allZero, true)
    assert(BigInt(portFinal.balances.aTokenRaw) >= 599_995n)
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
