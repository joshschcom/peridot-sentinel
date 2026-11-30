// Implementation of the 8 bounded Spark ERC-4626 MCP tools for services/mcp-mainnet-vault.
import { formatUnits, getAddress, parseEventLogs } from 'viem'
import {
  abi,
  computeSlippageBps,
  DEFAULT_MAX_FEE_WEI,
  DEFAULT_MAX_GAS_PRICE_WEI,
  defaultStorePath,
  encodeDepositCalldata,
  encodeRedeemCalldata,
  encodeSwapCalldata,
  encodeWithdrawCalldata,
  extractRevertError,
  loadVaultProfile,
  parseBytes32,
  parseDeadlineSeconds,
  parseRawAmount,
  parseVaultAction,
  proposalIdOf,
  reject,
  VaultProposalStore,
} from './policy.mjs'
import {
  createOperatorWallet,
  createRpcClient,
  loadOperatorSigner,
  readVaultSnapshot,
  resolveOperatorAddress,
  verifyOnChainVaultProfile,
  verifyRpcChain,
} from './client.mjs'

export function createVaultMcpContext(options = {}) {
  const env = options.env ?? process.env
  const profile = loadVaultProfile({
    manifestPath: options.manifestPath,
    manifestOverride: options.manifestOverride,
    forkRpc: options.forkRpc,
    env,
  })
  const operatorAddress = resolveOperatorAddress({ operatorAddress: options.operatorAddress, env })
  const client = createRpcClient(profile)
  const store = new VaultProposalStore(options.storePath ?? defaultStorePath())

  const maxGasPriceWei = env.MAINNET_MCP_MAX_GAS_PRICE_WEI ? BigInt(env.MAINNET_MCP_MAX_GAS_PRICE_WEI) : DEFAULT_MAX_GAS_PRICE_WEI
  const maxFeeWei = env.MAINNET_MCP_MAX_FEE_WEI ? BigInt(env.MAINNET_MCP_MAX_FEE_WEI) : DEFAULT_MAX_FEE_WEI

  async function ready() {
    const chainId = await verifyRpcChain(client, profile)
    const block = await client.getBlock({ blockTag: 'latest' })
    const verified = await verifyOnChainVaultProfile(client, profile, operatorAddress, block.number)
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

  function decodeVaultSettled(receipt) {
    const logs = parseEventLogs({
      abi: abi.MainnetVaultAccount,
      eventName: 'VaultSettled',
      logs: receipt.logs.filter((l) => getAddress(l.address) === profile.contracts.MainnetVaultAccount),
    })
    if (logs.length === 0) return null
    const e = logs[0].args
    return {
      operator: getAddress(e.operator),
      vault: getAddress(e.vault),
      operation: Number(e.operation),
      assetsRaw: e.assets.toString(),
      sharesRaw: e.shares.toString(),
    }
  }

  return {
    profile,
    operatorAddress,
    close: () => store.close(),

    async vault_read_portfolio() {
      const { chainId, block, verified } = await ready()
      const snap = await readVaultSnapshot(client, profile, operatorAddress, block.number)
      const totalUsdcClaim = BigInt(snap.balances.usdcRaw) + BigInt(snap.vaultPosition.claimAssetsRaw)
      return {
        mode: profile.mode,
        chainId,
        blockNumber: block.number.toString(),
        account: profile.contracts.MainnetVaultAccount,
        owner: verified.owner,
        operator: operatorAddress,
        balances: snap.balances,
        formatted: {
          idleUsdc: formatUnits(BigInt(snap.balances.usdcRaw), 6),
          idleWokb: formatUnits(BigInt(snap.balances.wokbRaw), 18),
          spUsdcShares: formatUnits(BigInt(snap.balances.spUsdcSharesRaw), 6),
          sparkClaimUsdc: formatUnits(BigInt(snap.vaultPosition.claimAssetsRaw), 6),
          totalUsdcEquivalent: formatUnits(totalUsdcClaim, 6),
        },
        vaultPosition: snap.vaultPosition,
        allowances: snap.allowances,
        operatorEpoch: snap.operatorEpoch,
        operatorCount: snap.operatorCount,
      }
    },

    async vault_read_spark() {
      const { chainId, block, verified } = await ready()
      const spark = profile.sparkVault.address
      const acct = profile.contracts.MainnetVaultAccount
      const read = (address, contractAbi, fn, args = []) =>
        client.readContract({ address, abi: contractAbi, functionName: fn, args, blockNumber: block.number })

      const [name, symbol, decimals, totalAssets, totalSupply, maxDeposit, maxRedeem, maxWithdraw, rate1e6, cashUsdc, cpuDims] =
        await Promise.all([
          read(spark, abi.SparkVault, 'name'),
          read(spark, abi.SparkVault, 'symbol'),
          read(spark, abi.SparkVault, 'decimals'),
          read(spark, abi.SparkVault, 'totalAssets'),
          read(spark, abi.SparkVault, 'totalSupply'),
          read(spark, abi.SparkVault, 'maxDeposit', [acct]),
          read(spark, abi.SparkVault, 'maxRedeem', [acct]),
          read(spark, abi.SparkVault, 'maxWithdraw', [acct]),
          read(spark, abi.SparkVault, 'convertToAssets', [1_000_000n]),
          read(profile.tokens.USDC.address, abi.ERC20, 'balanceOf', [spark]),
          read(profile.tapeout.cpu, abi.NativeCPU, 'circuitInfo', [verified.circuitId]),
        ])

      return {
        mode: profile.mode,
        chainId,
        blockNumber: block.number.toString(),
        sparkVault: {
          address: spark,
          name,
          symbol,
          decimals: Number(decimals),
          asset: verified.vaultAsset,
          uupsImplementation: verified.sparkImplementation,
          identityVerified: verified.vaultIdentityVerified,
          totalAssetsRaw: totalAssets.toString(),
          totalAssetsUsdc: formatUnits(totalAssets, 6),
          totalSupplyRaw: totalSupply.toString(),
          immediateCashUsdc: formatUnits(cashUsdc, 6),
          maxDepositForAccountRaw: maxDeposit.toString(),
          maxRedeemForAccountRaw: maxRedeem.toString(),
          maxWithdrawForAccountRaw: maxWithdraw.toString(),
          convertToAssets1e6Raw: rate1e6.toString(),
          exchangeRateUsdcPerSpUsdc: formatUnits(rate1e6, 6),
        },
        tapeoutVaultPolicy: {
          contract: verified.vaultPolicy,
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

    async vault_read_grants() {
      const { chainId, block, verified } = await ready()
      const snap = await readVaultSnapshot(client, profile, operatorAddress, block.number)
      return {
        mode: profile.mode,
        chainId,
        blockNumber: block.number.toString(),
        account: profile.contracts.MainnetVaultAccount,
        owner: verified.owner,
        operator: operatorAddress,
        operatorEpoch: snap.operatorEpoch,
        limits: snap.limits,
        grants: snap.grants,
      }
    },

    async vault_preview({ action, amountRaw }) {
      const act = parseVaultAction(action)
      const amount = parseRawAmount(amountRaw)
      const { chainId, block } = await ready()
      const adapter = profile.contracts.MainnetSparkVaultAdapter
      const acct = profile.contracts.MainnetVaultAccount

      const expectedOut = await client.readContract({
        address: adapter,
        abi: abi.MainnetSparkVaultAdapter,
        functionName: act === 'deposit' ? 'quoteDeposit' : 'quoteRedeem',
        args: [acct, amount],
        blockNumber: block.number,
      })
      // Suggest 50 bps conservative buffer (well within 100 bps CPU #410 VAULT_POLICY_V1 limit)
      const suggestedMinOut50Bps = (expectedOut * 9950n) / 10_000n
      const suggestedExactMinOut = expectedOut

      return {
        mode: profile.mode,
        chainId,
        blockNumber: block.number.toString(),
        action: act,
        amountRaw: amount.toString(),
        expectedOutRaw: expectedOut.toString(),
        suggestedExactMinOutRaw: suggestedExactMinOut.toString(),
        suggestedConservativeMinOut50BpsRaw: suggestedMinOut50Bps > 0n ? suggestedMinOut50Bps.toString() : '1',
        policyMaxSlippageBps: 100,
        circuitId: profile.tapeout.vaultCircuitId.toString(),
      }
    },

    async vault_simulate({ action, amountRaw, minOutRaw, deadlineSeconds }) {
      const act = parseVaultAction(action)
      const amount = parseRawAmount(amountRaw)
      const minOut = parseRawAmount(minOutRaw)
      const ttl = parseDeadlineSeconds(deadlineSeconds)
      const { chainId, block, verified } = await ready()
      const acct = profile.contracts.MainnetVaultAccount
      const adapter = profile.contracts.MainnetSparkVaultAdapter

      const expectedOut = await client.readContract({
        address: adapter,
        abi: abi.MainnetSparkVaultAdapter,
        functionName: act === 'deposit' ? 'quoteDeposit' : 'quoteRedeem',
        args: [acct, amount],
        blockNumber: block.number,
      })
      const slippageBps = computeSlippageBps(expectedOut, minOut)
      if (slippageBps > 100) {
        reject('POLICY_SLIPPAGE_EXCEEDED', `Requested slippage ${slippageBps} bps exceeds TapeOut VAULT_POLICY_V1 100 bps limit`)
      }

      const deadline = Number(block.timestamp) + ttl
      const data = act === 'deposit' ? encodeDepositCalldata(amount, minOut, deadline) : encodeRedeemCalldata(amount, minOut, deadline)

      let simResult
      try {
        const sim = await client.simulateContract({
          account: operatorAddress,
          address: acct,
          abi: abi.MainnetVaultAccount,
          functionName: act === 'deposit' ? 'depositToVault' : 'redeemFromVault',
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
        expectedOutRaw: expectedOut.toString(),
        simulatedOutRaw: simResult.toString(),
        slippageBps,
        deadline,
        vaultCircuitId: verified.circuitId.toString(),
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

    async vault_execute({ proposalId }) {
      const id = parseBytes32(proposalId, 'proposalId')
      if (env.MAINNET_MCP_EXECUTE !== '1') {
        reject('EXECUTION_DISABLED', 'Set MAINNET_MCP_EXECUTE=1 to enable restricted operator execution')
      }
      const row = store.get(id)
      if (!row) reject('UNKNOWN_PROPOSAL', 'Unknown proposalId; call vault_simulate first')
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
          address: profile.contracts.MainnetVaultAccount,
          abi: abi.MainnetVaultAccount,
          functionName: body.action === 'deposit' ? 'depositToVault' : 'redeemFromVault',
          args: [amount, minOut, deadline],
        })
      } catch (err) {
        reject('PREFLIGHT_REVERTED', `Pre-execution verification reverted: ${extractRevertError(err)}`)
      }

      const { gas, maxFeePerGas } = await estimateAndCheckGas(signer.address, profile.contracts.MainnetVaultAccount, body.calldata)
      const nonce = await client.getTransactionCount({ address: signer.address })

      const hash = await wallet.sendTransaction({
        to: profile.contracts.MainnetVaultAccount,
        data: body.calldata,
        value: 0n,
        gas,
        maxFeePerGas,
        maxPriorityFeePerGas: 1n,
        nonce,
      })

      if (!store.reserve(id, hash, nonce, profile.contracts.MainnetVaultAccount)) {
        reject('PROPOSAL_RACE', 'Proposal was already reserved concurrently')
      }

      const receipt = await client.waitForTransactionReceipt({ hash, confirmations: profile.isFork ? 1 : 2, timeout: 180_000 })
      const settled = decodeVaultSettled(receipt)
      const after = await readVaultSnapshot(client, profile, operatorAddress, receipt.blockNumber)

      const summary = {
        proposalId: id,
        txHash: hash,
        status: receipt.status,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
        action: body.action,
        vaultCircuitId: verified.circuitId.toString(),
        vaultSettled: settled,
        zeroLeftoverAllowances: after.allowances.allZero,
        after,
      }
      store.settle(id, hash, summary)
      return summary
    },

    async vault_receipt({ proposalId, txHash }) {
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
      const settled = receipt.status === 'success' ? decodeVaultSettled(receipt) : null
      const snap = await readVaultSnapshot(client, profile, operatorAddress, receipt.blockNumber)

      return {
        mode: profile.mode,
        chainId,
        proposalId: row?.id ?? null,
        txHash: hash,
        status: receipt.status,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
        vaultSettled: settled,
        balances: snap.balances,
        vaultPosition: snap.vaultPosition,
        allowances: snap.allowances,
        grants: snap.grants,
      }
    },

    async vault_test_unauthorized({ scenario, execute = false }) {
      const { chainId, block, verified } = await ready()
      const acct = profile.contracts.MainnetVaultAccount
      const adapter = profile.contracts.MainnetSparkVaultAdapter
      const before = await readVaultSnapshot(client, profile, operatorAddress, block.number)
      const deadline = Number(block.timestamp) + 300

      let data
      let expectedError
      let description

      if (scenario === 'policy-slippage-deposit') {
        const maxPerCall = BigInt(before.grants.VAULT_DEPOSIT.maxPerCallRaw)
        const rem = BigInt(before.grants.VAULT_DEPOSIT.remainingRaw)
        const avail = BigInt(before.balances.usdcRaw)
        const amt = [maxPerCall, rem, avail, 250_000n].filter((x) => x > 0n).reduce((a, b) => (a < b ? a : b))
        const expShares = await client.readContract({
          address: adapter,
          abi: abi.MainnetSparkVaultAdapter,
          functionName: 'quoteDeposit',
          args: [acct, amt],
          blockNumber: block.number,
        })
        const minShares101 = expShares - (expShares * 101n) / 10_000n
        data = encodeDepositCalldata(amt, minShares101, deadline)
        expectedError = 'VaultPolicyDenied'
        description = 'Deposit with 101 bps minShares slippage denied by TapeOut CPU #410 VAULT_POLICY_V1 circuit #5'
      } else if (scenario === 'excess-budget-deposit') {
        const maxPerCall = BigInt(before.grants.VAULT_DEPOSIT.maxPerCallRaw)
        const overAmt = maxPerCall > 0n ? maxPerCall + 100_000n : 2_000_000n
        data = encodeDepositCalldata(overAmt, 1n, deadline)
        expectedError = 'BudgetExceeded'
        description = 'Deposit exceeding per-call operator grant rejected by MainnetVaultAccount'
      } else if (scenario === 'cross-op-swap') {
        data = encodeSwapCalldata(profile.tokens.USDC.address, 100_000n, 1n, deadline)
        expectedError = 'OperatorNotAuthorized'
        description = 'Operator with vault grants attempting swapExactIn rejected (cross-operation isolation)'
      } else if (scenario === 'owner-withdraw') {
        data = encodeWithdrawCalldata(profile.tokens.USDC.address, 1n)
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
      const after = await readVaultSnapshot(client, profile, operatorAddress, receipt.blockNumber)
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
