// Deterministic conventional-EOA deployer & dual-RPC verifier for P2 Aave V3 USDC (X Layer 196).
// Defaults to READ-ONLY pre-flight check (NEVER sends any transaction without explicit --broadcast,
// CONFIRM_AAVE_P2_DEPLOY=1, --p2a-tx <finalizedFabricationHash>, and chmod-600 DEPLOYER_KEY_FILE).
// Mirrors deploy-spark-p1.mjs security discipline strictly.
// NEVER reads or logs private keys during pre-flight; in --broadcast mode loads chmod-600 key from
// DEPLOYER_KEY_FILE (or MAINNET_DEPLOYER_KEY_FILE) and clears raw string immediately.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  defineChain,
  encodeAbiParameters,
  formatEther,
  getAddress,
  getContractAddress,
  http,
  keccak256,
  parseAbi,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const REPO_ROOT = resolve(new URL('../../../..', import.meta.url).pathname);
const PRIMARY_RPC = 'https://rpc.xlayer.tech';
const SECONDARY_RPC = 'https://xlayerrpc.okx.com';

const { values } = parseArgs({
  options: {
    packet: { type: 'string', default: 'evidence/release-20261130/contracts/mainnet-aave-packet.json' },
    manifest: { type: 'string', default: 'packages/chain-config/expansion/deployments/mainnet-aave-196.json' },
    out: { type: 'string', default: 'evidence/release-20261130/contracts/mainnet-aave-deployment-196.json' },
    'p2a-tx': { type: 'string' },
    broadcast: { type: 'boolean', default: false },
    'require-ready': { type: 'boolean', default: false },
  },
});

const packetPath = resolve(REPO_ROOT, values.packet);
const manifestPath = resolve(REPO_ROOT, values.manifest);
const outPath = resolve(REPO_ROOT, values.out);

const packet = JSON.parse(readFileSync(packetPath, 'utf8'));
assert.equal(packet.schema, 'peridot-mainnet-aave-p2-packet-v1');
assert.equal(packet.chainId, 196);

const sha256Hex = (hexData) =>
  createHash('sha256').update(hexData === '0x' ? Buffer.alloc(0) : Buffer.from(hexData.slice(2), 'hex')).digest('hex');

const p2bTxs = packet.proposalP2B_ContractDeployment.transactions;
assert.equal(p2bTxs.length, 3, 'Expected exactly 3 P2-B deployment transactions');
for (const tx of p2bTxs) {
  assert.equal(sha256Hex(tx.data), tx.dataSha256, `SHA-256 mismatch on ${tx.id}`);
  assert.equal(tx.to, null, `Expected CREATE deployment on ${tx.id}`);
  assert.equal(BigInt(tx.value), 0n, `Expected 0 value on ${tx.id}`);
  assert.equal(tx.chainId, '0xc4', `Expected X Layer 196 chainId on ${tx.id}`);
}

const EXPECTED_DEPLOYER = getAddress(packet.actors.deployer.address);
const EXPECTED_OWNER = getAddress(packet.actors.founder.address);
const EXPECTED_NONCE = 8n;
const EXPECTED_CIRCUIT_ID = 6n;
const EXPECTED_AAVE_NETLIST_HASH = packet.proposalP2A_TapeOutCircuitFabrication.netlistHash.toLowerCase();
const EXPECTED_GATES = 58;
const CPU_ADDR = getAddress('0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5');

const AAVE_PROVIDER = getAddress(packet.aaveV3LiveInspection.provider);
const AAVE_DATA_PROVIDER = getAddress(packet.aaveV3LiveInspection.dataProvider);
const AAVE_POOL = getAddress(packet.aaveV3LiveInspection.pool);
const AAVE_POOL_IMPL = getAddress(packet.aaveV3LiveInspection.poolImplementation);
const USDC = getAddress(packet.aaveV3LiveInspection.usdc);
const AAVE_ATOKEN = getAddress(packet.aaveV3LiveInspection.aToken);

// Re-verify deterministic CREATE addresses from (EXPECTED_DEPLOYER, nonce 8, 9, 10)
const predicted = {
  NativeAavePolicy: getContractAddress({ from: EXPECTED_DEPLOYER, nonce: EXPECTED_NONCE }),
  MainnetAaveV3Adapter: getContractAddress({ from: EXPECTED_DEPLOYER, nonce: EXPECTED_NONCE + 1n }),
  MainnetAaveAccount: getContractAddress({ from: EXPECTED_DEPLOYER, nonce: EXPECTED_NONCE + 2n }),
};
assert.equal(predicted.NativeAavePolicy, getAddress(packet.proposalP2B_ContractDeployment.predictedAddresses.NativeAavePolicy));
assert.equal(predicted.MainnetAaveV3Adapter, getAddress(packet.proposalP2B_ContractDeployment.predictedAddresses.MainnetAaveV3Adapter));
assert.equal(predicted.MainnetAaveAccount, getAddress(packet.proposalP2B_ContractDeployment.predictedAddresses.MainnetAaveAccount));

const cpuAbi = parseAbi([
  'event TapedOut(uint256 indexed circuitId, address indexed author, uint32 gateCount, uint32 nState)',
  'function nextId() view returns (uint256)',
  'function circuitInfo(uint256 id) view returns (uint32, uint32, uint32, uint32)',
  'function netlist(uint256 id) view returns (bytes)',
  'function eval(uint256 id, bytes inputs) view returns (bytes)',
]);

const BOUNDARY_PARITY_VECTORS = [
  { label: 'AAVE_SUPPLY (op=9) 0 bps allow', inputs: '0xf90000', expected: '0x01' },
  { label: 'AAVE_SUPPLY (op=9) 100 bps allow', inputs: '0xf96400', expected: '0x01' },
  { label: 'AAVE_SUPPLY (op=9) 101 bps deny', inputs: '0xf96500', expected: '0x00' },
  { label: 'AAVE_WITHDRAW (op=10) 0 bps allow', inputs: '0xfa0000', expected: '0x01' },
  { label: 'AAVE_WITHDRAW (op=10) 100 bps allow', inputs: '0xfa6400', expected: '0x01' },
  { label: 'AAVE_WITHDRAW (op=10) 101 bps deny', inputs: '0xfa6500', expected: '0x00' },
  { label: 'SWAP op=5 deny (isolation)', inputs: '0xf50000', expected: '0x00' },
  { label: 'VAULT_DEPOSIT op=6 deny (isolation)', inputs: '0xf60000', expected: '0x00' },
  { label: 'VAULT_REDEEM op=7 deny (isolation)', inputs: '0xf70000', expected: '0x00' },
  { label: 'BORROW op=11 deny (zero-borrowing)', inputs: '0xfb0000', expected: '0x00' },
  { label: 'AAVE_SUPPLY missing safety check bit deny', inputs: '0xe90000', expected: '0x00' },
  { label: 'AAVE_SUPPLY reserved bit 18 deny', inputs: '0xf90004', expected: '0x00' },
];

const aavePolicyAbi = parseAbi([
  'function circuitId() view returns (uint256)',
  'function NETLIST_HASH() view returns (bytes32)',
  'function GATE_COUNT() view returns (uint32)',
  'function checkRuntime() view',
  'function enforceAave(uint8, uint8, uint16) view',
]);
const aaveAdapterAbi = parseAbi([
  'function provider() view returns (address)',
  'function dataProvider() view returns (address)',
  'function pool() view returns (address)',
  'function poolImplementation() view returns (address)',
  'function asset() view returns (address)',
  'function aToken() view returns (address)',
  'function checkIdentity() view',
]);
const aaveAccountAbi = parseAbi([
  'function owner() view returns (address)',
  'function aaveAdapter() view returns (address)',
  'function aavePolicy() view returns (address)',
  'function pool() view returns (address)',
  'function asset() view returns (address)',
  'function aToken() view returns (address)',
]);

const xlayerChain = defineChain({
  id: 196,
  name: 'X Layer Mainnet',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: [PRIMARY_RPC] } },
});

const primaryClient = createPublicClient({ chain: xlayerChain, transport: http(PRIMARY_RPC, { retryCount: 2, timeout: 45_000 }), cacheTime: 0 });
const secondaryClient = createPublicClient({ chain: xlayerChain, transport: http(SECONDARY_RPC, { retryCount: 2, timeout: 45_000 }), cacheTime: 0 });

async function resolveConfirmedCircuitFromReceipt(hash) {
  const [r1, r2] = await Promise.all([
    primaryClient.getTransactionReceipt({ hash }),
    secondaryClient.getTransactionReceipt({ hash }),
  ]);
  assert.equal(r1.status, 'success', `P2-A fabrication tx reverted (${hash})`);
  assert.equal(r1.blockNumber, r2.blockNumber, 'Dual-RPC blockNumber mismatch on P2-A receipt');
  assert.equal(r1.blockHash, r2.blockHash, 'Dual-RPC blockHash mismatch on P2-A receipt');

  let confirmedId = null;
  for (const log of r1.logs) {
    if (getAddress(log.address) !== CPU_ADDR) continue;
    try {
      const ev = decodeEventLog({ abi: cpuAbi, data: log.data, topics: log.topics });
      if (ev.eventName === 'TapedOut') {
        assert.equal(getAddress(ev.args.author), EXPECTED_OWNER, 'Unexpected TapedOut author');
        assert.equal(ev.args.gateCount, EXPECTED_GATES);
        assert.equal(ev.args.nState, 0);
        confirmedId = BigInt(ev.args.circuitId);
      }
    } catch {}
  }
  assert(confirmedId !== null, `No CPU #410 TapedOut event found in P2-A receipt ${hash}`);

  // Verify netlist + live native CPU #410 output parity across all boundary vectors on both RPCs
  for (const [label, client] of [[PRIMARY_RPC, primaryClient], [SECONDARY_RPC, secondaryClient]]) {
    const [dims, nl] = await Promise.all([
      client.readContract({ address: CPU_ADDR, abi: cpuAbi, functionName: 'circuitInfo', args: [confirmedId] }),
      client.readContract({ address: CPU_ADDR, abi: cpuAbi, functionName: 'netlist', args: [confirmedId] }),
    ]);
    assert.deepEqual(dims, [20, 1, 0, EXPECTED_GATES], `${label}: circuitInfo mismatch for #${confirmedId}`);
    assert.equal(keccak256(nl).toLowerCase(), EXPECTED_AAVE_NETLIST_HASH, `${label}: netlistHash mismatch for #${confirmedId}`);
    for (const v of BOUNDARY_PARITY_VECTORS) {
      const out = await client.readContract({ address: CPU_ADDR, abi: cpuAbi, functionName: 'eval', args: [confirmedId, v.inputs] });
      assert.equal(out.toLowerCase(), v.expected, `${label}: parity failure on ${v.label} (got ${out}, expected ${v.expected})`);
    }
  }
  return { confirmedId, receiptBlock: r1.blockNumber.toString(), receiptBlockHash: r1.blockHash };
}

async function preflightCheck(client) {
  assert.equal(await client.getChainId(), 196, 'RPC is not X Layer 196');
  const blk = await client.getBlock({ blockTag: 'latest' });
  const bn = blk.number;

  const [deployerCode, deployerNonce, deployerBal, cpuNextId] = await Promise.all([
    client.getCode({ address: EXPECTED_DEPLOYER, blockNumber: bn }),
    client.getTransactionCount({ address: EXPECTED_DEPLOYER, blockNumber: bn }),
    client.getBalance({ address: EXPECTED_DEPLOYER, blockNumber: bn }),
    client.readContract({ address: CPU_ADDR, abi: cpuAbi, functionName: 'nextId', blockNumber: bn }),
  ]);

  let circuit6Published = false;
  let circuit6Dims = null;
  let circuit6NetlistHash = null;
  if (cpuNextId >= EXPECTED_CIRCUIT_ID) {
    try {
      const [dims, nl] = await Promise.all([
        client.readContract({ address: CPU_ADDR, abi: cpuAbi, functionName: 'circuitInfo', args: [EXPECTED_CIRCUIT_ID], blockNumber: bn }),
        client.readContract({ address: CPU_ADDR, abi: cpuAbi, functionName: 'netlist', args: [EXPECTED_CIRCUIT_ID], blockNumber: bn }),
      ]);
      circuit6Dims = dims;
      circuit6NetlistHash = keccak256(nl).toLowerCase();
      circuit6Published =
        dims[0] === 20 && dims[1] === 1 && dims[2] === 0 && dims[3] === EXPECTED_GATES && circuit6NetlistHash === EXPECTED_AAVE_NETLIST_HASH;
    } catch {
      circuit6Published = false;
    }
  }

  const ceilingWei = p2bTxs.reduce((acc, tx) => acc + BigInt(tx.gas) * BigInt(tx.maxFeePerGas), 0n);
  const deployerCodeFree = !deployerCode || deployerCode === '0x';
  const nonceMatches = BigInt(deployerNonce) === EXPECTED_NONCE;
  const balanceCoversCeiling = deployerBal >= ceilingWei;

  return {
    blockNumber: bn.toString(),
    blockHash: blk.hash,
    cpuNextId: cpuNextId.toString(),
    circuit6Published,
    circuit6Dims,
    circuit6NetlistHash,
    deployer: EXPECTED_DEPLOYER,
    deployerCodeFree,
    deployerNonce,
    expectedNonce: Number(EXPECTED_NONCE),
    nonceMatches,
    deployerBalanceOKB: formatEther(deployerBal),
    ceilingOKB: formatEther(ceilingWei),
    balanceCoversCeiling,
    predictedAddresses: predicted,
    readyToBroadcast: circuit6Published && deployerCodeFree && nonceMatches && balanceCoversCeiling,
  };
}

async function verifyDeploymentOnRpc(label, client, addrs, confirmedCircuitId) {
  assert.equal(await client.getChainId(), 196, `${label}: wrong chainId`);
  const runtimeHashes = {};
  for (const [name, addr] of Object.entries(addrs)) {
    const code = await client.getCode({ address: addr });
    assert(code && code !== '0x', `${label}: ${name} has no runtime code at ${addr}`);
    runtimeHashes[name] = keccak256(code);
  }
  const [
    cid,
    nlHash,
    gateCount,
    adpProv,
    adpDataProv,
    adpPool,
    adpPoolImpl,
    adpAsset,
    adpAToken,
    liveOwner,
    liveAdp,
    livePol,
    acctPool,
    acctAsset,
    acctAToken,
  ] = await Promise.all([
    client.readContract({ address: addrs.NativeAavePolicy, abi: aavePolicyAbi, functionName: 'circuitId' }),
    client.readContract({ address: addrs.NativeAavePolicy, abi: aavePolicyAbi, functionName: 'NETLIST_HASH' }),
    client.readContract({ address: addrs.NativeAavePolicy, abi: aavePolicyAbi, functionName: 'GATE_COUNT' }),
    client.readContract({ address: addrs.MainnetAaveV3Adapter, abi: aaveAdapterAbi, functionName: 'provider' }),
    client.readContract({ address: addrs.MainnetAaveV3Adapter, abi: aaveAdapterAbi, functionName: 'dataProvider' }),
    client.readContract({ address: addrs.MainnetAaveV3Adapter, abi: aaveAdapterAbi, functionName: 'pool' }),
    client.readContract({ address: addrs.MainnetAaveV3Adapter, abi: aaveAdapterAbi, functionName: 'poolImplementation' }),
    client.readContract({ address: addrs.MainnetAaveV3Adapter, abi: aaveAdapterAbi, functionName: 'asset' }),
    client.readContract({ address: addrs.MainnetAaveV3Adapter, abi: aaveAdapterAbi, functionName: 'aToken' }),
    client.readContract({ address: addrs.MainnetAaveAccount, abi: aaveAccountAbi, functionName: 'owner' }),
    client.readContract({ address: addrs.MainnetAaveAccount, abi: aaveAccountAbi, functionName: 'aaveAdapter' }),
    client.readContract({ address: addrs.MainnetAaveAccount, abi: aaveAccountAbi, functionName: 'aavePolicy' }),
    client.readContract({ address: addrs.MainnetAaveAccount, abi: aaveAccountAbi, functionName: 'pool' }),
    client.readContract({ address: addrs.MainnetAaveAccount, abi: aaveAccountAbi, functionName: 'asset' }),
    client.readContract({ address: addrs.MainnetAaveAccount, abi: aaveAccountAbi, functionName: 'aToken' }),
  ]);

  await client.readContract({ address: addrs.NativeAavePolicy, abi: aavePolicyAbi, functionName: 'checkRuntime' });
  await client.readContract({ address: addrs.NativeAavePolicy, abi: aavePolicyAbi, functionName: 'enforceAave', args: [9, 15, 0] });
  await client.readContract({ address: addrs.NativeAavePolicy, abi: aavePolicyAbi, functionName: 'enforceAave', args: [10, 15, 0] });
  await client.readContract({ address: addrs.MainnetAaveV3Adapter, abi: aaveAdapterAbi, functionName: 'checkIdentity' });

  assert.equal(BigInt(cid), confirmedCircuitId, `${label}: circuitId mismatch`);
  assert.equal(nlHash.toLowerCase(), EXPECTED_AAVE_NETLIST_HASH, `${label}: netlistHash mismatch`);
  assert.equal(Number(gateCount), EXPECTED_GATES, `${label}: gateCount mismatch`);
  assert.equal(getAddress(adpProv), AAVE_PROVIDER, `${label}: provider mismatch`);
  assert.equal(getAddress(adpDataProv), AAVE_DATA_PROVIDER, `${label}: dataProvider mismatch`);
  assert.equal(getAddress(adpPool), AAVE_POOL, `${label}: pool mismatch`);
  assert.equal(getAddress(adpPoolImpl), AAVE_POOL_IMPL, `${label}: poolImplementation mismatch`);
  assert.equal(getAddress(adpAsset), USDC, `${label}: asset mismatch`);
  assert.equal(getAddress(adpAToken), AAVE_ATOKEN, `${label}: aToken mismatch`);
  assert.equal(getAddress(liveOwner), EXPECTED_OWNER, `${label}: owner mismatch`);
  assert.equal(getAddress(liveAdp), addrs.MainnetAaveV3Adapter, `${label}: account adapter mismatch`);
  assert.equal(getAddress(livePol), addrs.NativeAavePolicy, `${label}: account policy mismatch`);
  assert.equal(getAddress(acctPool), AAVE_POOL, `${label}: account pool mismatch`);
  assert.equal(getAddress(acctAsset), USDC, `${label}: account asset mismatch`);
  assert.equal(getAddress(acctAToken), AAVE_ATOKEN, `${label}: account aToken mismatch`);

  return { rpc: label, runtimeHashes, verified: true };
}

async function main() {
  const pre = await preflightCheck(primaryClient);
  console.log(JSON.stringify({ mode: values.broadcast ? 'broadcast' : 'read-only-preflight', preflight: pre }, null, 2));

  if (!values.broadcast) {
    if (values['require-ready'] && !pre.readyToBroadcast) {
      throw Error('Pre-flight check failed (--require-ready set): wait for P2-A circuit fabrication and verify deployer nonce/balance.');
    }
    return;
  }

  // Strict broadcast guards: NEVER deploy against an assumed circuit ID — derive strictly from finalized P2-A receipt!
  assert.equal(process.env.CONFIRM_AAVE_P2_DEPLOY, '1', 'Refusing mainnet broadcast without CONFIRM_AAVE_P2_DEPLOY=1');
  assert(values['p2a-tx'], 'Refusing broadcast without --p2a-tx <finalizedFabricationTxHash> to derive confirmed circuit ID');
  const { confirmedId, receiptBlock, receiptBlockHash } = await resolveConfirmedCircuitFromReceipt(values['p2a-tx']);
  assert(pre.deployerCodeFree, 'Refusing broadcast: deployer is not code-free');
  assert(pre.nonceMatches, `Refusing broadcast: deployer nonce ${pre.deployerNonce} != ${EXPECTED_NONCE}`);
  assert(pre.balanceCoversCeiling, `Refusing broadcast: deployer balance ${pre.deployerBalanceOKB} OKB < ceiling ${pre.ceilingOKB} OKB`);

  // Prepare deployment transactions binding to the ACTUAL receipt-derived circuit ID
  const txList = p2bTxs.map((tx) => {
    if (tx.id !== 'P2B_TX1_DEPLOY_NATIVE_AAVE_POLICY' || confirmedId === EXPECTED_CIRCUIT_ID) return tx;
    const expectedTail = encodeAbiParameters([{ type: 'uint256' }], [EXPECTED_CIRCUIT_ID]).slice(2);
    assert(tx.data.toLowerCase().endsWith(expectedTail), 'Unexpected NativeAavePolicy constructor tail');
    const actualTail = encodeAbiParameters([{ type: 'uint256' }], [confirmedId]).slice(2);
    return { ...tx, data: tx.data.slice(0, -64) + actualTail };
  });

  const keyFile = process.env.DEPLOYER_KEY_FILE || process.env.MAINNET_DEPLOYER_KEY_FILE;
  assert(keyFile, 'Set DEPLOYER_KEY_FILE (or MAINNET_DEPLOYER_KEY_FILE) to chmod-600 key file outside repo');
  const mode = statSync(keyFile).mode & 0o777;
  assert.equal(mode & 0o077, 0, 'Deployer key file must be chmod 600');
  let raw = readFileSync(keyFile, 'utf8').trim();
  if (!raw.startsWith('0x')) raw = '0x' + raw;
  const account = privateKeyToAccount(raw);
  raw = null;
  assert.equal(getAddress(account.address), EXPECTED_DEPLOYER, 'Key file address does not match expected P2-B deployer');

  const wallet = createWalletClient({ account, chain: xlayerChain, transport: http(PRIMARY_RPC, { retryCount: 2, timeout: 60_000 }) });

  const receipts = [];
  const deployed = {};
  for (const tx of txList) {
    const hash = await wallet.sendTransaction({
      data: tx.data,
      value: 0n,
      gas: BigInt(tx.gas),
      maxFeePerGas: BigInt(tx.maxFeePerGas),
      maxPriorityFeePerGas: BigInt(tx.maxPriorityFeePerGas),
      type: 'eip1559',
    });
    console.log(`[mainnet-196] Sent ${tx.id}: ${hash}`);
    const r = await primaryClient.waitForTransactionReceipt({ hash, confirmations: 2, timeout: 180_000 });
    assert.equal(r.status, 'success', `${tx.id} reverted (${hash})`);
    assert(r.contractAddress, `${tx.id} missing contractAddress`);
    assert.equal(getAddress(r.contractAddress), getAddress(tx.predictedAddress), `${tx.id} CREATE address mismatch!`);
    deployed[tx.id] = getAddress(r.contractAddress);
    receipts.push({
      id: tx.id,
      hash,
      block: r.blockNumber.toString(),
      contractAddress: getAddress(r.contractAddress),
      gasUsed: r.gasUsed.toString(),
      effectiveGasPrice: r.effectiveGasPrice.toString(),
    });
  }

  const addrs = {
    NativeAavePolicy: deployed.P2B_TX1_DEPLOY_NATIVE_AAVE_POLICY,
    MainnetAaveV3Adapter: deployed.P2B_TX2_DEPLOY_AAVE_V3_ADAPTER,
    MainnetAaveAccount: deployed.P2B_TX3_DEPLOY_AAVE_ACCOUNT,
  };

  // Dual-RPC independent verification
  const [vPrimary, vSecondary] = await Promise.all([
    verifyDeploymentOnRpc(PRIMARY_RPC, primaryClient, addrs, confirmedId),
    verifyDeploymentOnRpc(SECONDARY_RPC, secondaryClient, addrs, confirmedId),
  ]);
  assert.deepEqual(vPrimary.runtimeHashes, vSecondary.runtimeHashes, 'Dual-RPC runtime codehash mismatch!');

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(
    outPath,
    JSON.stringify(
      {
        label: 'PUBLIC-MAINNET-196',
        schema: 'peridot-mainnet-aave-deployment-v1',
        chainId: 196,
        deployedAtUtc: new Date().toISOString(),
        deployer: EXPECTED_DEPLOYER,
        owner: EXPECTED_OWNER,
        p2aFabricationReceipt: { hash: values['p2a-tx'], block: receiptBlock, blockHash: receiptBlockHash },
        aaveCircuitId: confirmedId.toString(),
        nativeParityVectorsVerified: BOUNDARY_PARITY_VECTORS.length,
        contracts: addrs,
        dualRpcVerification: { primary: vPrimary, secondary: vSecondary },
        receipts,
      },
      null,
      2,
    ) + '\n',
  );

  // Update chain-config manifest to deployed (keep public web writesEnabled=false for closed founder pilot!)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.status = 'deployed';
  manifest.writesEnabled = false;
  manifest.pinnedDependencies.tapeout.aaveCircuitId = confirmedId.toString();
  manifest.pinnedDependencies.tapeout.aavePublicReceipt = values['p2a-tx'];
  manifest.contracts = addrs;
  manifest.deploymentEvidence = values.out;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

  console.log(`P2 Aave V3 mainnet deployment verified on dual RPC -> ${outPath}`);
  console.log(`Updated manifest -> ${manifestPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
