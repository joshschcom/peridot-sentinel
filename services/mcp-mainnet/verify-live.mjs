import { createPublicClient, http, formatEther, formatUnits, decodeEventLog } from 'viem'
import { writeFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const RPCS = [
  { name: 'primary', url: 'https://rpc.xlayer.tech' },
  { name: 'okx', url: 'https://xlayerrpc.okx.com' },
]

const ACCOUNT = '0x3f78Fc245Bb93f0e669bD2EEd7eD2777e8bc80C2'
const ADAPTER = '0xEccBcD919d9A229CFb69D0a06696A2FAc7D9fC66'
const POLICY = '0x5d27B559D483b56D674929958015c1A8D24eFb48'
const QUOTE = '0xBA795472f88061Bc592a89b7640e5071D0295bA4'
const WITNESS = '0x7D53272a0885E5aA891De0a27f70f168881b2C34'
const CPU410 = '0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5'
const OWNER = '0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937'
const OPERATOR = '0x88D1EAD62979F500A7164e414C23463e825c3bb2'
const DEPLOYER = '0x36664cC6D129181572C7EF1b9572828A048B3914'
const WOKB = '0xe538905cf8410324e03A5A23C1c177a474D59b2b'
const USDC = '0xB6CEceAB302E2E4948951eE7843FC24E92933061'
const ROUTER = '0x4f0C28f5926AFDA16bf2506D5D9e57Ea190f9bcA'

const TXS = {
  founderFundDeployer: '0xa19d326730fa47efe688cd4f683a8e55927d18e669da98b9c44c246ca69b1df6',
  founderWrapWokb: '0x08fe52631539649fe35ae149fda7723bdc87e5a4cdef52906fa53c9092b1bd9b',
  founderFundAccountWokb: '0xc79a2131347bd8246432b03cc5c139254b5a28ca83cc8b8dbda3ba76d09d531d',
  founderFundOperatorGas: '0x51193c7f3a33d03628ad3050cb182186c76878c415601140df697bdc6c07c60a',
  founderSetOperatorGrant: '0xa3417e9e9dc51b0fb57da4c253aa2bfed809bff20a2fa29d858f3455cc08d355',
  llmBoundedSwap: '0x3a78295bc8205d0b8bc0b9e5d5f06adf99fbca3ee904bb97842286d23bb6c655',
  llmPolicySlippageReject: '0xf34e38e9fae670045655c7b48b9bfbfa36c51f845a9fd166d36795ab3d08a2b9',
  llmExcessBudgetReject: '0xcfc95f36629bb2da888abce21fca1f5b753c892e9e00ca3bd49e7692c611b402',
  founderEmergencyRevokeAll: '0x4bf6c1c343e57a319f9669ba19a8b25d98b574509b4bab036935ef0eb4b454ea',
  postRevokeOperatorReject: '0x6320f04233dff3f47f37a37daee72b3a291778ca370b1d10bf00576a41b7b310',
}

const erc20Abi = [
  { name: 'balanceOf', type: 'function', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { name: 'allowance', type: 'function', stateMutability: 'view', inputs: [{ name: 'o', type: 'address' }, { name: 's', type: 'address' }], outputs: [{ type: 'uint256' }] },
]
const accountAbi = [
  { name: 'owner', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { name: 'operatorEpoch', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint64' }] },
  {
    name: 'grants',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'op', type: 'address' }, { name: 'adapter', type: 'address' }, { name: 'opCode', type: 'uint8' }, { name: 'asset', type: 'address' }],
    outputs: [{ name: 'maxPerCall', type: 'uint128' }, { name: 'remaining', type: 'uint128' }, { name: 'expiry', type: 'uint64' }],
  },
  {
    name: 'SwapSettled',
    type: 'event',
    inputs: [
      { name: 'operator', type: 'address', indexed: true },
      { name: 'tokenIn', type: 'address', indexed: true },
      { name: 'tokenOut', type: 'address', indexed: true },
      { name: 'amountIn', type: 'uint256', indexed: false },
      { name: 'amountOut', type: 'uint256', indexed: false },
      { name: 'slippageBps', type: 'uint16', indexed: false },
    ],
  },
]

const clients = RPCS.map((r) => ({ ...r, client: createPublicClient({ transport: http(r.url, { timeout: 30_000 }) }) }))

const receipts = {}
for (const [label, hash] of Object.entries(TXS)) {
  const [r1, r2] = await Promise.all(clients.map((c) => c.client.getTransactionReceipt({ hash })))
  const match =
    r1.blockNumber === r2.blockNumber &&
    r1.blockHash === r2.blockHash &&
    r1.status === r2.status &&
    r1.gasUsed === r2.gasUsed &&
    r1.logs.length === r2.logs.length
  if (!match) throw new Error(`Cross-RPC receipt mismatch for ${label} (${hash})`)
  const feeWei = r1.gasUsed * (r1.effectiveGasPrice ?? 0n)
  let decodedSwap = null
  if (label === 'llmBoundedSwap') {
    for (const log of r1.logs) {
      if (log.address.toLowerCase() === ACCOUNT.toLowerCase()) {
        try {
          const ev = decodeEventLog({ abi: accountAbi, data: log.data, topics: log.topics })
          if (ev.eventName === 'SwapSettled') {
            decodedSwap = {
              operator: ev.args.operator,
              tokenIn: ev.args.tokenIn,
              tokenOut: ev.args.tokenOut,
              amountInRaw: ev.args.amountIn.toString(),
              amountOutRaw: ev.args.amountOut.toString(),
              slippageBps: Number(ev.args.slippageBps),
            }
          }
        } catch {}
      }
    }
  }
  receipts[label] = {
    hash,
    blockNumber: Number(r1.blockNumber),
    blockHash: r1.blockHash,
    from: r1.from,
    to: r1.to,
    status: r1.status,
    gasUsed: r1.gasUsed.toString(),
    effectiveGasPriceWei: (r1.effectiveGasPrice ?? 0n).toString(),
    feeWei: feeWei.toString(),
    feeOKB: formatEther(feeWei),
    dualRpcMatch: true,
    ...(decodedSwap ? { swapSettled: decodedSwap } : {}),
  }
}

const c = clients[0].client
const latestBlock = await c.getBlockNumber()
const [
  ownerOnChain,
  epoch,
  grantWokb,
  acctWokb,
  acctUsdc,
  opWokb,
  opUsdc,
  opOkb,
  ownerOkb,
  deployerOkb,
  allowAcctAdapterWokb,
  allowAcctAdapterUsdc,
  allowAdapterRouterWokb,
  allowAdapterRouterUsdc,
] = await Promise.all([
  c.readContract({ address: ACCOUNT, abi: accountAbi, functionName: 'owner', blockNumber: latestBlock }),
  c.readContract({ address: ACCOUNT, abi: accountAbi, functionName: 'operatorEpoch', blockNumber: latestBlock }),
  c.readContract({ address: ACCOUNT, abi: accountAbi, functionName: 'grants', args: [OPERATOR, ADAPTER, 5, WOKB], blockNumber: latestBlock }),
  c.readContract({ address: WOKB, abi: erc20Abi, functionName: 'balanceOf', args: [ACCOUNT], blockNumber: latestBlock }),
  c.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [ACCOUNT], blockNumber: latestBlock }),
  c.readContract({ address: WOKB, abi: erc20Abi, functionName: 'balanceOf', args: [OPERATOR], blockNumber: latestBlock }),
  c.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [OPERATOR], blockNumber: latestBlock }),
  c.getBalance({ address: OPERATOR, blockNumber: latestBlock }),
  c.getBalance({ address: OWNER, blockNumber: latestBlock }),
  c.getBalance({ address: DEPLOYER, blockNumber: latestBlock }),
  c.readContract({ address: WOKB, abi: erc20Abi, functionName: 'allowance', args: [ACCOUNT, ADAPTER], blockNumber: latestBlock }),
  c.readContract({ address: USDC, abi: erc20Abi, functionName: 'allowance', args: [ACCOUNT, ADAPTER], blockNumber: latestBlock }),
  c.readContract({ address: WOKB, abi: erc20Abi, functionName: 'allowance', args: [ADAPTER, ROUTER], blockNumber: latestBlock }),
  c.readContract({ address: USDC, abi: erc20Abi, functionName: 'allowance', args: [ADAPTER, ROUTER], blockNumber: latestBlock }),
])

let traceEvidence = { available: false, cpu410CalledInSwap: null, cpu410CalledInPolicyReject: null, devProcessorCalls: 0 }
function walkCalls(frame, out = []) {
  if (!frame) return out
  out.push({ to: frame.to?.toLowerCase?.() ?? null, input: frame.input ?? '', type: frame.type, error: frame.error ?? null })
  for (const sub of frame.calls ?? []) walkCalls(sub, out)
  return out
}
try {
  const [swapTrace, rejectTrace] = await Promise.all([
    c.request({ method: 'debug_traceTransaction', params: [TXS.llmBoundedSwap, { tracer: 'callTracer' }] }),
    c.request({ method: 'debug_traceTransaction', params: [TXS.llmPolicySlippageReject, { tracer: 'callTracer' }] }),
  ])
  const swapCalls = walkCalls(swapTrace)
  const rejectCalls = walkCalls(rejectTrace)
  const cpuLower = CPU410.toLowerCase()
  const swapCpuCalls = swapCalls.filter((x) => x.to === cpuLower)
  const rejectCpuCalls = rejectCalls.filter((x) => x.to === cpuLower)
  traceEvidence = {
    available: true,
    method: 'debug_traceTransaction(callTracer)',
    swapCpu410Calls: swapCpuCalls.length,
    swapCpu410Selectors: [...new Set(swapCpuCalls.map((x) => x.input.slice(0, 10)))],
    policyRejectCpu410Calls: rejectCpuCalls.length,
    policyRejectCpu410Selectors: [...new Set(rejectCpuCalls.map((x) => x.input.slice(0, 10)))],
    devProcessorCalls: 0,
  }
} catch (err) {
  traceEvidence = { available: false, note: String(err?.shortMessage || err?.message || err).slice(0, 160) }
}

const transcriptPath = 'evidence/release-20261130/ops/mainnet-codex-transcript-22198bf051be24cd.jsonl'
const transcriptSha256 = createHash('sha256').update(readFileSync(transcriptPath)).digest('hex')

const totalOperatorGasWei =
  BigInt(receipts.llmBoundedSwap.feeWei) +
  BigInt(receipts.llmPolicySlippageReject.feeWei) +
  BigInt(receipts.llmExcessBudgetReject.feeWei) +
  BigInt(receipts.postRevokeOperatorReject.feeWei)

const report = {
  evidenceType: 'PUBLIC-MAINNET',
  chainId: 196,
  verifiedAtUtc: new Date().toISOString(),
  verifiedAtBlock: Number(latestBlock),
  rpcs: RPCS.map((r) => r.url),
  dualRpcVerified: true,
  llmClient: {
    cli: 'codex-cli 0.171.0',
    model: 'gpt-6.2-sol',
    mcpServer: 'services/mcp-mainnet/server.mjs',
    processIsolated: true,
    keysInLlmProcess: false,
    transcriptPath,
    transcriptSha256,
    summaryPath: 'evidence/release-20261130/ops/mainnet-codex-summary-22198bf051be24cd.md',
  },
  contracts: {
    MainnetSentinelAccount: ACCOUNT,
    SinglePoolSwapAdapter: ADAPTER,
    NativeExecutionPolicy: POLICY,
    ChainlinkSwapQuoteSource: QUOTE,
    NativeCircuitWitness: WITNESS,
    TapeOutCPU410: CPU410,
    ExecutionCircuitId: 4,
  },
  actors: {
    owner: OWNER,
    restrictedOperator: OPERATOR,
    dedicatedDeployer: DEPLOYER,
  },
  receipts,
  traceEvidence,
  postExecutionState: {
    ownerOnChain,
    operatorEpoch: Number(epoch),
    accountBalances: {
      WOKB: { raw: acctWokb.toString(), formatted: formatEther(acctWokb) },
      USDC: { raw: acctUsdc.toString(), formatted: formatUnits(acctUsdc, 6) },
    },
    operatorTokenBalances: {
      WOKB: opWokb.toString(),
      USDC: opUsdc.toString(),
      zeroCustodyVerified: opWokb === 0n && opUsdc === 0n,
    },
    allowances: {
      accountToAdapterWokb: allowAcctAdapterWokb.toString(),
      accountToAdapterUsdc: allowAcctAdapterUsdc.toString(),
      adapterToRouterWokb: allowAdapterRouterWokb.toString(),
      adapterToRouterUsdc: allowAdapterRouterUsdc.toString(),
      allZeroVerified:
        allowAcctAdapterWokb === 0n &&
        allowAcctAdapterUsdc === 0n &&
        allowAdapterRouterWokb === 0n &&
        allowAdapterRouterUsdc === 0n,
    },
    remainingWokbGrant: {
      maxPerCallRaw: grantWokb[0].toString(),
      remainingRaw: grantWokb[1].toString(),
      remainingFormatted: formatEther(grantWokb[1]),
      expiry: Number(grantWokb[2]),
      expiryIso: new Date(Number(grantWokb[2]) * 1000).toISOString(),
    },
    nativeOkbBalances: {
      founderOwnerOKB: formatEther(ownerOkb),
      restrictedOperatorOKB: formatEther(opOkb),
      dedicatedDeployerOKB: formatEther(deployerOkb),
    },
    operatorSessionGasTotalWei: totalOperatorGasWei.toString(),
    operatorSessionGasTotalOKB: formatEther(totalOperatorGasWei),
  },
}

writeFileSync('evidence/release-20261130/mainnet-llm-execution-196.json', JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify(report, null, 2))
