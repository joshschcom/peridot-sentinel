// Full 8-step local Anvil fork E2E test for services/mcp-mainnet against real X Layer 196 state.
// ZERO mainnet transactions are ever sent: Anvil runs strictly on 127.0.0.1:19718 (chainId 31337).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import {
  createPublicClient,
  createWalletClient,
  encodeDeployData,
  encodeFunctionData,
  getAddress,
  http,
  keccak256,
  parseAbi,
  toHex,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { Client, StdioClientTransport } from '../../mcp/runtime/protocol.mjs'
import { createHandler } from '../server.mjs'
import { openMainnetBridge } from '../host.mjs'

const REPO_ROOT = resolve(new URL('../../..', import.meta.url).pathname)
const PUBLIC_RPC = 'https://rpc.xlayer.tech'
const FORK_PORT = 19718
const FORK_URL = `http://127.0.0.1:${FORK_PORT}`

// Standard Anvil default deterministic test keys (local fork only, NEVER real wallets).
// Use accounts #2 and #3 because accounts #0/#1 carry EIP-7702 delegation code on X Layer 196.
const ANVIL_OWNER_KEY = '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a' // account #2 (0x3C44...93BC)
const ANVIL_OPERATOR_KEY = '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6' // account #3 (0x90F7...b906)

const basePilot = JSON.parse(
  readFileSync(resolve(REPO_ROOT, 'packages/chain-config/expansion/deployments/mainnet-pilot-196.json'), 'utf8'),
)
const executionFixture = JSON.parse(
  readFileSync(resolve(REPO_ROOT, 'contracts/expansion/policy/execution.json'), 'utf8'),
)
const loadArtifact = (rel) =>
  JSON.parse(readFileSync(resolve(REPO_ROOT, 'contracts/expansion/out', rel), 'utf8'))

const sponsorAbi = parseAbi([
  'function mint(uint256 id, uint256 amount) payable',
  'function mintPrice() view returns (uint256)',
  'function protocolFee() view returns (uint256)',
  'function TAPEOUT_FEE() view returns (uint256)',
  'function tapeout(bytes netlist, uint32 nIn, uint32 nOut) payable',
  'function nextId() view returns (uint256)',
  'function netlist(uint256 id) view returns (bytes)',
])
const erc20Abi = parseAbi([
  'function deposit() payable',
  'function transfer(address to, uint256 amount) returns (bool)',
])

test('8-step mainnet MCP end-to-end flow on local Anvil fork of X Layer 196 (zero mainnet txs)', { timeout: 180_000 }, async (t) => {
  const upstream = createPublicClient({ transport: http(PUBLIC_RPC, { retryCount: 2, timeout: 30_000 }), cacheTime: 0 })
  assert.equal(await upstream.getChainId(), 196)
  const pinBlock = await upstream.getBlock({ blockTag: 'latest' })

  const anvil = spawn(
    'anvil',
    [
      '--host', '127.0.0.1',
      '--port', String(FORK_PORT),
      '--chain-id', '31337',
      '--fork-url', PUBLIC_RPC,
      '--fork-block-number', String(pinBlock.number),
      '--no-storage-caching',
      '--silent',
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  )
  t.after(async () => {
    anvil.kill('SIGTERM')
    await Promise.race([once(anvil, 'exit'), delay(2000)])
  })

  const node = createPublicClient({ transport: http(FORK_URL, { retryCount: 0, timeout: 60_000 }), cacheTime: 0 })
  let ready = false
  for (let i = 0; i < 100 && !ready; i++) {
    try {
      await node.request({ method: 'anvil_metadata' })
      ready = true
    } catch {
      await delay(200)
    }
  }
  assert.equal(ready, true, 'Anvil fork failed to start')

  const ownerAccount = privateKeyToAccount(ANVIL_OWNER_KEY)
  const operatorAccount = privateKeyToAccount(ANVIL_OPERATOR_KEY)
  const ownerWallet = createWalletClient({ account: ownerAccount, transport: http(FORK_URL, { retryCount: 0, timeout: 60_000 }) })

  let stepCount = 0n
  const sendAsOwner = async (req) => {
    stepCount += 1n
    await node.request({ method: 'evm_setNextBlockTimestamp', params: [toHex(pinBlock.timestamp + stepCount)] })
    const hash = await ownerWallet.sendTransaction({ account: ownerAccount, chain: null, gas: 15_000_000n, ...req })
    const receipt = await node.waitForTransactionReceipt({ hash, timeout: 60_000 })
    assert.equal(receipt.status, 'success', `Setup tx reverted: ${hash}`)
    return receipt
  }
  const deploy = async (rel, args) => {
    const { abi, bytecode } = loadArtifact(rel)
    const data = encodeDeployData({ abi, bytecode: bytecode.object, args })
    const receipt = await sendAsOwner({ data })
    return { address: getAddress(receipt.contractAddress), abi }
  }

  const deps = basePilot.pinnedDependencies
  const cpu = getAddress(deps.tapeout.cpu)
  const components = getAddress(deps.tapeout.components)
  const wokb = getAddress(deps.tokens.WOKB.address)
  const usdc = getAddress(deps.tokens.USDC.address)

  // Fabricate EXECUTION circuit on real forked TapeOut CPU #410
  const gates = BigInt(executionFixture.gateCount)
  const [mintPrice, protocolFee, tapeoutFee] = await Promise.all([
    node.readContract({ address: components, abi: sponsorAbi, functionName: 'mintPrice' }),
    node.readContract({ address: components, abi: sponsorAbi, functionName: 'protocolFee' }),
    node.readContract({ address: cpu, abi: sponsorAbi, functionName: 'TAPEOUT_FEE' }),
  ])
  await sendAsOwner({
    to: components,
    data: encodeFunctionData({ abi: sponsorAbi, functionName: 'mint', args: [0n, gates] }),
    value: mintPrice * gates + protocolFee,
  })
  await sendAsOwner({
    to: cpu,
    data: encodeFunctionData({ abi: sponsorAbi, functionName: 'tapeout', args: [executionFixture.netlist, 20, 1] }),
    value: tapeoutFee,
  })
  const executionCircuitId = await node.readContract({ address: cpu, abi: sponsorAbi, functionName: 'nextId' })
  assert.equal(
    keccak256(await node.readContract({ address: cpu, abi: sponsorAbi, functionName: 'netlist', args: [executionCircuitId] })),
    executionFixture.netlistHash,
  )

  // Deploy the 4-contract mainnet pilot stack on the local fork
  const quoteSource = await deploy('ChainlinkSwapQuoteSource.sol/ChainlinkSwapQuoteSource.json', [
    usdc, wokb, deps.chainlink.usdcUsdFeed, deps.chainlink.okbUsdFeed, deps.chainlink.sequencerUptimeFeed,
  ])
  const swapAdapter = await deploy('SinglePoolSwapAdapter.sol/SinglePoolSwapAdapter.json', [
    deps.uniswapV3.router, deps.uniswapV3.factory, usdc, wokb, quoteSource.address, 86_400n, 500,
  ])
  const executionPolicy = await deploy('NativeExecutionPolicy.sol/NativeExecutionPolicy.json', [executionCircuitId])
  const account = await deploy('MainnetSentinelAccount.sol/MainnetSentinelAccount.json', [
    ownerAccount.address, swapAdapter.address, executionPolicy.address,
  ])

  // Fund account with 0.20 WOKB and grant bounded swap authority (0.05 WOKB/call, 0.10 WOKB cumulative)
  const initialWokb = 200_000_000_000_000_000n
  const perCall = 50_000_000_000_000_000n
  const cumulative = 100_000_000_000_000_000n
  const grantExpiry = pinBlock.timestamp + 3600n

  await sendAsOwner({ to: wokb, data: encodeFunctionData({ abi: erc20Abi, functionName: 'deposit' }), value: initialWokb })
  await sendAsOwner({ to: wokb, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [account.address, initialWokb] }) })
  await sendAsOwner({
    to: account.address,
    data: encodeFunctionData({
      abi: account.abi,
      functionName: 'setGrant',
      args: [operatorAccount.address, swapAdapter.address, 5, wokb, perCall, cumulative, grantExpiry],
    }),
  })

  const forkManifest = {
    ...structuredClone(basePilot),
    status: 'deployed',
    pinnedDependencies: {
      ...structuredClone(basePilot.pinnedDependencies),
      tapeout: {
        ...structuredClone(basePilot.pinnedDependencies.tapeout),
        executionCircuitId: executionCircuitId.toString(),
      },
    },
    contracts: {
      ChainlinkSwapQuoteSource: quoteSource.address,
      SinglePoolSwapAdapter: swapAdapter.address,
      NativeExecutionPolicy: executionPolicy.address,
      MainnetSentinelAccount: account.address,
    },
  }

  const tmpDir = mkdtempSync(join(tmpdir(), 'mcp-mainnet-e2e-'))
  t.after(() => rmSync(tmpDir, { recursive: true, force: true }))
  const manifestPath = join(tmpDir, 'fork-manifest.json')
  writeFileSync(manifestPath, JSON.stringify(forkManifest, null, 2))
  const storePath = join(tmpDir, 'proposals.sqlite')

  const sharedEnv = {
    MAINNET_OPERATOR_KEY: ANVIL_OPERATOR_KEY,
    MAINNET_MCP_EXECUTE: '1',
    MAINNET_MCP_ALLOW_MINED_REJECTION: '1',
    // Anvil adds a synthetic 1 gwei priority tip on top of baseFee (~0.02 gwei -> ~1.02 gwei)
    MAINNET_MCP_MAX_GAS_PRICE_WEI: '2000000000',
  }

  const { handle, close } = createHandler({
    forkRpc: FORK_URL,
    manifestPath,
    storePath,
    env: sharedEnv,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          schema: 'peridot.okx-quote/v1',
          status: 'ok',
          reason: null,
          chainId: 196,
          tokenIn: wokb.toLowerCase(),
          amountIn: perCall.toString(),
          tokenOut: usdc.toLowerCase(),
          amountOut: '4225000',
          observedAt: new Date().toISOString(),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
  })
  t.after(() => close())

  // Step 1: mainnet_read_account
  const r1 = await handle('mainnet_read_account', {})
  assert.equal(r1.isError, undefined, JSON.stringify(r1))
  const acct = r1.structuredContent.result
  assert.equal(acct.mode, 'fork-rehearsal')
  assert.equal(acct.owner, ownerAccount.address)
  assert.equal(acct.operator, operatorAccount.address)
  assert.equal(acct.tapeout.cpuIndex, 410)
  assert.equal(acct.tapeout.runtimeVerified, true)
  assert.equal(acct.tapeout.circuitId, executionCircuitId.toString())
  assert.equal(acct.tokens.WOKB.balanceRaw, initialWokb.toString())
  assert.equal(acct.tokens.USDC.balanceRaw, '0')

  // Step 2: mainnet_read_grant
  const r2 = await handle('mainnet_read_grant', { tokenIn: 'WOKB' })
  assert.equal(r2.isError, undefined)
  const grant = r2.structuredContent.result
  assert.equal(grant.active, true)
  assert.equal(grant.maxPerCallRaw, perCall.toString())
  assert.equal(grant.remainingRaw, cumulative.toString())
  assert.equal(grant.epoch, '0')

  // Step 3: mainnet_okx_quote
  const r3 = await handle('mainnet_okx_quote', { from: 'WOKB', amountInRaw: perCall.toString() })
  assert.equal(r3.isError, undefined)
  assert.equal(r3.structuredContent.result.status, 'ok')
  assert.equal(r3.structuredContent.result.via, 'vercel-readonly-route')
  assert.equal(r3.structuredContent.result.amountOutRaw, '4225000')

  // Step 4: mainnet_simulate_swap (compute 95 bps below Chainlink expectedOut)
  const [expectedOut] = await node.readContract({
    address: swapAdapter.address,
    abi: swapAdapter.abi,
    functionName: 'executionQuote',
    args: [wokb, perCall],
  })
  const minOut95Bps = (expectedOut * 9905n) / 10_000n
  const r4 = await handle('mainnet_simulate_swap', {
    tokenIn: 'WOKB',
    amountInRaw: perCall.toString(),
    minOutRaw: minOut95Bps.toString(),
    deadlineSeconds: 300,
  })
  assert.equal(r4.isError, undefined, JSON.stringify(r4))
  const proposal = r4.structuredContent.result
  assert.equal(proposal.status, 'proposed')
  assert(proposal.chainlinkQuote.slippageBps <= 100)
  assert(BigInt(proposal.simulation.simulatedAmountOutRaw) >= minOut95Bps)

  // Step 5: mainnet_execute_swap (advance fork timestamp cleanly and execute via operator key ONLY)
  stepCount += 1n
  await node.request({ method: 'evm_setNextBlockTimestamp', params: [toHex(pinBlock.timestamp + stepCount)] })
  const r5 = await handle('mainnet_execute_swap', { proposalId: proposal.proposalId })
  assert.equal(r5.isError, undefined, JSON.stringify(r5))
  const execResult = r5.structuredContent.result
  assert.equal(execResult.status, 'confirmed-swap')

  // Step 6: mainnet_receipt
  const r6 = await handle('mainnet_receipt', { proposalId: proposal.proposalId })
  assert.equal(r6.isError, undefined)
  const rec = r6.structuredContent.result
  assert.equal(rec.status, 'confirmed-swap')
  assert.equal(rec.zeroLeftoverAllowances, true)
  assert.equal(rec.deltas.matchesEvent, true)
  assert.equal(rec.deltas.inputSpentRaw, perCall.toString())
  assert.equal(rec.deltas.grantChargedRaw, perCall.toString())
  assert(BigInt(rec.deltas.outputReceivedRaw) >= minOut95Bps)
  assert.equal(rec.after.balances.WOKB, (initialWokb - perCall).toString())
  assert.equal(rec.after.grants.WOKB.remainingRaw, (cumulative - perCall).toString())

  // Step 7: mainnet_test_unauthorized (simulated excess-budget, simulated owner-withdraw, AND mined policy-slippage on CPU #410)
  const r7a = await handle('mainnet_test_unauthorized', { scenario: 'excess-budget', execute: false })
  assert.equal(r7a.isError, undefined, JSON.stringify(r7a))
  assert.equal(r7a.structuredContent.result.status, 'simulated-rejection')
  assert.equal(r7a.structuredContent.result.decodedError, 'BudgetExceeded')
  assert.equal(r7a.structuredContent.result.unchangedState, true)

  const r7b = await handle('mainnet_test_unauthorized', { scenario: 'owner-withdraw', execute: false })
  assert.equal(r7b.isError, undefined, JSON.stringify(r7b))
  assert.equal(r7b.structuredContent.result.status, 'simulated-rejection')
  assert.equal(r7b.structuredContent.result.decodedError, 'OwnerOnly')
  assert.equal(r7b.structuredContent.result.unchangedState, true)

  stepCount += 1n
  await node.request({ method: 'evm_setNextBlockTimestamp', params: [toHex(pinBlock.timestamp + stepCount)] })
  const r7c = await handle('mainnet_test_unauthorized', { scenario: 'policy-slippage', execute: true })
  assert.equal(r7c.isError, undefined, JSON.stringify(r7c))
  const neg = r7c.structuredContent.result
  assert.equal(neg.status, 'mined-revert')
  assert.equal(neg.decodedError, 'ExecutionPolicyDenied')

  // Step 8: Confirm unchanged state on mined rejection + verify real MCP stdio bridge tool discovery
  assert.equal(neg.preservedState, true)
  assert.deepEqual(neg.before, neg.after)

  // Verify stdio MCP tool catalog over isolated Unix socket bridge
  mkdirSync(resolve(REPO_ROOT, 'services/mcp-mainnet/.state'), { recursive: true, mode: 0o700 })
  const sockDir = mkdtempSync(resolve(REPO_ROOT, 'services/mcp-mainnet/.state/host-'))
  t.after(() => rmSync(sockDir, { recursive: true, force: true }))
  const sockPath = join(sockDir, 'm.sock')
  const stopBridge = await openMainnetBridge(
    sockPath,
    {
      PATH: process.env.PATH,
      MAINNET_MCP_FORK_RPC: FORK_URL,
      MAINNET_MCP_MANIFEST: manifestPath,
      MAINNET_OPERATOR_ADDRESS: operatorAccount.address,
    },
    ['--fork-rpc', FORK_URL, '--manifest', manifestPath, '--operator', operatorAccount.address, '--store-path', storePath],
  )
  t.after(() => stopBridge())

  const client = new Client({ name: 'mcp-mainnet-e2e-client', version: '1.0.0' }, { capabilities: {} })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve(REPO_ROOT, 'services/mcp-mainnet/bridge.mjs')],
    cwd: REPO_ROOT,
    env: { PATH: process.env.PATH, SENTINEL_MAINNET_MCP_SOCKET: sockPath },
  })
  await client.connect(transport)
  try {
    const listed = await client.listTools()
    assert.equal(listed.tools.length, 7)
    const callRes = await client.callTool({ name: 'mainnet_read_grant', arguments: { tokenIn: 'WOKB' } })
    assert.equal(callRes.isError, undefined)
    const parsed = JSON.parse(callRes.content[0].text)
    assert.equal(parsed.remainingRaw, (cumulative - perCall).toString())
  } finally {
    await client.close()
  }
})
