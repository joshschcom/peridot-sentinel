// Generates the UNSIGNED mainnet deployment packet for UserMainnetPortfolioAccount (EIP-1167 impl)
// + MainnetAccountFactory on X Layer Mainnet (196). Strictly read-only — sends ZERO transactions.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  createPublicClient,
  encodeDeployData,
  formatEther,
  getAddress,
  getContractAddress,
  http,
  keccak256,
} from 'viem';

const REPO_ROOT = resolve(new URL('../../../..', import.meta.url).pathname);
const RPC = 'https://rpc.xlayer.tech';
const DEPLOYER = getAddress('0x36664cC6D129181572C7EF1b9572828A048B3914');
const FOUNDER_ADMIN = getAddress('0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937');

const LIVE_DEPS = {
  swapAdapter: getAddress('0xEccBcD919d9A229CFb69D0a06696A2FAc7D9fC66'),
  executionPolicy: getAddress('0x5d27B559D483b56D674929958015c1A8D24eFb48'),
  sparkAdapter: getAddress('0x6d1ace638a5eEe3E2B473266CFe58ec8D49e94b5'),
  sparkPolicy: getAddress('0x64E7A8e38EfA5941a035b4595C589826495764Af'),
  aaveAdapter: getAddress('0x756Ee54795Ac1A7D03c73a7B7Bf1AAdE2BAB3eaB'),
  aavePolicy: getAddress('0x9706B667D05FCde7F92157e6A2957F8593013FD1'),
};
const INITIAL_MAX_ACCOUNTS = 10n;

const sha256Hex = (hex) => createHash('sha256').update(Buffer.from(hex.slice(2), 'hex')).digest('hex');

const implArt = JSON.parse(
  readFileSync(resolve(REPO_ROOT, 'contracts/expansion/out/UserMainnetPortfolioAccount.sol/UserMainnetPortfolioAccount.json'), 'utf8'),
);
const factoryArt = JSON.parse(
  readFileSync(resolve(REPO_ROOT, 'contracts/expansion/out/MainnetAccountFactory.sol/MainnetAccountFactory.json'), 'utf8'),
);

const client = createPublicClient({ transport: http(RPC) });
const [block, nonce, deployerBal, deployerCode] = await Promise.all([
  client.getBlock({ blockTag: 'latest' }),
  client.getTransactionCount({ address: DEPLOYER }),
  client.getBalance({ address: DEPLOYER }),
  client.getCode({ address: DEPLOYER }),
]);

const predictedImpl = getContractAddress({ from: DEPLOYER, nonce: BigInt(nonce) });
const predictedFactory = getContractAddress({ from: DEPLOYER, nonce: BigInt(nonce + 1) });

const implData = encodeDeployData({
  abi: implArt.abi,
  bytecode: implArt.bytecode.object,
  args: [LIVE_DEPS],
});
const factoryData = encodeDeployData({
  abi: factoryArt.abi,
  bytecode: factoryArt.bytecode.object,
  args: [FOUNDER_ADMIN, predictedImpl, INITIAL_MAX_ACCOUNTS],
});

const maxFeePerGas = 50_000_000n; // 0.05 gwei ceiling
const implGasLimit = 5_000_000n;
const factoryGasLimit = 800_000n;
const totalCeilingWei = (implGasLimit + factoryGasLimit) * maxFeePerGas;

const packet = {
  schema: 'peridot-mainnet-user-factory-packet-v1',
  status: 'unsigned-awaiting-founder-approval',
  label: 'UNSIGNED-MAINNET-PROPOSAL',
  chainId: 196,
  network: 'X Layer Mainnet',
  generatedAtUtc: new Date().toISOString(),
  liveSnapshot: {
    blockNumber: block.number.toString(),
    blockHash: block.hash,
    deployer: DEPLOYER,
    deployerCodeFree: !deployerCode || deployerCode === '0x',
    deployerNonce: nonce,
    deployerBalanceOKB: formatEther(deployerBal),
    founderAdmin: FOUNDER_ADMIN,
  },
  newNandRequired: 0,
  newTapeoutFeeOKB: '0',
  reusedLiveInfrastructure: {
    ...LIVE_DEPS,
    tapeoutCpu410: '0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5',
    reusedCircuits: ['#4 Execution V2 (59 NAND)', '#5 Spark Vault V1 (66 NAND)', '#6 Aave Lending V1 (58 NAND)'],
  },
  rolloutControls: {
    betaAllowlistEnabledInitially: true,
    initialMaxAccounts: INITIAL_MAX_ACCOUNTS.toString(),
    adminAuthorityOverUserAccounts: 'NONE (cannot access funds, grants, or recovery on any clone)',
    perUserCloneGasEstimate: '~105,000 gas (< 0.000003 OKB at 0.02 gwei)',
  },
  predictedAddresses: {
    UserMainnetPortfolioAccountImpl: predictedImpl,
    MainnetAccountFactory: predictedFactory,
  },
  budgetCeiling: {
    maxFeePerGasWei: maxFeePerGas.toString(),
    totalGasCeiling: (implGasLimit + factoryGasLimit).toString(),
    totalCeilingWei: totalCeilingWei.toString(),
    totalCeilingOKB: formatEther(totalCeilingWei),
    extraDeployerFundingNeededOKB: '0',
    existingDeployerCoversCeiling: deployerBal >= totalCeilingWei,
  },
  unsignedTransactions: [
    {
      id: 'FACTORY_TX1_DEPLOY_USER_ACCOUNT_IMPL',
      label: 'Deploy immutable UserMainnetPortfolioAccount EIP-1167 implementation (owner locked 0x...dEaD)',
      chainId: '0xc4',
      from: DEPLOYER,
      expectedNonce: String(nonce),
      to: null,
      predictedAddress: predictedImpl,
      value: '0x0',
      gasLimit: implGasLimit.toString(),
      maxFeePerGas: maxFeePerGas.toString(),
      dataBytes: (implData.length - 2) / 2,
      dataSha256: sha256Hex(implData),
      dataKeccak256: keccak256(implData),
    },
    {
      id: 'FACTORY_TX2_DEPLOY_MAINNET_ACCOUNT_FACTORY',
      label: 'Deploy MainnetAccountFactory (admin=founder, capped beta maxAccounts=10)',
      chainId: '0xc4',
      from: DEPLOYER,
      expectedNonce: String(nonce + 1),
      to: null,
      predictedAddress: predictedFactory,
      value: '0x0',
      gasLimit: factoryGasLimit.toString(),
      maxFeePerGas: maxFeePerGas.toString(),
      dataBytes: (factoryData.length - 2) / 2,
      dataSha256: sha256Hex(factoryData),
      dataKeccak256: keccak256(factoryData),
    },
  ],
};

const outPath = resolve(REPO_ROOT, 'evidence/release-20261130/contracts/mainnet-factory-packet.json');
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(packet, null, 2) + '\n');
console.log(JSON.stringify(packet, null, 2));
