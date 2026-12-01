// Deterministic conventional-EOA deployer & dual-RPC verifier for P1 Spark ERC-4626 (X Layer 196).
// Defaults to READ-ONLY pre-flight check (NEVER sends any transaction without explicit --broadcast
// AND CONFIRM_SPARK_P1_DEPLOY=1). Mirrors deploy-pilot.mjs security discipline strictly.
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
    packet: { type: 'string', default: 'evidence/release-20261130/contracts/mainnet-spark-p1-packet.json' },
    manifest: { type: 'string', default: 'packages/chain-config/expansion/deployments/mainnet-spark-vault-196.json' },
    out: { type: 'string', default: 'evidence/release-20261130/contracts/mainnet-spark-p1-deployment-196.json' },
    'p1a-tx': { type: 'string' },
    broadcast: { type: 'boolean', default: false },
    'require-ready': { type: 'boolean', default: false },
  },
});

const packetPath = resolve(REPO_ROOT, values.packet);
const manifestPath = resolve(REPO_ROOT, values.manifest);
const outPath = resolve(REPO_ROOT, values.out);

const packet = JSON.parse(readFileSync(packetPath, 'utf8'));
assert.equal(packet.schema, 'peridot-mainnet-spark-p1-packet-v1');
assert.equal(packet.chainId, 196);

const sha256Hex = (hexData) =>
  createHash('sha256').update(hexData === '0x' ? Buffer.alloc(0) : Buffer.from(hexData.slice(2), 'hex')).digest('hex');

const p1bTxs = packet.proposalP1B_ContractDeployment.transactions;
assert.equal(p1bTxs.length, 3, 'Expected exactly 3 P1-B deployment transactions');
for (const tx of p1bTxs) {
  assert.equal(sha256Hex(tx.data), tx.dataSha256, `SHA-256 mismatch on ${tx.id}`);
  assert.equal(tx.to, null, `Expected CREATE deployment on ${tx.id}`);
  assert.equal(BigInt(tx.value), 0n, `Expected 0 value on ${tx.id}`);
  assert.equal(tx.chainId, '0xc4', `Expected X Layer 196 chainId on ${tx.id}`);
}

const EXPECTED_DEPLOYER = getAddress(packet.actors.deployer.address);
const EXPECTED_OWNER = getAddress(packet.actors.founder.address);
const EXPECTED_NONCE = 5n;
const EXPECTED_CIRCUIT_ID = 5n;
const EXPECTED_VAULT_NETLIST_HASH = packet.proposalP1A_TapeOutCircuitFabrication.netlistHash.toLowerCase();
const EXPECTED_GATES = 66;
const CPU_ADDR = getAddress('0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5');
const SP_USDC = getAddress(packet.sparkLiveInspection11Points.vault);
const USDC = getAddress(packet.sparkLiveInspection11Points.underlyingUsdc);

// Re-verify deterministic CREATE addresses from (EXPECTED_DEPLOYER, nonce 5, 6, 7)
const predicted = {
  NativeVaultPolicy: getContractAddress({ from: EXPECTED_DEPLOYER, nonce: EXPECTED_NONCE }),
  MainnetSparkVaultAdapter: getContractAddress({ from: EXPECTED_DEPLOYER, nonce: EXPECTED_NONCE + 1n }),
  MainnetVaultAccount: getContractAddress({ from: EXPECTED_DEPLOYER, nonce: EXPECTED_NONCE + 2n }),
};
assert.equal(predicted.NativeVaultPolicy, getAddress(packet.proposalP1B_ContractDeployment.predictedAddresses.NativeVaultPolicy));
assert.equal(predicted.MainnetSparkVaultAdapter, getAddress(packet.proposalP1B_ContractDeployment.predictedAddresses.MainnetSparkVaultAdapter));
assert.equal(predicted.MainnetVaultAccount, getAddress(packet.proposalP1B_ContractDeployment.predictedAddresses.MainnetVaultAccount));

const cpuAbi = parseAbi([
  'event TapedOut(uint256 indexed circuitId, address indexed author, uint32 gateCount, uint32 nState)',
  'function nextId() view returns (uint256)',
  'function circuitInfo(uint256 id) view returns (uint32, uint32, uint32, uint32)',
  'function netlist(uint256 id) view returns (bytes)',
  'function eval(uint256 id, bytes inputs) view returns (bytes)',
]);

const BOUNDARY_PARITY_VECTORS = [
  { label: 'DEPOSIT 0 bps', inputs: '0xf60000', expected: '0x01' },
  { label: 'DEPOSIT 100 bps', inputs: '0xf66400', expected: '0x01' },
  { label: 'DEPOSIT 101 bps deny', inputs: '0xf66500', expected: '0x00' },
  { label: 'REDEEM 100 bps', inputs: '0xf76400', expected: '0x01' },
  { label: 'REDEEM 101 bps deny', inputs: '0xf76500', expected: '0x00' },
  { label: 'WITHDRAW 100 bps', inputs: '0xf86400', expected: '0x01' },
  { label: 'WITHDRAW 101 bps deny', inputs: '0xf86500', expected: '0x00' },
  { label: 'SWAP op=5 deny (isolation)', inputs: '0xf50000', expected: '0x00' },
  { label: 'DEPOSIT missing check bit deny', inputs: '0xe60000', expected: '0x00' },
  { label: 'DEPOSIT reserved bit 18 deny', inputs: '0xf60004', expected: '0x00' },
];

async function resolveConfirmedCircuitFromReceipt(hash) {
  const [r1, r2] = await Promise.all([
    primaryClient.getTransactionReceipt({ hash }),
    secondaryClient.getTransactionReceipt({ hash }),
  ]);
  assert.equal(r1.status, 'success', `P1-A fabrication tx reverted (${hash})`);
  assert.equal(r1.blockNumber, r2.blockNumber, 'Dual-RPC blockNumber mismatch on P1-A receipt');
  assert.equal(r1.blockHash, r2.blockHash, 'Dual-RPC blockHash mismatch on P1-A receipt');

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
  assert(confirmedId !== null, `No CPU #410 TapedOut event found in P1-A receipt ${hash}`);

  // Verify netlist + live native CPU #410 output parity across boundary vectors on both RPCs
  for (const [label, client] of [[PRIMARY_RPC, primaryClient], [SECONDARY_RPC, secondaryClient]]) {
    const [dims, nl] = await Promise.all([
      client.readContract({ address: CPU_ADDR, abi: cpuAbi, functionName: 'circuitInfo', args: [confirmedId] }),
      client.readContract({ address: CPU_ADDR, abi: cpuAbi, functionName: 'netlist', args: [confirmedId] }),
    ]);
    assert.deepEqual(dims, [20, 1, 0, EXPECTED_GATES], `${label}: circuitInfo mismatch for #${confirmedId}`);
    assert.equal(keccak256(nl).toLowerCase(), EXPECTED_VAULT_NETLIST_HASH, `${label}: netlistHash mismatch for #${confirmedId}`);
    for (const v of BOUNDARY_PARITY_VECTORS) {
      const out = await client.readContract({ address: CPU_ADDR, abi: cpuAbi, functionName: 'eval', args: [confirmedId, v.inputs] });
      assert.equal(out.toLowerCase(), v.expected, `${label}: parity failure on ${v.label} (got ${out}, expected ${v.expected})`);
    }
  }
  return { confirmedId, receiptBlock: r1.blockNumber.toString(), receiptBlockHash: r1.blockHash };
}
const vaultPolicyAbi = parseAbi([
  'function circuitId() view returns (uint256)',
  'function NETLIST_HASH() view returns (bytes32)',
  'function checkRuntime() view',
  'function enforceVault(uint8, uint8, uint16) view',
]);
const vaultAdapterAbi = parseAbi([
  'function vault() view returns (address)',
  'function asset() view returns (address)',
  'function checkIdentity() view',
]);
const vaultAccountAbi = parseAbi([
  'function owner() view returns (address)',
  'function swapAdapter() view returns (address)',
  'function executionPolicy() view returns (address)',
  'function vaultPolicy() view returns (address)',
  'function vaultAdapter() view returns (address)',
  'function vault() view returns (address)',
  'function vaultAsset() view returns (address)',
]);

const xlayerChain = defineChain({
  id: 196,
  name: 'X Layer Mainnet',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: [PRIMARY_RPC] } },
});

const primaryClient = createPublicClient({ chain: xlayerChain, transport: http(PRIMARY_RPC, { retryCount: 2, timeout: 45_000 }), cacheTime: 0 });
const secondaryClient = createPublicClient({ chain: xlayerChain, transport: http(SECONDARY_RPC, { retryCount: 2, timeout: 45_000 }), cacheTime: 0 });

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

  let circuit5Published = false;
  let circuit5Dims = null;
  let circuit5NetlistHash = null;
  if (cpuNextId >= EXPECTED_CIRCUIT_ID) {
    try {
      const [dims, nl] = await Promise.all([
        client.readContract({ address: CPU_ADDR, abi: cpuAbi, functionName: 'circuitInfo', args: [EXPECTED_CIRCUIT_ID], blockNumber: bn }),
        client.readContract({ address: CPU_ADDR, abi: cpuAbi, functionName: 'netlist', args: [EXPECTED_CIRCUIT_ID], blockNumber: bn }),
      ]);
      circuit5Dims = dims;
      circuit5NetlistHash = keccak256(nl).toLowerCase();
      circuit5Published =
        dims[0] === 20 && dims[1] === 1 && dims[2] === 0 && dims[3] === EXPECTED_GATES && circuit5NetlistHash === EXPECTED_VAULT_NETLIST_HASH;
    } catch {
      circuit5Published = false;
    }
  }

  const ceilingWei = p1bTxs.reduce((acc, tx) => acc + BigInt(tx.gas) * BigInt(tx.maxFeePerGas), 0n);
  const deployerCodeFree = !deployerCode || deployerCode === '0x';
  const nonceMatches = BigInt(deployerNonce) === EXPECTED_NONCE;
  const balanceCoversCeiling = deployerBal >= ceilingWei;

  return {
    blockNumber: bn.toString(),
    blockHash: blk.hash,
    cpuNextId: cpuNextId.toString(),
    circuit5Published,
    circuit5Dims,
    circuit5NetlistHash,
    deployer: EXPECTED_DEPLOYER,
    deployerCodeFree,
    deployerNonce,
    expectedNonce: Number(EXPECTED_NONCE),
    nonceMatches,
    deployerBalanceOKB: formatEther(deployerBal),
    ceilingOKB: formatEther(ceilingWei),
    balanceCoversCeiling,
    predictedAddresses: predicted,
    readyToBroadcast: circuit5Published && deployerCodeFree && nonceMatches && balanceCoversCeiling,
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
  const [cid, nlHash, vAddr, vAsset, liveOwner, liveSwap, liveExec, liveVPol, liveVAdp, liveVault, liveVaultAsset] =
    await Promise.all([
      client.readContract({ address: addrs.NativeVaultPolicy, abi: vaultPolicyAbi, functionName: 'circuitId' }),
      client.readContract({ address: addrs.NativeVaultPolicy, abi: vaultPolicyAbi, functionName: 'NETLIST_HASH' }),
      client.readContract({ address: addrs.MainnetSparkVaultAdapter, abi: vaultAdapterAbi, functionName: 'vault' }),
      client.readContract({ address: addrs.MainnetSparkVaultAdapter, abi: vaultAdapterAbi, functionName: 'asset' }),
      client.readContract({ address: addrs.MainnetVaultAccount, abi: vaultAccountAbi, functionName: 'owner' }),
      client.readContract({ address: addrs.MainnetVaultAccount, abi: vaultAccountAbi, functionName: 'swapAdapter' }),
      client.readContract({ address: addrs.MainnetVaultAccount, abi: vaultAccountAbi, functionName: 'executionPolicy' }),
      client.readContract({ address: addrs.MainnetVaultAccount, abi: vaultAccountAbi, functionName: 'vaultPolicy' }),
      client.readContract({ address: addrs.MainnetVaultAccount, abi: vaultAccountAbi, functionName: 'vaultAdapter' }),
      client.readContract({ address: addrs.MainnetVaultAccount, abi: vaultAccountAbi, functionName: 'vault' }),
      client.readContract({ address: addrs.MainnetVaultAccount, abi: vaultAccountAbi, functionName: 'vaultAsset' }),
    ]);

  await client.readContract({ address: addrs.NativeVaultPolicy, abi: vaultPolicyAbi, functionName: 'checkRuntime' });
  await client.readContract({ address: addrs.NativeVaultPolicy, abi: vaultPolicyAbi, functionName: 'enforceVault', args: [6, 15, 0] });
  await client.readContract({ address: addrs.MainnetSparkVaultAdapter, abi: vaultAdapterAbi, functionName: 'checkIdentity' });

  assert.equal(BigInt(cid), confirmedCircuitId, `${label}: circuitId mismatch`);
  assert.equal(nlHash.toLowerCase(), EXPECTED_VAULT_NETLIST_HASH, `${label}: netlistHash mismatch`);
  assert.equal(getAddress(vAddr), SP_USDC, `${label}: spark vault mismatch`);
  assert.equal(getAddress(vAsset), USDC, `${label}: usdc mismatch`);
  assert.equal(getAddress(liveOwner), EXPECTED_OWNER, `${label}: owner mismatch`);
  assert.equal(getAddress(liveSwap), getAddress(packet.proposalP1B_ContractDeployment.existingLiveSwapPilotContractsReused.SinglePoolSwapAdapter));
  assert.equal(getAddress(liveExec), getAddress(packet.proposalP1B_ContractDeployment.existingLiveSwapPilotContractsReused.NativeExecutionPolicy));
  assert.equal(getAddress(liveVPol), addrs.NativeVaultPolicy);
  assert.equal(getAddress(liveVAdp), addrs.MainnetSparkVaultAdapter);
  assert.equal(getAddress(liveVault), SP_USDC);
  assert.equal(getAddress(liveVaultAsset), USDC);

  return { rpc: label, runtimeHashes, verified: true };
}

async function main() {
  const pre = await preflightCheck(primaryClient);
  console.log(JSON.stringify({ mode: values.broadcast ? 'broadcast' : 'read-only-preflight', preflight: pre }, null, 2));

  if (!values.broadcast) {
    if (values['require-ready'] && !pre.readyToBroadcast) {
      throw Error('Pre-flight check failed (--require-ready set): wait for P1-A circuit #5 fabrication and verify deployer nonce/balance.');
    }
    return;
  }

  // Strict broadcast guards: NEVER deploy against an assumed circuit ID — derive strictly from finalized P1-A receipt!
  assert.equal(process.env.CONFIRM_SPARK_P1_DEPLOY, '1', 'Refusing mainnet broadcast without CONFIRM_SPARK_P1_DEPLOY=1');
  assert(values['p1a-tx'], 'Refusing broadcast without --p1a-tx <finalizedFabricationTxHash> to derive confirmed circuit ID');
  const { confirmedId, receiptBlock, receiptBlockHash } = await resolveConfirmedCircuitFromReceipt(values['p1a-tx']);
  assert(pre.deployerCodeFree, 'Refusing broadcast: deployer is not code-free');
  assert(pre.nonceMatches, `Refusing broadcast: deployer nonce ${pre.deployerNonce} != ${EXPECTED_NONCE}`);
  assert(pre.balanceCoversCeiling, `Refusing broadcast: deployer balance ${pre.deployerBalanceOKB} OKB < ceiling ${pre.ceilingOKB} OKB`);

  // Prepare deployment transactions binding to the ACTUAL receipt-derived circuit ID
  const txList = p1bTxs.map((tx) => {
    if (tx.id !== 'P1B_TX1_DEPLOY_NATIVE_VAULT_POLICY' || confirmedId === EXPECTED_CIRCUIT_ID) return tx;
    const expectedTail = encodeAbiParameters([{ type: 'uint256' }], [EXPECTED_CIRCUIT_ID]).slice(2);
    assert(tx.data.toLowerCase().endsWith(expectedTail), 'Unexpected NativeVaultPolicy constructor tail');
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
  assert.equal(getAddress(account.address), EXPECTED_DEPLOYER, 'Key file address does not match expected P1-B deployer');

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
    NativeVaultPolicy: deployed.P1B_TX1_DEPLOY_NATIVE_VAULT_POLICY,
    MainnetSparkVaultAdapter: deployed.P1B_TX2_DEPLOY_SPARK_VAULT_ADAPTER,
    MainnetVaultAccount: deployed.P1B_TX3_DEPLOY_MAINNET_VAULT_ACCOUNT,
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
        schema: 'peridot-mainnet-spark-p1-deployment-v1',
        chainId: 196,
        deployedAtUtc: new Date().toISOString(),
        deployer: EXPECTED_DEPLOYER,
        owner: EXPECTED_OWNER,
        p1aFabricationReceipt: { hash: values['p1a-tx'], block: receiptBlock, blockHash: receiptBlockHash },
        vaultCircuitId: confirmedId.toString(),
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
  manifest.pinnedDependencies.tapeout.vaultCircuitId = confirmedId.toString();
  manifest.pinnedDependencies.tapeout.vaultPublicReceipt = values['p1a-tx'];
  manifest.contracts = addrs;
  manifest.deploymentEvidence = values.out;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

  console.log(`P1 Spark mainnet deployment verified on dual RPC -> ${outPath}`);
  console.log(`Updated manifest -> ${manifestPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
