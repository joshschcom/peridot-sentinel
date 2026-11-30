// Bounded typed tool implementations for services/mcp-mainnet.
import {
  decodeErrorResult,
  decodeFunctionResult,
  formatUnits,
  getAddress,
  keccak256,
  parseEventLogs,
} from 'viem'
import { jsonSafe } from '../../packages/sentinel-sdk/index.mjs'
import {
  abi,
  campaignIdOf,
  computeSlippageBps,
  DEFAULT_MAX_FEE_WEI,
  DEFAULT_MAX_GAS_PRICE_WEI,
  defaultStorePath,
  encodeSwapCalldata,
  encodeWithdrawCalldata,
  loadProfile,
  MainnetProposalStore,
  parseAddress,
  parseBytes32,
  parseDeadlineSeconds,
  parseRawAmount,
  parseTokenSymbol,
  proposalIdOf,
  reject,
  SWAP_OP,
} from './policy.mjs'
import {
  createOperatorWallet,
  createRpcClient,
  loadOperatorSigner,
  readAccountSnapshot,
  resolveOperatorAddress,
  verifyOnChainProfile,
  verifyRpcChain,
} from './client.mjs'
import { fetchOkxQuote } from './okx-quote.mjs'

const eq = (a, b) => getAddress(a) === getAddress(b)
const COMBINED_ERROR_ABI = [
  ...abi.MainnetSentinelAccount.filter((item) => item.type === 'error'),
  ...abi.NativeExecutionPolicy.filter((item) => item.type === 'error'),
  ...abi.SinglePoolSwapAdapter.filter((item) => item.type === 'error'),
]

function extractRevertData(error) {
  for (let current = error; current; current = current.cause) {
    const raw = typeof current.data === 'string' ? current.data : current.raw ?? current.data?.data
    if (typeof raw === 'string' && /^0x[0-9a-f]{8,}$/i.test(raw)) return raw
  }
  return null
}

function decodeContractError(revertData) {
  if (!revertData) return null
  try {
    const decoded = decodeErrorResult({ abi: COMBINED_ERROR_ABI, data: revertData })
    return decoded.errorName
  } catch {
    return null
  }
}

function statePreservedComparison(before, after) {
  const b = jsonSafe(before)
  const a = jsonSafe(after)
  const fields = ['balances', 'allowances', 'operatorEpoch', 'operatorCount', 'grants']
  const preserved = Object.fromEntries(fields.map((f) => [f, JSON.stringify(b[f]) === JSON.stringify(a[f])]))
  return { preserved, preservedState: Object.values(preserved).every(Boolean) }
}

function assertGrantAllowsSwap(grant, amountIn, balance, nowTs) {
  if (grant.expiry === 0n) reject('OPERATOR_NOT_AUTHORIZED', 'Operator has no swap grant for this input asset')
  if (nowTs >= grant.expiry) reject('OPERATOR_EXPIRED', 'Operator swap grant has expired')
  if (amountIn > grant.maxPerCallRaw) reject('BUDGET_EXCEEDED', 'amountInRaw exceeds grant maxPerCall')
  if (amountIn > grant.remainingRaw) reject('BUDGET_EXCEEDED', 'amountInRaw exceeds remaining cumulative grant')
  if (amountIn > balance) reject('INSUFFICIENT_INPUT', 'amountInRaw exceeds MainnetSentinelAccount balance')
}

export function createMainnetContext(options = {}) {
  const env = options.env ?? process.env
  const storePath = options.storePath ?? defaultStorePath()
  let store = null
  const getStore = () => {
    store ??= new MainnetProposalStore(storePath)
    return store
  }

  async function init() {
    const profile = loadProfile({
      manifestPath: options.manifestPath,
      tapeoutPath: options.tapeoutPath,
      manifestOverride: options.manifestOverride,
      tapeoutOverride: options.tapeoutOverride,
      forkRpc: options.forkRpc,
      env,
    })
    const operator = resolveOperatorAddress({ operatorAddress: options.operatorAddress, env })
    const client = createRpcClient(profile)
    const chainId = await verifyRpcChain(client, profile)
    const block = await client.getBlock({ blockTag: 'latest' })
    const verified = await verifyOnChainProfile(client, profile, operator, block.number)
    return { profile, operator, client, chainId, block, verified }
  }

  async function mainnet_read_account() {
    const { profile, operator, client, chainId, block, verified } = await init()
    const snap = await readAccountSnapshot(client, profile, operator, block.number)
    return {
      mode: profile.mode,
      chainId,
      logicalChainId: profile.logicalChainId,
      blockNumber: block.number,
      blockHash: block.hash,
      blockTimestamp: block.timestamp,
      owner: verified.owner,
      operator,
      account: profile.contracts.MainnetSentinelAccount,
      swapAdapter: profile.contracts.SinglePoolSwapAdapter,
      executionPolicy: profile.contracts.NativeExecutionPolicy,
      quoteSource: profile.contracts.ChainlinkSwapQuoteSource,
      uniswapV3Pool: profile.uniswapV3.pool,
      tapeout: {
        cpu: verified.cpu,
        cpuIndex: verified.cpuIndex,
        circuitId: verified.circuitId,
        netlistHash: verified.netlistHash,
        runtimeVerified: verified.runtimeVerified,
        policyMaxSlippageBps: profile.chainlink.policyMaxSlippageBps,
        hardSlippageBps: profile.chainlink.hardSlippageBps,
      },
      tokens: {
        WOKB: {
          address: profile.tokens.WOKB.address,
          decimals: profile.tokens.WOKB.decimals,
          balanceRaw: snap.balances.WOKB,
          balanceFormatted: formatUnits(snap.balances.WOKB, profile.tokens.WOKB.decimals),
        },
        USDC: {
          address: profile.tokens.USDC.address,
          decimals: profile.tokens.USDC.decimals,
          balanceRaw: snap.balances.USDC,
          balanceFormatted: formatUnits(snap.balances.USDC, profile.tokens.USDC.decimals),
        },
      },
      allowances: snap.allowances,
      operatorEpoch: snap.operatorEpoch,
      operatorCount: snap.operatorCount,
    }
  }

  async function mainnet_read_grant(args = {}) {
    const { profile, operator, client, chainId, block, verified } = await init()
    const targetOperator = args.operator ? parseAddress(args.operator, 'operator') : operator
    const tokenSymbol = args.tokenIn ? parseTokenSymbol(args.tokenIn) : 'WOKB'
    const tokenInAddress = profile.tokens[tokenSymbol].address
    const [grantTuple, epoch] = await Promise.all([
      client.readContract({
        address: profile.contracts.MainnetSentinelAccount,
        abi: abi.MainnetSentinelAccount,
        functionName: 'grants',
        args: [targetOperator, profile.contracts.SinglePoolSwapAdapter, SWAP_OP, tokenInAddress],
        blockNumber: block.number,
      }),
      client.readContract({
        address: profile.contracts.MainnetSentinelAccount,
        abi: abi.MainnetSentinelAccount,
        functionName: 'operatorEpoch',
        blockNumber: block.number,
      }),
    ])
    const maxPerCallRaw = BigInt(grantTuple[0])
    const remainingRaw = BigInt(grantTuple[1])
    const expiry = BigInt(grantTuple[2])
    const active = expiry > block.timestamp && remainingRaw > 0n && maxPerCallRaw > 0n
    const secondsRemaining = expiry > block.timestamp ? expiry - block.timestamp : 0n
    return {
      mode: profile.mode,
      chainId,
      blockNumber: block.number,
      blockTimestamp: block.timestamp,
      account: profile.contracts.MainnetSentinelAccount,
      owner: verified.owner,
      operator: targetOperator,
      adapter: profile.contracts.SinglePoolSwapAdapter,
      operation: 'SWAP',
      operationCode: SWAP_OP,
      tokenIn: tokenSymbol,
      tokenInAddress,
      epoch: BigInt(epoch),
      active,
      maxPerCallRaw,
      remainingRaw,
      expiry,
      expiryIso: expiry > 0n ? new Date(Number(expiry) * 1000).toISOString() : null,
      secondsRemaining,
    }
  }

  async function mainnet_okx_quote(args) {
    const from = parseTokenSymbol(args.from)
    const amountInRaw = parseRawAmount(args.amountInRaw)
    return fetchOkxQuote({
      from,
      amountInRaw: amountInRaw.toString(),
      env,
      fetchImpl: options.fetchImpl ?? globalThis.fetch,
      vercelOrigin: options.vercelOrigin ?? env.MAINNET_MCP_VERCEL_ORIGIN,
      localQuoteFn: options.localQuoteFn,
    })
  }

  async function mainnet_simulate_swap(args) {
    const { profile, operator, client, chainId, block, verified } = await init()
    const tokenSymbol = parseTokenSymbol(args.tokenIn)
    const tokenOutSymbol = tokenSymbol === 'WOKB' ? 'USDC' : 'WOKB'
    const tokenInAddress = profile.tokens[tokenSymbol].address
    const tokenOutAddress = profile.tokens[tokenOutSymbol].address
    const amountIn = parseRawAmount(args.amountInRaw)
    const minOut = parseRawAmount(args.minOutRaw)
    const deadlineSeconds = parseDeadlineSeconds(args.deadlineSeconds)
    const deadline = block.timestamp + BigInt(deadlineSeconds)

    const snap = await readAccountSnapshot(client, profile, operator, block.number)
    const grant = snap.grants[tokenSymbol]
    assertGrantAllowsSwap(grant, amountIn, snap.balances[tokenSymbol], block.timestamp)

    const [expectedOut, floorOut, quoteTimestamp] = await client.readContract({
      address: profile.contracts.SinglePoolSwapAdapter,
      abi: abi.SinglePoolSwapAdapter,
      functionName: 'executionQuote',
      args: [tokenInAddress, amountIn],
      blockNumber: block.number,
    })
    const quoteAgeSeconds = block.timestamp >= quoteTimestamp ? block.timestamp - quoteTimestamp : 0n
    const slippageBps = computeSlippageBps(expectedOut, minOut)
    if (slippageBps > profile.chainlink.policyMaxSlippageBps) {
      reject(
        'SLIPPAGE_EXCEEDS_POLICY',
        `Requested minOut implies ${slippageBps} bps slippage, above TapeOut CPU #410 policy limit (${profile.chainlink.policyMaxSlippageBps} bps)`,
      )
    }
    if (minOut < floorOut) {
      reject('SLIPPAGE_BELOW_FLOOR', 'minOutRaw is below Chainlink adapter floorOut')
    }

    const calldata = encodeSwapCalldata(tokenInAddress, amountIn, minOut, deadline)
    let simulatedOut
    try {
      const res = await client.call({
        account: operator,
        to: profile.contracts.MainnetSentinelAccount,
        data: calldata,
        blockNumber: block.number,
      })
      simulatedOut = decodeFunctionResult({
        abi: abi.MainnetSentinelAccount,
        functionName: 'swapExactIn',
        data: res.data,
      })
    } catch (error) {
      const revertData = extractRevertData(error)
      const decoded = decodeContractError(revertData)
      reject('SIMULATION_REVERTED', decoded ? `On-chain eth_call reverted with ${decoded}()` : 'On-chain swap simulation reverted')
    }
    if (BigInt(simulatedOut) < minOut) {
      reject('SIMULATION_MISMATCH', 'Simulated swap output is below requested minOutRaw')
    }

    const proposalBody = jsonSafe({
      campaign: campaignIdOf(profile),
      mode: profile.mode,
      chainId,
      account: profile.contracts.MainnetSentinelAccount,
      owner: verified.owner,
      operator,
      swapAdapter: profile.contracts.SinglePoolSwapAdapter,
      executionPolicy: profile.contracts.NativeExecutionPolicy,
      executionCircuitId: verified.circuitId,
      tokenIn: tokenSymbol,
      tokenInAddress,
      tokenOut: tokenOutSymbol,
      tokenOutAddress,
      amountInRaw: amountIn,
      minOutRaw: minOut,
      deadline,
      valueWei: '0',
      calldata,
      chainlinkQuote: {
        expectedOutRaw: expectedOut,
        floorOutRaw: floorOut,
        quoteTimestamp,
        quoteAgeSeconds,
        slippageBps,
      },
      grantSnapshot: {
        epoch: snap.operatorEpoch,
        maxPerCallRaw: grant.maxPerCallRaw,
        remainingRaw: grant.remainingRaw,
        expiry: grant.expiry,
      },
      simulation: {
        status: 'simulated-success',
        method: 'eth_call',
        simulatedAmountOutRaw: simulatedOut,
        blockNumber: block.number,
        blockHash: block.hash,
      },
    })
    const proposalId = proposalIdOf(proposalBody)
    getStore().propose(proposalId, proposalBody)
    return { status: 'proposed', proposalId, ...proposalBody }
  }

  async function mainnet_execute_swap(args) {
    const proposalId = parseBytes32(args.proposalId, 'proposalId')
    if (env.MAINNET_MCP_EXECUTE !== '1') {
      reject('EXECUTION_DISABLED', 'Execution requires explicit MAINNET_MCP_EXECUTE=1 opt-in in server environment')
    }

    const { profile, operator, client, chainId, block, verified } = await init()
    const db = getStore()
    const row = db.get(proposalId)
    if (!row) reject('UNKNOWN_PROPOSAL', 'No locally simulated proposal matches this proposalId')
    const body = JSON.parse(row.body)

    if (
      proposalIdOf(body) !== proposalId ||
      body.campaign !== campaignIdOf(profile) ||
      !eq(body.account, profile.contracts.MainnetSentinelAccount) ||
      !eq(body.operator, operator) ||
      Number(body.chainId) !== chainId ||
      body.valueWei !== '0'
    ) {
      reject('PROPOSAL_MISMATCH', 'Proposal does not match current manifest, chain, or operator')
    }
    const expectedCalldata = encodeSwapCalldata(
      body.tokenInAddress,
      BigInt(body.amountInRaw),
      BigInt(body.minOutRaw),
      BigInt(body.deadline),
    )
    if (body.calldata !== expectedCalldata) {
      reject('PROPOSAL_MISMATCH', 'Proposal calldata integrity check failed')
    }
    if (row.hash) {
      return mainnet_receipt({ proposalId })
    }

    // Enforce restricted operator key ONLY — NEVER owner key.
    const signer = loadOperatorSigner({ expectedOperator: operator, ownerAddress: verified.owner, env })

    // Re-check live deadline, grant, balance, and eth_call simulation before signing.
    if (block.timestamp >= BigInt(body.deadline)) {
      reject('PROPOSAL_EXPIRED', 'Proposal deadline has passed; run mainnet_simulate_swap again')
    }
    const snap = await readAccountSnapshot(client, profile, operator, block.number)
    const grant = snap.grants[body.tokenIn]
    if (
      snap.operatorEpoch.toString() !== String(body.grantSnapshot.epoch) ||
      grant.remainingRaw.toString() !== String(body.grantSnapshot.remainingRaw) ||
      grant.expiry.toString() !== String(body.grantSnapshot.expiry)
    ) {
      reject('PROPOSAL_CHANGED', 'Operator grant changed since simulation; re-simulate')
    }
    assertGrantAllowsSwap(grant, BigInt(body.amountInRaw), snap.balances[body.tokenIn], block.timestamp)

    try {
      const sim = await client.call({
        account: operator,
        to: profile.contracts.MainnetSentinelAccount,
        data: body.calldata,
        blockNumber: block.number,
      })
      const out = decodeFunctionResult({
        abi: abi.MainnetSentinelAccount,
        functionName: 'swapExactIn',
        data: sim.data,
      })
      if (BigInt(out) < BigInt(body.minOutRaw)) {
        reject('SIMULATION_MISMATCH', 'Latest swap simulation fell below minOutRaw')
      }
    } catch (error) {
      if (error?.code) throw error
      const decoded = decodeContractError(extractRevertData(error))
      reject('SIMULATION_REVERTED', decoded ? `Pre-sign simulation reverted with ${decoded}()` : 'Pre-sign simulation reverted')
    }

    const [estimatedGas, gasPrice, nonce, pendingNonce, opBalance] = await Promise.all([
      client.estimateGas({ account: operator, to: profile.contracts.MainnetSentinelAccount, data: body.calldata }),
      client.getGasPrice(),
      client.getTransactionCount({ address: operator, blockTag: 'latest' }),
      client.getTransactionCount({ address: operator, blockTag: 'pending' }),
      client.getBalance({ address: operator }),
    ])
    if (pendingNonce !== nonce) {
      reject('NONCE_BUSY', 'Operator has a pending transaction; wait for confirmation before submitting')
    }
    const gasLimit = estimatedGas + (estimatedGas + 2n) / 3n + 30_000n
    const maxGasPrice = BigInt(env.MAINNET_MCP_MAX_GAS_PRICE_WEI ?? DEFAULT_MAX_GAS_PRICE_WEI)
    const maxFeeWei = BigInt(env.MAINNET_MCP_MAX_FEE_WEI ?? DEFAULT_MAX_FEE_WEI)
    if (gasPrice > maxGasPrice) {
      reject('GAS_PRICE_EXCEEDED', `Gas price ${gasPrice} wei exceeds configured ceiling ${maxGasPrice} wei`)
    }
    if (gasLimit > 2_000_000n || gasLimit * gasPrice > maxFeeWei || gasLimit * gasPrice > opBalance) {
      reject('GAS_BUDGET', 'Estimated transaction fee exceeds safety ceiling or operator balance')
    }

    const wallet = createOperatorWallet(profile, chainId, signer)
    const signedTx = await wallet.signTransaction({
      chain: wallet.chain,
      type: 'legacy',
      to: profile.contracts.MainnetSentinelAccount,
      value: 0n,
      data: body.calldata,
      gas: gasLimit,
      gasPrice,
      nonce,
    })
    const txHash = keccak256(signedTx)
    if (!db.reserve(proposalId, txHash, nonce, profile.contracts.MainnetSentinelAccount)) {
      return mainnet_receipt({ proposalId })
    }

    const sentHash = await client.sendRawTransaction({ serializedTransaction: signedTx })
    if (sentHash.toLowerCase() !== txHash.toLowerCase()) {
      reject('HASH_MISMATCH', 'Broadcast hash disagreed with locally signed hash')
    }
    await client.waitForTransactionReceipt({ hash: txHash, timeout: 60_000 })
    return mainnet_receipt({ proposalId })
  }

  async function mainnet_receipt(args = {}) {
    const proposalId = args.proposalId ? parseBytes32(args.proposalId, 'proposalId') : null
    const explicitHash = args.txHash ? parseBytes32(args.txHash, 'txHash') : null
    if (!proposalId && !explicitHash) {
      reject('INVALID_ARGUMENT', 'Provide proposalId or txHash')
    }

    const { profile, operator, client, chainId } = await init()
    const db = getStore()
    const row = proposalId ? db.get(proposalId) : db.byHash(explicitHash)
    const txHash = explicitHash ?? row?.hash ?? null
    if (!txHash) {
      return { status: 'not-submitted', proposalId }
    }

    let r
    try {
      r = await client.getTransactionReceipt({ hash: txHash })
    } catch {
      return { status: 'pending-or-unknown', proposalId, txHash }
    }
    const tx = await client.getTransaction({ hash: txHash })
    const [before, after] = await Promise.all([
      readAccountSnapshot(client, profile, operator, r.blockNumber - 1n),
      readAccountSnapshot(client, profile, operator, r.blockNumber),
    ])

    const baseReceipt = {
      hash: r.transactionHash,
      from: getAddress(tx.from),
      to: tx.to ? getAddress(tx.to) : null,
      nonce: tx.nonce,
      valueWei: tx.value,
      blockNumber: r.blockNumber,
      blockHash: r.blockHash,
      status: r.status,
      gasUsed: r.gasUsed,
      gasLimit: tx.gas,
    }

    if (r.status === 'reverted') {
      let decodedError = null
      let revertData = null
      try {
        await client.call({
          account: tx.from,
          to: tx.to,
          data: tx.input,
          blockNumber: r.blockNumber,
        })
      } catch (err) {
        revertData = extractRevertData(err)
        decodedError = decodeContractError(revertData)
      }
      const comparison = statePreservedComparison(before, after)
      const outcome = {
        status: comparison.preservedState ? 'mined-revert' : 'mined-revert-needs-review',
        mode: profile.mode,
        chainId,
        proposalId,
        receipt: baseReceipt,
        decodedError,
        revertData,
        ...comparison,
        before,
        after,
      }
      if (row) db.settle(row.id, txHash, jsonSafe(outcome))
      return outcome
    }

    const settledLogs = parseEventLogs({
      abi: abi.MainnetSentinelAccount,
      eventName: 'SwapSettled',
      strict: true,
      logs: r.logs,
    }).filter((l) => eq(l.address, profile.contracts.MainnetSentinelAccount))

    const settled = settledLogs.length === 1 ? settledLogs[0].args : null
    const tokenInSym = settled
      ? eq(settled.tokenIn, profile.tokens.WOKB.address)
        ? 'WOKB'
        : 'USDC'
      : null
    const tokenOutSym = tokenInSym === 'WOKB' ? 'USDC' : tokenInSym === 'USDC' ? 'WOKB' : null

    const zeroLeftoverAllowances =
      after.allowances.accountToAdapterWokb === 0n &&
      after.allowances.accountToAdapterUsdc === 0n &&
      after.allowances.adapterToRouterWokb === 0n &&
      after.allowances.adapterToRouterUsdc === 0n

    const deltas =
      settled && tokenInSym && tokenOutSym
        ? {
            tokenIn: tokenInSym,
            tokenOut: tokenOutSym,
            grantChargedRaw: before.grants[tokenInSym].remainingRaw - after.grants[tokenInSym].remainingRaw,
            inputSpentRaw: before.balances[tokenInSym] - after.balances[tokenInSym],
            outputReceivedRaw: after.balances[tokenOutSym] - before.balances[tokenOutSym],
            matchesEvent:
              before.grants[tokenInSym].remainingRaw - after.grants[tokenInSym].remainingRaw === settled.amountIn &&
              before.balances[tokenInSym] - after.balances[tokenInSym] === settled.amountIn &&
              after.balances[tokenOutSym] - before.balances[tokenOutSym] === settled.amountOut,
          }
        : null

    const outcome = {
      status: settled && deltas?.matchesEvent && zeroLeftoverAllowances ? 'confirmed-swap' : 'mined-swap-needs-review',
      mode: profile.mode,
      chainId,
      proposalId,
      receipt: baseReceipt,
      swapSettledEvent: settled,
      deltas,
      zeroLeftoverAllowances,
      before,
      after,
    }
    if (row) db.settle(row.id, txHash, jsonSafe(outcome))
    return outcome
  }

  async function mainnet_test_unauthorized(args) {
    const scenario = args.scenario
    const shouldExecute = args.execute === true
    if (!['excess-budget', 'policy-slippage', 'owner-withdraw'].includes(scenario)) {
      reject('INVALID_ARGUMENT', 'scenario must be one of: excess-budget, policy-slippage, owner-withdraw')
    }

    const { profile, operator, client, chainId, block, verified } = await init()
    const snap = await readAccountSnapshot(client, profile, operator, block.number)
    const wokb = profile.tokens.WOKB.address
    const deadline = block.timestamp + 300n

    let calldata
    let expectedErrors
    let description
    let gasLimit = 300_000n

    if (scenario === 'excess-budget') {
      const grant = snap.grants.WOKB
      const attemptAmount = grant.expiry > block.timestamp && grant.maxPerCallRaw > 0n
        ? grant.maxPerCallRaw + 1n
        : 1n
      calldata = encodeSwapCalldata(wokb, attemptAmount, 1n, deadline)
      expectedErrors = grant.expiry > block.timestamp && grant.maxPerCallRaw > 0n
        ? ['BudgetExceeded']
        : ['OperatorNotAuthorized', 'OperatorExpired']
      description = `Operator attempts swapExactIn(${attemptAmount} raw WOKB) exceeding grant bound`
    } else if (scenario === 'policy-slippage') {
      const grant = snap.grants.WOKB
      const amountIn = [grant.maxPerCallRaw, grant.remainingRaw, snap.balances.WOKB].reduce(
        (min, v) => (v < min ? v : min),
      )
      if (grant.expiry <= block.timestamp || amountIn <= 0n) {
        reject('OPERATOR_BUDGET', 'policy-slippage scenario requires an active WOKB grant and positive account balance')
      }
      const [expectedOut] = await client.readContract({
        address: profile.contracts.SinglePoolSwapAdapter,
        abi: abi.SinglePoolSwapAdapter,
        functionName: 'executionQuote',
        args: [wokb, amountIn],
        blockNumber: block.number,
      })
      // 101 bps below Chainlink expectedOut: passes 500 bps Solidity floor, denied by TapeOut CPU #410 (100 bps policy).
      const minOut101Bps = (expectedOut * 9899n) / 10_000n
      calldata = encodeSwapCalldata(wokb, amountIn, minOut101Bps, deadline)
      expectedErrors = ['ExecutionPolicyDenied']
      gasLimit = 500_000n
      description = `Operator attempts swapExactIn with 101 bps slippage (above 100 bps TapeOut CPU #410 policy)`
    } else {
      calldata = encodeWithdrawCalldata(wokb, 1n)
      expectedErrors = ['OwnerOnly']
      description = 'Operator attempts owner-only withdraw(WOKB, 1)'
    }

    let revertData = null
    let decodedError = null
    try {
      await client.call({
        account: operator,
        to: profile.contracts.MainnetSentinelAccount,
        data: calldata,
        blockNumber: block.number,
      })
      reject('UNEXPECTED_SUCCESS', `Unauthorized scenario "${scenario}" unexpectedly succeeded in simulation`)
    } catch (err) {
      if (err?.code === 'UNEXPECTED_SUCCESS') throw err
      revertData = extractRevertData(err)
      decodedError = decodeContractError(revertData)
    }

    if (!decodedError || !expectedErrors.includes(decodedError)) {
      reject(
        'UNEXPECTED_REVERT',
        `Scenario "${scenario}" reverted with ${decodedError ?? 'unknown'}, expected ${expectedErrors.join(' or ')}`,
      )
    }

    if (!shouldExecute) {
      return {
        status: 'simulated-rejection',
        mode: profile.mode,
        chainId,
        scenario,
        description,
        expectedErrors,
        decodedError,
        revertData,
        blockNumber: block.number,
        blockHash: block.hash,
        unchangedState: true,
      }
    }

    if (env.MAINNET_MCP_EXECUTE !== '1' || env.MAINNET_MCP_ALLOW_MINED_REJECTION !== '1') {
      reject(
        'EXECUTION_DISABLED',
        'Mined unauthorized test requires BOTH MAINNET_MCP_EXECUTE=1 and MAINNET_MCP_ALLOW_MINED_REJECTION=1',
      )
    }

    const signer = loadOperatorSigner({ expectedOperator: operator, ownerAddress: verified.owner, env })
    const [gasPrice, nonce, pendingNonce, opBalance] = await Promise.all([
      client.getGasPrice(),
      client.getTransactionCount({ address: operator, blockTag: 'latest' }),
      client.getTransactionCount({ address: operator, blockTag: 'pending' }),
      client.getBalance({ address: operator }),
    ])
    if (pendingNonce !== nonce) reject('NONCE_BUSY', 'Operator has a pending transaction')
    const maxGasPrice = BigInt(env.MAINNET_MCP_MAX_GAS_PRICE_WEI ?? DEFAULT_MAX_GAS_PRICE_WEI)
    const maxFeeWei = BigInt(env.MAINNET_MCP_MAX_FEE_WEI ?? DEFAULT_MAX_FEE_WEI)
    if (gasPrice > maxGasPrice || gasLimit * gasPrice > maxFeeWei || gasLimit * gasPrice > opBalance) {
      reject('GAS_BUDGET', 'Estimated fee exceeds safety ceiling or operator balance')
    }

    const wallet = createOperatorWallet(profile, chainId, signer)
    const signedTx = await wallet.signTransaction({
      chain: wallet.chain,
      type: 'legacy',
      to: profile.contracts.MainnetSentinelAccount,
      value: 0n,
      data: calldata,
      gas: gasLimit,
      gasPrice,
      nonce,
    })
    const txHash = await client.sendRawTransaction({ serializedTransaction: signedTx })
    await client.waitForTransactionReceipt({ hash: txHash, timeout: 60_000 })
    const verifiedReceipt = await mainnet_receipt({ txHash })
    return {
      ...verifiedReceipt,
      scenario,
      description,
      expectedErrors,
    }
  }

  return {
    mainnet_read_account,
    mainnet_read_grant,
    mainnet_okx_quote,
    mainnet_simulate_swap,
    mainnet_execute_swap,
    mainnet_receipt,
    mainnet_test_unauthorized,
    close: () => store?.close(),
  }
}
