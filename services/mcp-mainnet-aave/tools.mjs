// Implementation of the 7 bounded Aave V3 USDC MCP tools for services/mcp-mainnet-aave.
import { formatUnits, getAddress, parseEventLogs } from 'viem'
import {
  abi,
  AaveProposalStore,
  computeLossBps,
  DEFAULT_MAX_FEE_WEI,
  DEFAULT_MAX_GAS_PRICE_WEI,
  defaultStorePath,
  encodeOwnerWithdrawCalldata,
  encodeSupplyCalldata,
  encodeWithdrawFromAaveCalldata,
  extractRevertError,
  loadAaveProfile,
  parseAaveAction,
  parseBytes32,
  parseDeadlineSeconds,
  parseRawAmount,
  proposalIdOf,
  rayToPctString,
  reject,
} from './policy.mjs'
import {
  createOperatorWallet,
  createRpcClient,
  loadOperatorSigner,
  readAaveSnapshot,
  resolveOperatorAddress,
  verifyOnChainAaveProfile,
  verifyRpcChain,
} from './client.mjs'

export function createAaveMcpContext(options = {}) {
  const env = options.env ?? process.env
  const profile = loadAaveProfile({
    manifestPath: options.manifestPath,
    manifestOverride: options.manifestOverride,
    forkRpc: options.forkRpc,
    env,
  })
  const operatorAddress = resolveOperatorAddress({ operatorAddress: options.operatorAddress, env })
  const client = createRpcClient(profile)
  const store = new AaveProposalStore(options.storePath ?? defaultStorePath())

  const maxGasPriceWei = env.MAINNET_MCP_MAX_GAS_PRICE_WEI ? BigInt(env.MAINNET_MCP_MAX_GAS_PRICE_WEI) : DEFAULT_MAX_GAS_PRICE_WEI
  const maxFeeWei = env.MAINNET_MCP_MAX_FEE_WEI ? BigInt(env.MAINNET_MCP_MAX_FEE_WEI) : DEFAULT_MAX_FEE_WEI

  async function ready() {
    const chainId = await verifyRpcChain(client, profile)
    const block = await client.getBlock({ blockTag: 'latest' })
    const verified = await verifyOnChainAaveProfile(client, profile, operatorAddress, block.number)
    return { chainId, block, verified }
  }

  async function estimateAndCheckGas(from, to, data, fallbackGas = 550_000n) {
    const gasPrice = await client.getGasPrice()
    if (gasPrice > maxGasPriceWei) {
      reject('GAS_PRICE_EXCEEDED', `Gas price ${gasPrice} exceeds ceiling ${maxGasPriceWei}`)
    }
    let gas
    try {
      const est = await client.estimateGas({ account: from, to, data })
      gas = (est * 125n) / 100n + 30_000n
    } catch {
      gas = fallbackGas
    }
    const fee = gas * gasPrice
    if (fee > maxFeeWei) {
      reject('FEE_CEILING_EXCEEDED', `Estimated tx fee ${fee} wei exceeds ceiling ${maxFeeWei} wei`)
    }
    return { gas, gasPrice, maxFeePerGas: gasPrice > 20_000_000n ? gasPrice : 50_000_000n }
  }

  function decodeAaveSettled(receipt) {
    const logs = parseEventLogs({
      abi: abi.MainnetAaveAccount,
      eventName: 'AaveSettled',
      logs: receipt.logs.filter((l) => getAddress(l.address) === profile.contracts.MainnetAaveAccount),
    })
    if (logs.length === 0) return null
    const e = logs[0].args
    return {
      operator: getAddress(e.operator),
      pool: getAddress(e.pool),
      operation: Number(e.operation),
      assetsRaw: e.assets.toString(),
      aTokenDeltaRaw: e.aTokenDelta.toString(),
    }
  }

  return {
    profile,
    operatorAddress,
    close: () => store.close(),

    async aave_read_portfolio() {
      const { chainId, block, verified } = await ready()
      const snap = await readAaveSnapshot(client, profile, operatorAddress, block.number)
      const totalUsdcEquivalent = BigInt(snap.balances.usdcRaw) + BigInt(snap.balances.aTokenRaw)
      return {
        mode: profile.mode,
        chainId,
        blockNumber: block.number.toString(),
        account: profile.contracts.MainnetAaveAccount,
        owner: verified.owner,
        operator: operatorAddress,
        balances: snap.balances,
        formatted: {
          idleUsdc: formatUnits(BigInt(snap.balances.usdcRaw), 6),
          aXlrUsdc: formatUnits(BigInt(snap.balances.aTokenRaw), 6),
          underlyingAvailableUsdc: formatUnits(BigInt(snap.aavePosition.underlyingAvailableRaw), 6),
          totalUsdcEquivalent: formatUnits(totalUsdcEquivalent, 6),
        },
        aavePosition: snap.aavePosition,
        allowances: snap.allowances,
        operatorEpoch: snap.operatorEpoch,
        operatorCount: snap.operatorCount,
      }
    },

    async aave_read_reserve() {
      const { chainId, block, verified } = await ready()
      const adapter = profile.contracts.MainnetAaveV3Adapter
      const read = (address, contractAbi, fn, args = []) =>
        client.readContract({ address, abi: contractAbi, functionName: fn, args, blockNumber: block.number })

      const [status, totalATokenSupply, cpuDims] = await Promise.all([
        read(adapter, abi.MainnetAaveV3Adapter, 'reserveStatus'),
        read(verified.aToken, abi.ERC20, 'totalSupply'),
        read(profile.tapeout.cpu, abi.NativeCPU, 'circuitInfo', [verified.circuitId]),
      ])

      const [active, frozen, paused, supplyCap, liquidityRateRay, variableBorrowRateRay, availableLiquidity] = status

      return {
        mode: profile.mode,
        chainId,
        blockNumber: block.number.toString(),
        aaveV3Reserve: {
          provider: verified.provider,
          dataProvider: verified.dataProvider,
          pool: verified.pool,
          poolImplementation: verified.poolImplementation,
          asset: verified.asset,
          assetSymbol: 'USDC',
          aToken: verified.aToken,
          aTokenSymbol: profile.aaveV3.aTokenSymbol,
          identityVerified: verified.aaveIdentityVerified,
          active,
          frozen,
          paused,
          borrowingEnabledOnAccount: false,
          supplyCapRaw: supplyCap.toString(),
          supplyCapUsdc: formatUnits(supplyCap, 6),
          totalATokenSupplyRaw: totalATokenSupply.toString(),
          totalATokenSupplyUsdc: formatUnits(totalATokenSupply, 6),
          liquidityRateRay: liquidityRateRay.toString(),
          supplyApy: rayToPctString(liquidityRateRay),
          variableBorrowRateRay: variableBorrowRateRay.toString(),
          borrowApy: rayToPctString(variableBorrowRateRay),
          availableLiquidityRaw: availableLiquidity.toString(),
          availableLiquidityUsdc: formatUnits(availableLiquidity, 6),
        },
        tapeoutAavePolicy: {
          contract: verified.aavePolicy,
          cpu: verified.cpu,
          cpuIndex: verified.cpuIndex,
          circuitId: verified.circuitId.toString(),
          dimensions: cpuDims.map(Number),
          gateCount: verified.gateCount,
          netlistHash: verified.netlistHash,
          runtimeVerified: verified.runtimeVerified,
        },
      }
    },

    async aave_read_grants() {
      const { chainId, block, verified } = await ready()
      const snap = await readAaveSnapshot(client, profile, operatorAddress, block.number)
      return {
        mode: profile.mode,
        chainId,
        blockNumber: block.number.toString(),
        account: profile.contracts.MainnetAaveAccount,
        owner: verified.owner,
        operator: operatorAddress,
        operatorEpoch: snap.operatorEpoch,
        limits: snap.limits,
        grants: snap.grants,
      }
    },

    async aave_simulate({ action, amountRaw, minOutRaw, deadlineSeconds }) {
      const act = parseAaveAction(action)
      const amount = parseRawAmount(amountRaw)
      const minOut = parseRawAmount(minOutRaw)
      const ttl = parseDeadlineSeconds(deadlineSeconds)
      const { chainId, block, verified } = await ready()
      const acct = profile.contracts.MainnetAaveAccount

      const lossBps = computeLossBps(amount, minOut)
      if (lossBps > 100) {
        reject('POLICY_LOSS_EXCEEDED', `Requested loss ${lossBps} bps exceeds TapeOut AAVE_LENDING_POLICY_V1 100 bps limit`)
      }

      const deadline = Number(block.timestamp) + ttl
      const data = act === 'supply' ? encodeSupplyCalldata(amount, minOut, deadline) : encodeWithdrawFromAaveCalldata(amount, minOut, deadline)

      let simResult
      try {
        const sim = await client.simulateContract({
          account: operatorAddress,
          address: acct,
          abi: abi.MainnetAaveAccount,
          functionName: act === 'supply' ? 'supplyToAave' : 'withdrawFromAave',
          args: [amount, minOut, BigInt(deadline)],
          blockNumber: block.number,
        })
        simResult = BigInt(sim.result)
      } catch (err) {
        const reason = extractRevertError(err)
        reject('SIMULATION_REVERTED', `eth_call simulation reverted: ${reason}`)
      }

      const body = {
        mode: profile.mode,
        chainId,
        account: acct,
        operator: operatorAddress,
        action: act,
        amountRaw: amount.toString(),
        minOutRaw: minOut.toString(),
        simulatedOutRaw: simResult.toString(),
        lossBps,
        deadline,
        aaveCircuitId: verified.circuitId.toString(),
        calldata: data,
      }
      const proposalId = proposalIdOf(body)
      store.propose(proposalId, body)

      return {
        proposalId,
        ...body,
        simulationPassed: true,
      }
    },

    async aave_execute({ proposalId }) {
      const id = parseBytes32(proposalId, 'proposalId')
      if (env.MAINNET_MCP_EXECUTE !== '1') {
        reject('EXECUTION_DISABLED', 'Set MAINNET_MCP_EXECUTE=1 to enable restricted operator execution')
      }
      const row = store.get(id)
      if (!row) reject('UNKNOWN_PROPOSAL', 'Unknown proposalId; call aave_simulate first')
      if (row.hash) reject('PROPOSAL_ALREADY_USED', `Proposal already submitted as ${row.hash}`)

      const body = JSON.parse(row.body)
      const { chainId, block, verified } = await ready()
      if (Number(block.timestamp) > body.deadline) reject('PROPOSAL_EXPIRED', 'Proposal deadline has passed')

      const signer = loadOperatorSigner({ expectedOperator: operatorAddress, ownerAddress: verified.owner, env })
      const wallet = createOperatorWallet(profile, chainId, signer)

      // Re-simulate right before signing to re-verify live bounds
      const amount = BigInt(body.amountRaw)
      const minOut = BigInt(body.minOutRaw)
      const deadline = BigInt(body.deadline)
      try {
        await client.simulateContract({
          account: signer.address,
          address: profile.contracts.MainnetAaveAccount,
          abi: abi.MainnetAaveAccount,
          functionName: body.action === 'supply' ? 'supplyToAave' : 'withdrawFromAave',
          args: [amount, minOut, deadline],
        })
      } catch (err) {
        reject('PREFLIGHT_REVERTED', `Pre-execution verification reverted: ${extractRevertError(err)}`)
      }

      const { gas, maxFeePerGas } = await estimateAndCheckGas(signer.address, profile.contracts.MainnetAaveAccount, body.calldata)
      const nonce = await client.getTransactionCount({ address: signer.address })

      const hash = await wallet.sendTransaction({
        to: profile.contracts.MainnetAaveAccount,
        data: body.calldata,
        value: 0n,
        gas,
        maxFeePerGas,
        maxPriorityFeePerGas: 1n,
        nonce,
      })

      if (!store.reserve(id, hash, nonce, profile.contracts.MainnetAaveAccount)) {
        reject('PROPOSAL_RACE', 'Proposal was already reserved concurrently')
      }

      const receipt = await client.waitForTransactionReceipt({ hash, confirmations: profile.isFork ? 1 : 2, timeout: 180_000 })
      const settled = decodeAaveSettled(receipt)
      const after = await readAaveSnapshot(client, profile, operatorAddress, receipt.blockNumber)

      const summary = {
        proposalId: id,
        txHash: hash,
        status: receipt.status,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
        action: body.action,
        aaveCircuitId: verified.circuitId.toString(),
        aaveSettled: settled,
        zeroLeftoverAllowances: after.allowances.allZero,
        after,
      }
      store.settle(id, hash, summary)
      return summary
    },

    async aave_receipt({ proposalId, txHash }) {
      const { chainId } = await ready()
      let hash = txHash ? parseBytes32(txHash, 'txHash') : null
      let row = null
      if (proposalId) {
        row = store.get(parseBytes32(proposalId, 'proposalId'))
        if (!row) reject('UNKNOWN_PROPOSAL', 'Proposal not found in local store')
        hash = row.hash
        if (!hash) reject('NOT_EXECUTED', 'Proposal has not been executed yet')
      } else if (hash) {
        row = store.byHash(hash)
      }

      const receipt = await client.getTransactionReceipt({ hash })
      const settled = receipt.status === 'success' ? decodeAaveSettled(receipt) : null
      const snap = await readAaveSnapshot(client, profile, operatorAddress, receipt.blockNumber)

      return {
        mode: profile.mode,
        chainId,
        proposalId: row?.id ?? null,
        txHash: hash,
        status: receipt.status,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
        aaveSettled: settled,
        balances: snap.balances,
        aavePosition: snap.aavePosition,
        allowances: snap.allowances,
        grants: snap.grants,
      }
    },

    async aave_test_unauthorized({ scenario, execute = false }) {
      const { chainId, block, verified } = await ready()
      const acct = profile.contracts.MainnetAaveAccount
      const before = await readAaveSnapshot(client, profile, operatorAddress, block.number)
      const deadline = Number(block.timestamp) + 300

      let data
      let expectedError
      let description

      if (scenario === 'policy-loss-supply') {
        const maxPerCall = BigInt(before.grants.AAVE_SUPPLY.maxPerCallRaw)
        const rem = BigInt(before.grants.AAVE_SUPPLY.remainingRaw)
        const avail = BigInt(before.balances.usdcRaw)
        const capRoom = BigInt(before.limits.maxSupplyAssetsRaw) - BigInt(before.balances.aTokenRaw)
        const amt = [maxPerCall, rem, avail, capRoom, 250_000n].filter((x) => x > 0n).reduce((a, b) => (a < b ? a : b))
        const minATokens101 = amt - (amt * 101n) / 10_000n
        data = encodeSupplyCalldata(amt, minATokens101, deadline)
        expectedError = 'AavePolicyDenied'
        description = 'Aave supply with 101 bps minATokens loss denied by TapeOut CPU #410 AAVE_LENDING_POLICY_V1 circuit #6'
      } else if (scenario === 'excess-budget-supply') {
        const maxPerCall = BigInt(before.grants.AAVE_SUPPLY.maxPerCallRaw)
        const overAmt = maxPerCall > 0n ? maxPerCall + 100_000n : 2_000_000n
        data = encodeSupplyCalldata(overAmt, overAmt, deadline)
        expectedError = 'BudgetExceeded'
        description = 'Aave supply exceeding per-call operator grant rejected by MainnetAaveAccount'
      } else if (scenario === 'supply-limit-exceeded') {
        const cap = BigInt(before.limits.maxSupplyAssetsRaw)
        const currentAToken = BigInt(before.balances.aTokenRaw)
        const maxPerCall = BigInt(before.grants.AAVE_SUPPLY.maxPerCallRaw)
        const rem = BigInt(before.grants.AAVE_SUPPLY.remainingRaw)
        const avail = BigInt(before.balances.usdcRaw)
        const needed = cap >= currentAToken ? cap - currentAToken + 1n : 1n
        const attempt = needed <= maxPerCall && needed <= rem && needed <= avail ? needed : avail
        data = encodeSupplyCalldata(attempt, attempt, deadline)
        expectedError = 'SupplyLimitExceeded'
        description = 'Aave supply exceeding owner maxSupplyAssets cap rejected by MainnetAaveAccount'
      } else if (scenario === 'owner-withdraw') {
        data = encodeOwnerWithdrawCalldata(profile.tokens.USDC.address, 1n)
        expectedError = 'OwnerOnly'
        description = 'Restricted operator attempting owner-only withdraw() rejected'
      } else {
        reject('INVALID_ARGUMENT', `Unknown scenario: ${scenario}`)
      }

      // Always verify simulation fails closed first
      let simulatedRevert = null
      try {
        await client.call({ account: operatorAddress, to: acct, data, blockNumber: block.number })
        reject('UNEXPECTED_SUCCESS', `Unauthorized scenario "${scenario}" unexpectedly succeeded in simulation!`)
      } catch (err) {
        simulatedRevert = extractRevertError(err)
      }

      if (!execute) {
        return {
          mode: profile.mode,
          chainId,
          scenario,
          description,
          executedOnChain: false,
          expectedError,
          simulatedRevert,
          matchedExpected: simulatedRevert === expectedError,
          stateUnchanged: true,
        }
      }

      if (env.MAINNET_MCP_ALLOW_MINED_REJECTION !== '1') {
        reject('MINED_REJECTION_DISABLED', 'Set MAINNET_MCP_ALLOW_MINED_REJECTION=1 to submit an on-chain rejection proof')
      }
      const signer = loadOperatorSigner({ expectedOperator: operatorAddress, ownerAddress: verified.owner, env })
      const wallet = createOperatorWallet(profile, chainId, signer)
      const { gasPrice } = await estimateAndCheckGas(signer.address, acct, data, 450_000n)
      const hash = await wallet.sendTransaction({
        to: acct,
        data,
        value: 0n,
        gas: 450_000n,
        maxFeePerGas: gasPrice > 20_000_000n ? gasPrice : 50_000_000n,
        maxPriorityFeePerGas: 1n,
      })
      const receipt = await client.waitForTransactionReceipt({ hash, confirmations: profile.isFork ? 1 : 2, timeout: 180_000 })
      if (receipt.status !== 'reverted') {
        reject('UNEXPECTED_SUCCESS', `Unauthorized tx ${hash} unexpectedly succeeded!`)
      }
      const after = await readAaveSnapshot(client, profile, operatorAddress, receipt.blockNumber)
      const stateUnchanged =
        JSON.stringify(before.balances) === JSON.stringify(after.balances) &&
        JSON.stringify(before.grants) === JSON.stringify(after.grants) &&
        after.allowances.allZero

      return {
        mode: profile.mode,
        chainId,
        scenario,
        description,
        executedOnChain: true,
        txHash: hash,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
        status: receipt.status,
        expectedError,
        simulatedRevert,
        matchedExpected: simulatedRevert === expectedError,
        stateUnchanged,
      }
    },
  }
}
