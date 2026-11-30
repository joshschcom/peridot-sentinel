// Builds a consolidated unsigned X Layer 196 mainnet deployment, funding, and recovery packet (JSON + Markdown).
// Read-only RPC verification ONLY. NEVER reads private keys and NEVER broadcasts any transaction.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  createPublicClient,
  encodeDeployData,
  encodeFunctionData,
  formatEther,
  getAddress,
  getContractAddress,
  http,
  keccak256,
  parseAbi,
  parseEther,
  parseUnits,
  size,
  toHex,
} from 'viem';

const REPO_ROOT = resolve(new URL('../../../..', import.meta.url).pathname);
const PUBLIC_RPC = 'https://rpc.xlayer.tech';

const MAINNET = {
  chainId: 196,
  wokb: getAddress('0xe538905cf8410324e03A5A23C1c177a474D59b2b'),
  usdc: getAddress('0xB6CEceAB302E2E4948951eE7843FC24E92933061'),
  uniV3Router: getAddress('0x4f0C28f5926AFDA16bf2506D5D9e57Ea190f9bcA'),
  uniV3Factory: getAddress('0x4B2ab38DBF28D31D467aA8993f6c2585981D6804'),
  uniV3Pool: getAddress('0x9f73888Fb725A3409548BC8d2e42365AC063E148'),
  usdcFeed: getAddress('0xB8a08c178D96C315FbFB5661ABD208477391BC40'),
  okbFeed: getAddress('0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE'),
  sequencerFeed: getAddress('0x45c2b8C204568A03Dc7A2E32B71D67Fe97F908A9'),
  gasOracle: getAddress('0x420000000000000000000000000000000000000F'),
  tapeout: {
    factory: getAddress('0x1f09DAeFA827f02CBb40967cc91b259763760761'),
    cpu: getAddress('0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5'),
    cpuIndex: 410,
    beacon: getAddress('0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C'),
    implementation: getAddress('0x977f217887E085D298Cb3819cDAD5A0ee35F29B2'),
    components: getAddress('0x3896076BE165d6a7eC2a70CCF6876673fE245007'),
    cpuCodeHash: '0x8c799a18cd8e0d5f5f3c0cec4fbc145e2daf79f70c2b131c09d0f380921db545',
    beaconCodeHash: '0xc7cc9854e1465f48d6d8d6d220c04efa6509939832930be4b04ee7fe86575362',
    implementationCodeHash: '0x7a15c353205e5245f40f5f5524542a982a4bb3b9a28476e4f10845163f941b30',
    executionNetlistHash: '0x898674f49c1caa2e3196f31ce7afe18fa839d6260d5f75ebc4cd2248d266b30b',
  },
};

const { values } = parseArgs({
  options: {
    'circuit-id': { type: 'string' },
    owner: { type: 'string' },
    deployer: { type: 'string' },
    operator: { type: 'string' },
    'owner-nonce': { type: 'string' },
    'deployer-nonce': { type: 'string' },
    'witness-ids': { type: 'string' },
    'wrap-okb': { type: 'string', default: '0.08' },
    'deployer-gas-okb': { type: 'string', default: '0.001' },
    'operator-gas-okb': { type: 'string', default: '0.005' },
    'grant-per-call': { type: 'string', default: '0.05' },
    'grant-cumulative': { type: 'string', default: '0.05' },
    'grant-ttl': { type: 'string', default: '86400' },
    'max-fee-gwei': { type: 'string', default: '0.05' },
    offline: { type: 'boolean', default: false },
    'okb-usd': { type: 'string', default: '84.56' },
    'out-json': { type: 'string', default: 'evidence/release-20261130/contracts/mainnet-deployment-packet.json' },
    'out-md': { type: 'string', default: 'evidence/release-20261130/contracts/mainnet-deployment-packet.md' },
  },
});

assert(values['circuit-id'], 'Missing required --circuit-id <EXECUTION_CIRCUIT_ID>');
assert(values.owner, 'Missing required --owner <FOUNDER_EOA>');
assert(values.operator, 'Missing required --operator <OPERATOR_EOA>');

const executionCircuitId = BigInt(values['circuit-id']);
const owner = getAddress(values.owner);
const deployer = values.deployer ? getAddress(values.deployer) : owner;
const separateDeployer = deployer !== owner;
const operator = getAddress(values.operator);
assert.notEqual(owner, operator, 'Owner and operator must be distinct addresses');
if (separateDeployer) assert.notEqual(deployer, operator, 'Deployer and operator must be distinct addresses');

const wrapWokbWei = parseEther(values['wrap-okb']);
const deployerGasWei = separateDeployer ? parseEther(values['deployer-gas-okb']) : 0n;
const operatorGasWei = parseEther(values['operator-gas-okb']);
const grantPerCallWei = parseEther(values['grant-per-call']);
const grantCumulativeWei = parseEther(values['grant-cumulative']);
const grantTtlSec = BigInt(values['grant-ttl']);
const maxFeePerGasWei = parseUnits(values['max-fee-gwei'], 9);
const priorityFeeWei = 1n;

assert(grantPerCallWei > 0n && grantPerCallWei <= grantCumulativeWei, 'Invalid grant bounds');
assert(wrapWokbWei >= grantCumulativeWei, 'Wrap amount should cover cumulative grant');

const witnessIds = values['witness-ids']
  ? values['witness-ids'].split(',').map((s) => BigInt(s.trim()))
  : null;
if (witnessIds) {
  assert.equal(witnessIds.length, 3, '--witness-ids must be <MARKET_ID>,<ACCOUNT_ID>,<EXECUTION_ID>');
  assert.equal(witnessIds[2], executionCircuitId, 'Witness execution ID must match --circuit-id');
}

function sha256Hex(hexData) {
  const buf = hexData === '0x' ? Buffer.alloc(0) : Buffer.from(hexData.slice(2), 'hex');
  return createHash('sha256').update(buf).digest('hex');
}

function loadArtifact(relPath) {
  return JSON.parse(readFileSync(resolve(REPO_ROOT, 'contracts/expansion/out', relPath), 'utf8'));
}

const erc20Abi = parseAbi([
  'function deposit() payable',
  'function transfer(address to, uint256 amount) returns (bool)',
]);

const sponsorAbi = parseAbi([
  'function isCPU(address cpu) view returns (bool)',
  'function cpuAt(uint256 index) view returns (address)',
  'function implementation() view returns (address)',
  'function circuitInfo(uint256 id) view returns (uint32, uint32, uint32, uint32)',
  'function netlist(uint256 id) view returns (bytes)',
]);

const feedAbi = parseAbi([
  'function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)',
]);

async function main() {
  // 1. Compile all contracts offline so artifacts match exact git commit
  execFileSync(
    'forge',
    [
      'build',
      '--root',
      'contracts/expansion',
      '--offline',
      'src/swap/ChainlinkSwapQuoteSource.sol',
      'src/swap/SinglePoolSwapAdapter.sol',
      'src/mainnet/NativeExecutionPolicy.sol',
      'src/mainnet/MainnetSentinelAccount.sol',
      'src/native7/NativeCircuitWitness.sol',
    ],
    { cwd: REPO_ROOT, stdio: 'inherit' },
  );

  const gitCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT }).toString().trim();
  const gitBranch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: REPO_ROOT }).toString().trim();

  // 2. Read-only live X Layer 196 verification (unless --offline)
  let startNonce;
  let deployerStartNonce;
  let blockNumber = null;
  let blockHash = null;
  let blockTimestamp = BigInt(Math.floor(Date.now() / 1000));
  let baseFeeWei = 20_000_000n;
  let okbPriceUsd = Number(values['okb-usd']);
  let liveCircuitVerified = false;

  if (values.offline) {
    assert(values['owner-nonce'] !== undefined, '--offline requires --owner-nonce <N>');
    startNonce = BigInt(values['owner-nonce']);
    deployerStartNonce = values['deployer-nonce'] !== undefined ? BigInt(values['deployer-nonce']) : startNonce;
  } else {
    const client = createPublicClient({ transport: http(PUBLIC_RPC, { retryCount: 2, timeout: 60_000 }), cacheTime: 0 });
    assert.equal(await client.getChainId(), 196, 'RPC must be X Layer 196');
    const blk = await client.getBlock({ blockTag: 'latest' });
    blockNumber = blk.number;
    blockHash = blk.hash;
    blockTimestamp = blk.timestamp;
    baseFeeWei = blk.baseFeePerGas ?? 20_000_000n;

    const [ownerNonceLive, ownerCode, deployerNonceLive, deployerCode, cpuCode, beaconCode, implCode, liveImpl, isCpu, cpu410, okbRound] =
      await Promise.all([
        client.getTransactionCount({ address: owner, blockNumber: blk.number }),
        client.getCode({ address: owner, blockNumber: blk.number }),
        client.getTransactionCount({ address: deployer, blockNumber: blk.number }),
        client.getCode({ address: deployer, blockNumber: blk.number }),
        client.getCode({ address: MAINNET.tapeout.cpu, blockNumber: blk.number }),
        client.getCode({ address: MAINNET.tapeout.beacon, blockNumber: blk.number }),
        client.getCode({ address: MAINNET.tapeout.implementation, blockNumber: blk.number }),
        client.readContract({ address: MAINNET.tapeout.beacon, abi: sponsorAbi, functionName: 'implementation', blockNumber: blk.number }),
        client.readContract({ address: MAINNET.tapeout.factory, abi: sponsorAbi, functionName: 'isCPU', args: [MAINNET.tapeout.cpu], blockNumber: blk.number }),
        client.readContract({ address: MAINNET.tapeout.factory, abi: sponsorAbi, functionName: 'cpuAt', args: [410n], blockNumber: blk.number }),
        client.readContract({ address: MAINNET.okbFeed, abi: feedAbi, functionName: 'latestRoundData', blockNumber: blk.number }),
      ]);

    const isPlainEOA = !ownerCode || ownerCode === '0x';
    const isEip7702EOA = typeof ownerCode === 'string' && /^0xef0100[0-9a-f]{40}$/i.test(ownerCode);
    assert(isPlainEOA || isEip7702EOA, 'Founder owner must be an EOA (or EIP-7702 delegated EOA)');
    if (separateDeployer) {
      assert(!deployerCode || deployerCode === '0x', 'Dedicated deployer must be a conventional code-free EOA');
    }
    assert.equal(keccak256(cpuCode), MAINNET.tapeout.cpuCodeHash, 'CPU codehash drift on 196');
    assert.equal(keccak256(beaconCode), MAINNET.tapeout.beaconCodeHash, 'Beacon codehash drift on 196');
    assert.equal(keccak256(implCode), MAINNET.tapeout.implementationCodeHash, 'Impl codehash drift on 196');
    assert.equal(getAddress(liveImpl), MAINNET.tapeout.implementation, 'Beacon implementation drift on 196');
    assert.equal(isCpu, true, 'Factory isCPU false');
    assert.equal(getAddress(cpu410), MAINNET.tapeout.cpu, 'Factory cpuAt(410) drift');

    okbPriceUsd = Number(okbRound[1]) / 1e8;
    startNonce = values['owner-nonce'] !== undefined ? BigInt(values['owner-nonce']) : BigInt(ownerNonceLive);
    deployerStartNonce = values['deployer-nonce'] !== undefined ? BigInt(values['deployer-nonce']) : BigInt(deployerNonceLive);

    // Check if executionCircuitId is already fabricated on 196
    try {
      const [dims, nl] = await Promise.all([
        client.readContract({ address: MAINNET.tapeout.cpu, abi: sponsorAbi, functionName: 'circuitInfo', args: [executionCircuitId], blockNumber: blk.number }),
        client.readContract({ address: MAINNET.tapeout.cpu, abi: sponsorAbi, functionName: 'netlist', args: [executionCircuitId], blockNumber: blk.number }),
      ]);
      if (dims[0] === 20 && dims[1] === 1 && dims[2] === 0 && dims[3] === 59 && keccak256(nl) === MAINNET.tapeout.executionNetlistHash) {
        liveCircuitVerified = true;
      }
    } catch {
      liveCircuitVerified = false;
    }
  }

  // 3. Deterministic CREATE addresses for the 4 core contracts (derived from deployer)
  const predictedQuoteSource = getContractAddress({ from: deployer, nonce: deployerStartNonce });
  const predictedSwapAdapter = getContractAddress({ from: deployer, nonce: deployerStartNonce + 1n });
  const predictedExecutionPolicy = getContractAddress({ from: deployer, nonce: deployerStartNonce + 2n });
  const predictedAccount = getContractAddress({ from: deployer, nonce: deployerStartNonce + 3n });

  const artQuote = loadArtifact('ChainlinkSwapQuoteSource.sol/ChainlinkSwapQuoteSource.json');
  const artSwap = loadArtifact('SinglePoolSwapAdapter.sol/SinglePoolSwapAdapter.json');
  const artPolicy = loadArtifact('NativeExecutionPolicy.sol/NativeExecutionPolicy.json');
  const artAccount = loadArtifact('MainnetSentinelAccount.sol/MainnetSentinelAccount.json');
  const artWitness = loadArtifact('NativeCircuitWitness.sol/NativeCircuitWitness.json');

  const quoteArgs = [MAINNET.usdc, MAINNET.wokb, MAINNET.usdcFeed, MAINNET.okbFeed, MAINNET.sequencerFeed];
  const swapArgs = [MAINNET.uniV3Router, MAINNET.uniV3Factory, MAINNET.usdc, MAINNET.wokb, predictedQuoteSource, 86_400n, 500];
  const policyArgs = [executionCircuitId];
  const accountArgs = [owner, predictedSwapAdapter, predictedExecutionPolicy];

  const quoteInit = encodeDeployData({ abi: artQuote.abi, bytecode: artQuote.bytecode.object, args: quoteArgs });
  const swapInit = encodeDeployData({ abi: artSwap.abi, bytecode: artSwap.bytecode.object, args: swapArgs });
  const policyInit = encodeDeployData({ abi: artPolicy.abi, bytecode: artPolicy.bytecode.object, args: policyArgs });
  const accountInit = encodeDeployData({ abi: artAccount.abi, bytecode: artAccount.bytecode.object, args: accountArgs });

  // Gas ceilings (~35% headroom above observed X Layer 196 fork gas from mainnet-pilot-fork.json)
  const GAS = {
    deployQuote: 550_000n,
    deploySwap: 1_400_000n,
    deployPolicy: 750_000n,
    deployAccount: 2_100_000n,
    deployWitness: 700_000n,
    wrapWokb: 80_000n,
    transferWokb: 80_000n,
    fundOperator: 25_000n,
    setGrant: 240_000n,
    revokeAll: 80_000n,
    withdraw: 110_000n,
  };

  const makeTx = ({ id, label, description, nonce, to, value, data, gas, predictedAddress, capitalClass }) => ({
    id,
    label,
    description,
    chainId: '0xc4',
    type: '0x2',
    expectedNonce: nonce.toString(),
    to,
    predictedAddress: predictedAddress ?? null,
    value: toHex(value),
    gas: toHex(gas),
    maxFeePerGas: toHex(maxFeePerGasWei),
    maxPriorityFeePerGas: toHex(priorityFeeWei),
    dataBytes: size(data),
    dataSha256: sha256Hex(data),
    dataKeccak256: keccak256(data),
    capitalClass,
    data,
  });

  const deploymentTransactions = [
    makeTx({
      id: 'TX1_DEPLOY_QUOTE_SOURCE',
      label: 'Deploy ChainlinkSwapQuoteSource',
      description: 'Deploys immutable Chainlink USDC/USD + OKB/USD + Sequencer Uptime quote source.',
      nonce: deployerStartNonce,
      to: null,
      predictedAddress: predictedQuoteSource,
      value: 0n,
      data: quoteInit,
      gas: GAS.deployQuote,
      capitalClass: 'nonrecoverable-gas-only',
    }),
    makeTx({
      id: 'TX2_DEPLOY_SWAP_ADAPTER',
      label: 'Deploy SinglePoolSwapAdapter',
      description: `Deploys immutable Uniswap V3 5bps WOKB/USDC adapter pinned to quote source ${predictedQuoteSource} (maxAge=86400s, hardSlippage=500bps).`,
      nonce: deployerStartNonce + 1n,
      to: null,
      predictedAddress: predictedSwapAdapter,
      value: 0n,
      data: swapInit,
      gas: GAS.deploySwap,
      capitalClass: 'nonrecoverable-gas-only',
    }),
    makeTx({
      id: 'TX3_DEPLOY_EXECUTION_POLICY',
      label: 'Deploy NativeExecutionPolicy',
      description: `Deploys mainnet-only execution policy pinned to TapeOut CPU #410, Beacon, Implementation, codehashes, and EXECUTION circuit #${executionCircuitId}.`,
      nonce: deployerStartNonce + 2n,
      to: null,
      predictedAddress: predictedExecutionPolicy,
      value: 0n,
      data: policyInit,
      gas: GAS.deployPolicy,
      capitalClass: 'nonrecoverable-gas-only',
    }),
    makeTx({
      id: 'TX4_DEPLOY_SENTINEL_ACCOUNT',
      label: 'Deploy MainnetSentinelAccount',
      description: `Deploys standalone founder-owned account (owner=${owner}) pinned to swapAdapter ${predictedSwapAdapter} and executionPolicy ${predictedExecutionPolicy}.`,
      nonce: deployerStartNonce + 3n,
      to: null,
      predictedAddress: predictedAccount,
      value: 0n,
      data: accountInit,
      gas: GAS.deployAccount,
      capitalClass: 'nonrecoverable-gas-only',
    }),
  ];

  const deployerGasFundingTransaction = separateDeployer
    ? makeTx({
        id: 'TX0_FUND_DEPLOYER_GAS',
        label: `Fund dedicated conventional deployer (${deployer.slice(0, 10)}…) with ${values['deployer-gas-okb']} OKB gas`,
        description: `Transfers ${values['deployer-gas-okb']} OKB gas ONLY to conventional code-free deployer ${deployer}. Deployer receives zero custody and zero post-deploy admin authority.`,
        nonce: startNonce,
        to: deployer,
        value: deployerGasWei,
        data: '0x',
        gas: GAS.fundOperator,
        capitalClass: 'recoverable-deployer-gas-reserve',
      })
    : null;

  const grantExpiry = blockTimestamp + grantTtlSec;
  const wrapData = encodeFunctionData({ abi: erc20Abi, functionName: 'deposit' });
  const transferWokbData = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [predictedAccount, wrapWokbWei] });
  const setGrantData = encodeFunctionData({
    abi: artAccount.abi,
    functionName: 'setGrant',
    args: [operator, predictedSwapAdapter, 5, MAINNET.wokb, grantPerCallWei, grantCumulativeWei, grantExpiry],
  });

  const ownerSetupStart = separateDeployer ? startNonce + 1n : startNonce + 4n;
  const fundingAndGrantTransactions = [
    makeTx({
      id: 'TX5_WRAP_WOKB',
      label: `Wrap ${values['wrap-okb']} OKB into WOKB`,
      description: 'Wraps recoverable pilot trading capital into canonical X Layer WOKB in the founder wallet.',
      nonce: ownerSetupStart,
      to: MAINNET.wokb,
      value: wrapWokbWei,
      data: wrapData,
      gas: GAS.wrapWokb,
      capitalClass: 'recoverable-trading-capital',
    }),
    makeTx({
      id: 'TX6_FUND_ACCOUNT_WOKB',
      label: `Fund MainnetSentinelAccount with ${values['wrap-okb']} WOKB`,
      description: `Transfers ${values['wrap-okb']} WOKB into MainnetSentinelAccount (${predictedAccount}). 100% owner-recoverable via withdraw().`,
      nonce: ownerSetupStart + 1n,
      to: MAINNET.wokb,
      value: 0n,
      data: transferWokbData,
      gas: GAS.transferWokb,
      capitalClass: 'recoverable-trading-capital',
    }),
    makeTx({
      id: 'TX7_FUND_OPERATOR_GAS',
      label: `Fund restricted operator (${operator.slice(0, 10)}…) with ${values['operator-gas-okb']} OKB gas`,
      description: `Transfers ${values['operator-gas-okb']} OKB for execution & rejection gas ONLY to isolated restricted operator ${operator}. Operator holds zero trading capital and zero owner authority.`,
      nonce: ownerSetupStart + 2n,
      to: operator,
      value: operatorGasWei,
      data: '0x',
      gas: GAS.fundOperator,
      capitalClass: 'recoverable-operator-gas-reserve',
    }),
    makeTx({
      id: 'TX8_SET_OPERATOR_GRANT',
      label: 'Grant bounded WOKB swap authority to operator',
      description: `Authorizes ${operator} for max ${values['grant-per-call']} WOKB/call, ${values['grant-cumulative']} WOKB cumulative, TTL ${values['grant-ttl']}s.`,
      nonce: ownerSetupStart + 3n,
      to: predictedAccount,
      value: 0n,
      data: setGrantData,
      gas: GAS.setGrant,
      capitalClass: 'nonrecoverable-gas-only',
    }),
  ];

  let optionalWitnessTransaction = null;
  let witnessGasCeiling = 0n;
  if (witnessIds) {
    const witnessNonce = separateDeployer ? deployerStartNonce + 4n : startNonce + 8n;
    const predictedWitness = separateDeployer ? getContractAddress({ from: deployer, nonce: witnessNonce }) : null;
    const witnessInit = encodeDeployData({ abi: artWitness.abi, bytecode: artWitness.bytecode.object, args: witnessIds });
    witnessGasCeiling = GAS.deployWitness;
    optionalWitnessTransaction = makeTx({
      id: 'TX9_OPTIONAL_DEPLOY_WITNESS',
      label: 'Deploy NativeCircuitWitness (separate expenditure approval)',
      description: `Optional standalone read-only witness pinning CPU #410 published circuit IDs [${witnessIds.join(', ')}].`,
      nonce: witnessNonce,
      to: null,
      predictedAddress: predictedWitness,
      value: 0n,
      data: witnessInit,
      gas: GAS.deployWitness,
      capitalClass: 'nonrecoverable-gas-only',
    });
  }

  // Emergency revocation & owner full recovery calldata
  const revokeAllData = encodeFunctionData({ abi: artAccount.abi, functionName: 'revokeAllOperators' });
  const withdrawFullWokbData = encodeFunctionData({ abi: artAccount.abi, functionName: 'withdraw', args: [MAINNET.wokb, wrapWokbWei] });
  const withdraw1UsdcExampleData = encodeFunctionData({ abi: artAccount.abi, functionName: 'withdraw', args: [MAINNET.usdc, 1_000_000n] });

  const deployGasCeiling = GAS.deployQuote + GAS.deploySwap + GAS.deployPolicy + GAS.deployAccount;
  const setupGasCeiling = GAS.wrapWokb + GAS.transferWokb + GAS.fundOperator + GAS.setGrant + (separateDeployer ? GAS.fundOperator : 0n);
  const recoveryGasCeiling = GAS.revokeAll + GAS.withdraw * 2n;
  const totalGasCeiling = deployGasCeiling + setupGasCeiling + recoveryGasCeiling + witnessGasCeiling;

  const nonrecoverableFeesCeilingWei = totalGasCeiling * maxFeePerGasWei;
  const totalWalletCeilingWei = nonrecoverableFeesCeilingWei + wrapWokbWei + operatorGasWei + deployerGasWei;

  const packet = {
    schema: 'peridot-mainnet-deployment-packet-v1',
    status: liveCircuitVerified
      ? 'unsigned-ready-for-founder-review'
      : 'unsigned-provisional-awaiting-d8b-circuit-publication',
    chainId: 196,
    network: 'X Layer Mainnet',
    rpcUrl: PUBLIC_RPC,
    provenance: {
      gitCommit,
      gitBranch,
      compiler: 'solc 0.8.26 (paris, via_ir=true, optimizer_runs=200)',
      generatedAtUtc: new Date().toISOString(),
      upstreamBlock: blockNumber,
      upstreamBlockHash: blockHash,
      upstreamBaseFeeWei: baseFeeWei,
      liveExecutionCircuitVerifiedOn196: liveCircuitVerified,
      packetHash: null,
    },
    actors: {
      owner,
      deployer,
      separateDeployer,
      operator,
      expectedOwnerStartNonce: startNonce.toString(),
      expectedDeployerStartNonce: deployerStartNonce.toString(),
    },
    tapeout: {
      ...MAINNET.tapeout,
      executionCircuitId: executionCircuitId.toString(),
      witnessCircuitIds: witnessIds ? witnessIds.map(String) : null,
    },
    pinnedDependencies: {
      wokb: MAINNET.wokb,
      usdc: MAINNET.usdc,
      uniV3Router: MAINNET.uniV3Router,
      uniV3Factory: MAINNET.uniV3Factory,
      uniV3Pool: MAINNET.uniV3Pool,
      usdcFeed: MAINNET.usdcFeed,
      okbFeed: MAINNET.okbFeed,
      sequencerFeed: MAINNET.sequencerFeed,
    },
    artifacts: {
      ChainlinkSwapQuoteSource: {
        predictedAddress: predictedQuoteSource,
        constructorArgs: quoteArgs,
        creationBytes: size(quoteInit),
        creationHashKeccak256: keccak256(quoteInit),
        creationHashSha256: sha256Hex(quoteInit),
        compilerRuntimeHash: keccak256(artQuote.deployedBytecode.object),
      },
      SinglePoolSwapAdapter: {
        predictedAddress: predictedSwapAdapter,
        constructorArgs: swapArgs,
        creationBytes: size(swapInit),
        creationHashKeccak256: keccak256(swapInit),
        creationHashSha256: sha256Hex(swapInit),
        compilerRuntimeHash: keccak256(artSwap.deployedBytecode.object),
      },
      NativeExecutionPolicy: {
        predictedAddress: predictedExecutionPolicy,
        constructorArgs: policyArgs,
        creationBytes: size(policyInit),
        creationHashKeccak256: keccak256(policyInit),
        creationHashSha256: sha256Hex(policyInit),
        compilerRuntimeHash: keccak256(artPolicy.deployedBytecode.object),
      },
      MainnetSentinelAccount: {
        predictedAddress: predictedAccount,
        constructorArgs: accountArgs,
        creationBytes: size(accountInit),
        creationHashKeccak256: keccak256(accountInit),
        creationHashSha256: sha256Hex(accountInit),
        compilerRuntimeHash: keccak256(artAccount.deployedBytecode.object),
      },
      ...(optionalWitnessTransaction
        ? {
            NativeCircuitWitness: {
              predictedAddress: optionalWitnessTransaction.predictedAddress,
              constructorArgs: witnessIds,
              creationBytes: optionalWitnessTransaction.dataBytes,
              creationHashKeccak256: optionalWitnessTransaction.dataKeccak256,
              creationHashSha256: optionalWitnessTransaction.dataSha256,
              compilerRuntimeHash: keccak256(artWitness.deployedBytecode.object),
            },
          }
        : {}),
    },
    deployerGasFundingTransaction,
    deploymentTransactions,
    fundingAndGrantTransactions,
    optionalWitnessTransaction,
    economics: {
      okbUsdReference: okbPriceUsd,
      maxFeePerGasWei: maxFeePerGasWei.toString(),
      deployGasCeiling: deployGasCeiling.toString(),
      setupGasCeiling: setupGasCeiling.toString(),
      recoveryGasCeiling: recoveryGasCeiling.toString(),
      witnessGasCeiling: witnessGasCeiling.toString(),
      totalGasCeiling: totalGasCeiling.toString(),
      nonrecoverableFeesCeilingWei: nonrecoverableFeesCeilingWei.toString(),
      nonrecoverableFeesCeilingOKB: formatEther(nonrecoverableFeesCeilingWei),
      nonrecoverableFeesCeilingUSD: Number((Number(formatEther(nonrecoverableFeesCeilingWei)) * okbPriceUsd).toFixed(4)),
      recoverableTradingCapitalWei: wrapWokbWei.toString(),
      recoverableTradingCapitalWOKB: formatEther(wrapWokbWei),
      recoverableTradingCapitalUSD: Number((Number(formatEther(wrapWokbWei)) * okbPriceUsd).toFixed(2)),
      recoverableDeployerGasWei: deployerGasWei.toString(),
      recoverableDeployerGasOKB: formatEther(deployerGasWei),
      recoverableDeployerGasUSD: Number((Number(formatEther(deployerGasWei)) * okbPriceUsd).toFixed(4)),
      recoverableOperatorGasWei: operatorGasWei.toString(),
      recoverableOperatorGasOKB: formatEther(operatorGasWei),
      recoverableOperatorGasUSD: Number((Number(formatEther(operatorGasWei)) * okbPriceUsd).toFixed(2)),
      totalWalletCeilingWei: totalWalletCeilingWei.toString(),
      totalWalletCeilingOKB: formatEther(totalWalletCeilingWei),
      totalWalletCeilingUSD: Number((Number(formatEther(totalWalletCeilingWei)) * okbPriceUsd).toFixed(2)),
      grantPolicy: {
        maxPerCallWOKB: values['grant-per-call'],
        cumulativeLimitWOKB: values['grant-cumulative'],
        expiryTimestamp: grantExpiry.toString(),
        ttlSeconds: grantTtlSec.toString(),
      },
    },
    emergencyAndRecovery: {
      account: predictedAccount,
      revokeAllOperators: {
        to: predictedAccount,
        selector: revokeAllData.slice(0, 10),
        data: revokeAllData,
        gas: toHex(GAS.revokeAll),
        maxFeePerGas: toHex(maxFeePerGasWei),
        maxPriorityFeePerGas: toHex(priorityFeeWei),
      },
      withdrawFullWokbExample: {
        to: predictedAccount,
        selector: withdrawFullWokbData.slice(0, 10),
        asset: MAINNET.wokb,
        amountWei: wrapWokbWei.toString(),
        data: withdrawFullWokbData,
        gas: toHex(GAS.withdraw),
      },
      withdrawUsdcTemplate: {
        to: predictedAccount,
        selector: withdraw1UsdcExampleData.slice(0, 10),
        asset: MAINNET.usdc,
        example1UsdcData: withdraw1UsdcExampleData,
        gas: toHex(GAS.withdraw),
      },
    },
  };

  const canonicalForHash = JSON.stringify(packet, (_, v) => (typeof v === 'bigint' ? v.toString() : v));
  packet.provenance.packetHash = '0x' + createHash('sha256').update(canonicalForHash).digest('hex');

  const outJsonPath = resolve(REPO_ROOT, values['out-json']);
  const outMdPath = resolve(REPO_ROOT, values['out-md']);
  mkdirSync(dirname(outJsonPath), { recursive: true });
  mkdirSync(dirname(outMdPath), { recursive: true });

  writeFileSync(
    outJsonPath,
    JSON.stringify(packet, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n',
  );

  const md = [
    '# Peridot Mainnet Swap Pilot — Consolidated Unsigned Deployment Packet (X Layer 196)',
    '',
    `- **Status**: \`${packet.status}\``,
    `- **Packet SHA-256**: \`${packet.provenance.packetHash}\``,
    `- **Git Commit / Branch**: \`${gitCommit}\` (\`${gitBranch}\`)`,
    `- **Compiler**: \`${packet.provenance.compiler}\``,
    `- **Upstream X Layer 196 Block**: \`${blockNumber ?? 'offline'}\` (\`${blockHash ?? 'n/a'}\`)`,
    `- **Live EXECUTION Circuit #${executionCircuitId} Verified on 196**: \`${liveCircuitVerified}\``,
    '',
    '## Actors & Deterministic Nonce Sequence',
    `- **Founder Owner EOA**: \`${owner}\` (expected starting nonce \`${startNonce}\`)`,
    `- **Bounded Operator EOA**: \`${operator}\``,
    '',
    '## Predicted Deployed Contracts (4-Tx Core Stack)',
    '| Tx | Nonce | Contract | Predicted Address | Creation Bytes | Creation SHA-256 | Gas Ceiling |',
    '|---|---:|---|---|---:|---|---:|',
    ...deploymentTransactions.map(
      (t, idx) =>
        `| ${idx + 1} | ${t.expectedNonce} | \`${t.label.replace('Deploy ', '')}\` | \`${t.predictedAddress}\` | ${t.dataBytes} | \`${t.dataSha256}\` | ${BigInt(t.gas).toString()} |`,
    ),
    ...(optionalWitnessTransaction
      ? [
          `| Optional | ${optionalWitnessTransaction.expectedNonce} | \`NativeCircuitWitness\` | \`${optionalWitnessTransaction.predictedAddress}\` | ${optionalWitnessTransaction.dataBytes} | \`${optionalWitnessTransaction.dataSha256}\` | ${BigInt(optionalWitnessTransaction.gas).toString()} |`,
        ]
      : []),
    '',
    '## Capital & Fee Split (Strict Separation)',
    `- **Nonrecoverable gas fees ceiling (at ${values['max-fee-gwei']} gwei maxFee)**: \`${packet.economics.nonrecoverableFeesCeilingOKB} OKB\` (~\`$${packet.economics.nonrecoverableFeesCeilingUSD}\`) covering all 4 deploys + wrap/transfer/grant + emergency revoke + 2 recovery withdraws${optionalWitnessTransaction ? ' + optional witness deploy' : ''}.`,
    `- **Recoverable trading capital**: \`${packet.economics.recoverableTradingCapitalWOKB} WOKB\` (~\`$${packet.economics.recoverableTradingCapitalUSD}\`) — 100% owner-recoverable via \`MainnetSentinelAccount.withdraw()\`.`,
    `- **Total founder wallet funding ceiling**: \`${packet.economics.totalWalletCeilingOKB} OKB\` (~\`$${packet.economics.totalWalletCeilingUSD}\`).`,
    '',
    '## Funding & Operator Grant Sequence',
    ...fundingAndGrantTransactions.map(
      (t, idx) =>
        `${idx + 5}. **${t.label}** (nonce \`${t.expectedNonce}\`, to \`${t.to}\`, value \`${formatEther(BigInt(t.value))} OKB\`, gas \`${BigInt(t.gas)}\`, sha256 \`${t.dataSha256}\`)`,
    ),
    '',
    '## Emergency Stop & Owner Full Recovery Calldata',
    `- **O(1) Emergency Stop (\`revokeAllOperators()\`)**: to \`${predictedAccount}\`, data \`${revokeAllData}\``,
    `- **Withdraw Full WOKB Example**: to \`${predictedAccount}\`, data \`${withdrawFullWokbData}\``,
    `- **Withdraw USDC Selector**: \`${withdraw1UsdcExampleData.slice(0, 10)}\` (e.g. 1 USDC: \`${withdraw1UsdcExampleData}\`)`,
    '',
    '## Signing Tool',
    'Serve the repo root locally and open `contracts/expansion/script/mainnet/pilot-sign-template.html` (or copy to `docs/coordination/mainnet-pilot-sign.html`) to sign step-by-step with OKX Wallet.',
    '',
  ].join('\n');

  writeFileSync(outMdPath, md);
  console.log(`Wrote JSON packet: ${outJsonPath}`);
  console.log(`Wrote Markdown packet: ${outMdPath}`);
  console.log(`Packet SHA-256: ${packet.provenance.packetHash}`);
  console.log(`Predicted MainnetSentinelAccount: ${predictedAccount}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
