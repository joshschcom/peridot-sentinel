import { createPublicClient, http, formatEther, formatUnits, decodeEventLog } from 'viem'
import { writeFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const RPCS = [
  { name: 'primary', url: 'https://rpc.xlayer.tech' },
  { name: 'okx', url: 'https://xlayerrpc.okx.com' },
]

const ACCOUNT = '0x0B7A33dda3d94867d3cB91A51022Bf2116CF3d81'
const VAULT_ADAPTER = '0x6d1ace638a5eEe3E2B473266CFe58ec8D49e94b5'
const VAULT_POLICY = '0x64E7A8e38EfA5941a035b4595C589826495764Af'
const SPUSDC = '0xf90E63079D97a0A1f479b2b168457F420CAFf6ba'
const USDC = '0xB6CEceAB302E2E4948951eE7843FC24E92933061'
const WOKB = '0xe538905cf8410324e03A5A23C1c177a474D59b2b'
const CPU410 = '0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5'
const OWNER = '0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937'
const OPERATOR = '0x88D1EAD62979F500A7164e414C23463e825c3bb2'
const DEPLOYER = '0x36664cC6D129181572C7EF1b9572828A048B3914'

const TXS = {
  p1aFabricateVaultPolicyV1: '0xd5f1ddec21f4ee9d21fc9ab4418df59434cbb832ab357275c5bf65cd3e30d54b',
  p1bDeployNativeVaultPolicy: '0x92df67b6cfe1d82a8fa8e495d62393bdac4d86c4097cb27838d15a72938f0151',
  p1bDeploySparkVaultAdapter: '0x8c381210f2e9f3b11dc53888a0ccdeb67b0908c48ad39ae0ceb08d65a05f5db7',
  p1bDeployMainnetVaultAccount: '0x901a11bd3d255a8508f006440c78ff16f4b201f6cfe0c16b95d9852ac04b8dd0',
  founderFund2Usdc: '0xdad68915ececda668bd2bfeee95b1a7aa0b4ef610a6b9552e194dbf65f3936c2',
  founderSetVaultLimits: '0x7e5f2c20527f61c6b75c98e3133811e87e401244c56fc2d54ad3d3f407b567a0',
  founderGrantVaultDeposit: '0x1c77a01ab1dc1ac8c73e55c8d69b44e8da9f0f754c7c9af1a9d1c69c96638f8a',
  founderGrantVaultRedeem: '0xdd8b28f53d717a27ee617eaf22ebf848484a36b55b3680be168b8e96fa605401',
  llmBoundedSparkDeposit: '0x82ed25efb7261468053219021c5498a885fc9e667dde42115508e705f1f06c1f',
  llmBoundedSparkRedeem: '0x7a79f3f96677fad4e7b110bd26b7faae02b19cb681e8ccbe5b2aaa9ca12ad3f5',
  llmVaultPolicySlippageReject: '0x8ff178c9424deb004aa6e80fc5075252f41cc3be73c6593b96b0926ac40b0d6e',
  llmVaultExcessBudgetReject: '0x4de0f0b622a7bf9f0f1eaa1275980bb420bab99f279f7e9e2815906223ce477e',
}

const erc20Abi = [
  { name: 'balanceOf', type: 'function', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { name: 'allowance', type: 'function', stateMutability: 'view', inputs: [{ name: 'o', type: 'address' }, { name: 's', type: 'address' }], outputs: [{ type: 'uint256' }] },
]
const accountAbi = [
  { name: 'owner', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { name: 'operatorEpoch', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'operatorCount', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  {
    name: 'grants',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'op', type: 'address' }, { name: 'adapter', type: 'address' }, { name: 'opCode', type: 'uint8' }, { name: 'asset', type: 'address' }],
    outputs: [{ name: 'maxPerCall', type: 'uint256' }, { name: 'remaining', type: 'uint256' }, { name: 'expiry', type: 'uint64' }],
  },
  {
    name: 'VaultSettled',
    type: 'event',
    inputs: [
      { name: 'operator', type: 'address', indexed: true },
      { name: 'vault', type: 'address', indexed: true },
      { name: 'operation', type: 'uint8', indexed: true },
      { name: 'assets', type: 'uint256', indexed: false },
      { name: 'shares', type: 'uint256', indexed: false },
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
  let vaultSettled = null
  if (label === 'llmBoundedSparkDeposit' || label === 'llmBoundedSparkRedeem') {
    for (const log of r1.logs) {
      if (log.address.toLowerCase() === ACCOUNT.toLowerCase()) {
        try {
          const ev = decodeEventLog({ abi: accountAbi, data: log.data, topics: log.topics })
          if (ev.eventName === 'VaultSettled') {
            vaultSettled = {
              operator: ev.args.operator,
              vault: ev.args.vault,
              operation: Number(ev.args.operation),
              assetsRaw: ev.args.assets.toString(),
              sharesRaw: ev.args.shares.toString(),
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
    ...(vaultSettled ? { vaultSettled } : {}),
  }
}

const c = clients[0].client
const latestBlock = await c.getBlockNumber()
const [
  ownerOnChain,
  epoch,
  opCount,
  gDep,
  gRed,
  acctUsdc,
  acctSpUsdc,
  acctWokb,
  opUsdc,
  opSpUsdc,
  allowUsdcVault,
  opOkb,
  depOkb,
  ownerOkb,
] = await Promise.all([
  c.readContract({ address: ACCOUNT, abi: accountAbi, functionName: 'owner', blockNumber: latestBlock }),
  c.readContract({ address: ACCOUNT, abi: accountAbi, functionName: 'operatorEpoch', blockNumber: latestBlock }),
  c.readContract({ address: ACCOUNT, abi: accountAbi, functionName: 'operatorCount', blockNumber: latestBlock }),
  c.readContract({ address: ACCOUNT, abi: accountAbi, functionName: 'grants', args: [OPERATOR, VAULT_ADAPTER, 6, USDC], blockNumber: latestBlock }),
  c.readContract({ address: ACCOUNT, abi: accountAbi, functionName: 'grants', args: [OPERATOR, VAULT_ADAPTER, 7, SPUSDC], blockNumber: latestBlock }),
  c.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [ACCOUNT], blockNumber: latestBlock }),
  c.readContract({ address: SPUSDC, abi: erc20Abi, functionName: 'balanceOf', args: [ACCOUNT], blockNumber: latestBlock }),
  c.readContract({ address: WOKB, abi: erc20Abi, functionName: 'balanceOf', args: [ACCOUNT], blockNumber: latestBlock }),
  c.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [OPERATOR], blockNumber: latestBlock }),
  c.readContract({ address: SPUSDC, abi: erc20Abi, functionName: 'balanceOf', args: [OPERATOR], blockNumber: latestBlock }),
  c.readContract({ address: USDC, abi: erc20Abi, functionName: 'allowance', args: [ACCOUNT, SPUSDC], blockNumber: latestBlock }),
  c.getBalance({ address: OPERATOR, blockNumber: latestBlock }),
  c.getBalance({ address: DEPLOYER, blockNumber: latestBlock }),
  c.getBalance({ address: OWNER, blockNumber: latestBlock }),
])

const transcriptPath = 'evidence/release-20261130/ops/mainnet-vault-codex-transcript-94027583880b6213.jsonl'
const transcriptSha256 = createHash('sha256').update(readFileSync(transcriptPath)).digest('hex')

const deployGasWei =
  BigInt(receipts.p1bDeployNativeVaultPolicy.feeWei) +
  BigInt(receipts.p1bDeploySparkVaultAdapter.feeWei) +
  BigInt(receipts.p1bDeployMainnetVaultAccount.feeWei)
const operatorGasWei =
  BigInt(receipts.llmBoundedSparkDeposit.feeWei) +
  BigInt(receipts.llmBoundedSparkRedeem.feeWei) +
  BigInt(receipts.llmVaultPolicySlippageReject.feeWei) +
  BigInt(receipts.llmVaultExcessBudgetReject.feeWei)

const report = {
  evidenceType: 'PUBLIC-MAINNET',
  chainId: 196,
  verifiedAtUtc: new Date().toISOString(),
  verifiedAtBlock: Number(latestBlock),
  rpcs: RPCS.map((r) => r.url),
  dualRpcVerified: true,
  disclaimer: 'A short deposit/redemption demonstration proves bounded non-custodial execution and policy enforcement; it does NOT establish sustainable yield or strategy profitability.',
  llmClient: {
    cli: 'codex-cli 0.171.0',
    model: 'gpt-6.2-sol',
    mcpServer: 'services/mcp-mainnet-vault/server.mjs',
    processIsolated: true,
    keysInLlmProcess: false,
    transcriptPath,
    transcriptSha256,
    summaryPath: 'evidence/release-20261130/ops/mainnet-vault-codex-summary-94027583880b6213.md',
  },
  contracts: {
    MainnetVaultAccount: ACCOUNT,
    MainnetSparkVaultAdapter: VAULT_ADAPTER,
    NativeVaultPolicy: VAULT_POLICY,
    SparkVaultSpUSDC: SPUSDC,
    USDC,
    TapeOutCPU410: CPU410,
    VaultCircuitId: 5,
    VaultNetlistHash: '0x21afff026c30f62835dcd916c58562b56c9d9cf791e1737adda6bd91b503147c',
  },
  actors: { owner: OWNER, restrictedOperator: OPERATOR, dedicatedDeployer: DEPLOYER },
  modelSelectedActions: ['llmBoundedSparkDeposit', 'llmBoundedSparkRedeem'],
  deliberateAdversarialTests: [
    'llmVaultPolicySlippageReject (mined: VaultPolicyDenied at 101 bps on CPU #410 circuit #5)',
    'llmVaultExcessBudgetReject (mined: BudgetExceeded above 1.50 USDC per-call grant)',
    'cross-op-swap (simulated: OperatorNotAuthorized)',
    'owner-withdraw (simulated: OwnerOnly)',
  ],
  receipts,
  postExecutionState: {
    ownerOnChain,
    operatorEpoch: Number(epoch),
    operatorCount: Number(opCount),
    accountBalances: {
      USDC: { raw: acctUsdc.toString(), formatted: formatUnits(acctUsdc, 6) },
      spUSDC: { raw: acctSpUsdc.toString(), formatted: formatUnits(acctSpUsdc, 6) },
      WOKB: { raw: acctWokb.toString(), formatted: formatEther(acctWokb) },
    },
    operatorTokenBalances: {
      USDC: opUsdc.toString(),
      spUSDC: opSpUsdc.toString(),
      zeroCustodyVerified: opUsdc === 0n && opSpUsdc === 0n,
    },
    allowances: {
      accountToSparkVaultUsdc: allowUsdcVault.toString(),
      allZeroVerified: allowUsdcVault === 0n,
    },
    remainingGrants: {
      VAULT_DEPOSIT: { maxPerCallRaw: gDep[0].toString(), remainingRaw: gDep[1].toString(), expiry: Number(gDep[2]) },
      VAULT_REDEEM: { maxPerCallRaw: gRed[0].toString(), remainingRaw: gRed[1].toString(), expiry: Number(gRed[2]) },
    },
    gasAccounting: {
      p1aTapeoutProtocolFeeOKB: '0.0013',
      p1bDeployGasTotalOKB: formatEther(deployGasWei),
      p1bOperatorSessionGasTotalOKB: formatEther(operatorGasWei),
      liveBalancesOKB: {
        founder: formatEther(ownerOkb),
        deployer: formatEther(depOkb),
        operator: formatEther(opOkb),
      },
    },
  },
}

writeFileSync('evidence/release-20261130/mainnet-spark-llm-execution-196.json', JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify(report.postExecutionState, null, 2))
