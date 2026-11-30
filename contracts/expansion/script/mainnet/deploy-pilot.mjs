// Deterministic conventional-EOA deployment runner for the Peridot Mainnet Swap Pilot packet.
// Supports:
//   --fork     : Full end-to-end two-actor rehearsal on a fresh disposable loopback Anvil fork of X Layer 196
//                (founder EIP-7702 EOA -> funds deployer -> deploys 4 contracts + witness -> proves deployer
//                 has ZERO admin authority -> founder wraps/funds/grants -> operator executes bounded swap +
//                 101 bps CPU #410 deny -> founder emergency revokes + recovers 100%).
//   --broadcast: Sends ONLY the verified packet deployment txs on X Layer 196 using MAINNET_DEPLOYER_KEY_FILE
//                (requires CONFIRM_MAINNET_DEPLOY=1; optional --include-witness requires CONFIRM_WITNESS_DEPLOY=1).
//                NEVER prints or logs private keys.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeFunctionData,
  formatEther,
  formatUnits,
  getAddress,
  http,
  keccak256,
  parseAbi,
  parseEther,
  toHex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const REPO_ROOT = resolve(new URL('../../../..', import.meta.url).pathname);
const PUBLIC_RPC = 'https://rpc.xlayer.tech';
const PORT = 19731;

const { values } = parseArgs({
  options: {
    packet: { type: 'string', default: 'evidence/release-20261130/contracts/mainnet-deployment-packet.json' },
    fork: { type: 'boolean', default: false },
    broadcast: { type: 'boolean', default: false },
    'include-witness': { type: 'boolean', default: false },
    out: { type: 'string', default: 'evidence/release-20261130/contracts/mainnet-separate-deployer-fork.json' },
  },
});

assert(Boolean(values.fork) !== Boolean(values.broadcast), 'Pass exactly one of --fork or --broadcast');

const packetPath = resolve(REPO_ROOT, values.packet);
const packet = JSON.parse(readFileSync(packetPath, 'utf8'));
assert.equal(packet.schema, 'peridot-mainnet-deployment-packet-v1');
assert.equal(packet.chainId, 196);
assert.equal(packet.provenance.liveExecutionCircuitVerifiedOn196, true, 'Packet must be built against verified live circuit #4');
assert.equal(packet.actors.separateDeployer, true, 'Packet must specify a dedicated separate conventional deployer');

const sha256Hex = (hexData) =>
  createHash('sha256').update(hexData === '0x' ? Buffer.alloc(0) : Buffer.from(hexData.slice(2), 'hex')).digest('hex');

const allDeployTxs = [...packet.deploymentTransactions];
if (values['include-witness']) {
  assert(packet.optionalWitnessTransaction, 'Packet has no optionalWitnessTransaction');
  allDeployTxs.push(packet.optionalWitnessTransaction);
}
for (const tx of allDeployTxs) {
  assert.equal(sha256Hex(tx.data), tx.dataSha256, `SHA-256 mismatch on ${tx.id}`);
  assert.equal(tx.to, null, `Expected CREATE deployment on ${tx.id}`);
  assert.equal(BigInt(tx.value), 0n, `Expected 0 value on ${tx.id}`);
}

const accountAbi = parseAbi([
  'error OwnerOnly()',
  'function owner() view returns (address)',
  'function swapAdapter() view returns (address)',
  'function executionPolicy() view returns (address)',
  'function operatorEpoch() view returns (uint256)',
  'function grants(address,address,uint8,address) view returns (uint256,uint256,uint64)',
  'function setGrant(address,address,uint8,address,uint256,uint256,uint64)',
  'function swapExactIn(address,uint256,uint256,uint64) returns (uint256)',
  'function revokeAllOperators()',
  'function withdraw(address,uint256)',
]);
const adapterAbi = parseAbi([
  'function executionQuote(address,uint256) view returns (uint256,uint256,uint256)',
]);
const erc20Abi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
]);
const witnessAbi = parseAbi([
  'function marketId() view returns (uint256)',
  'function accountId() view returns (uint256)',
  'function executionId() view returns (uint256)',
  'function evaluate(uint8,bytes3) view returns (bool)',
]);

async function verifyDeployedCore(client, owner, expectedAddrs, witnessAddr) {
  for (const [name, addr] of Object.entries(expectedAddrs)) {
    const code = await client.getCode({ address: addr });
    assert(code && code !== '0x', `${name} has no runtime code at ${addr}`);
  }
  const [liveOwner, liveAdapter, livePolicy] = await Promise.all([
    client.readContract({ address: expectedAddrs.MainnetSentinelAccount, abi: accountAbi, functionName: 'owner' }),
    client.readContract({ address: expectedAddrs.MainnetSentinelAccount, abi: accountAbi, functionName: 'swapAdapter' }),
    client.readContract({ address: expectedAddrs.MainnetSentinelAccount, abi: accountAbi, functionName: 'executionPolicy' }),
  ]);
  assert.equal(getAddress(liveOwner), getAddress(owner), 'Deployed MainnetSentinelAccount owner mismatch!');
  assert.equal(getAddress(liveAdapter), getAddress(expectedAddrs.SinglePoolSwapAdapter), 'swapAdapter pin mismatch!');
  assert.equal(getAddress(livePolicy), getAddress(expectedAddrs.NativeExecutionPolicy), 'executionPolicy pin mismatch!');

  let witnessChecked = null;
  if (witnessAddr) {
    const [m, a, e, okAllow, okDeny] = await Promise.all([
      client.readContract({ address: witnessAddr, abi: witnessAbi, functionName: 'marketId' }),
      client.readContract({ address: witnessAddr, abi: witnessAbi, functionName: 'accountId' }),
      client.readContract({ address: witnessAddr, abi: witnessAbi, functionName: 'executionId' }),
      client.readContract({ address: witnessAddr, abi: witnessAbi, functionName: 'evaluate', args: [2, '0xf56400'] }),
      client.readContract({ address: witnessAddr, abi: witnessAbi, functionName: 'evaluate', args: [2, '0xf56500'] }),
    ]);
    assert.deepEqual([m, a, e, okAllow, okDeny], [2n, 3n, 4n, true, false], 'NativeCircuitWitness verification failed');
    witnessChecked = { address: witnessAddr, ids: ['2', '3', '4'], allow100Bps: okAllow, deny101Bps: !okDeny };
  }
  return { liveOwner, liveAdapter, livePolicy, witnessChecked };
}

async function runForkRehearsal() {
  const pub = createPublicClient({ transport: http(PUBLIC_RPC, { retryCount: 2, timeout: 60_000 }) });
  const head = await pub.getBlock({ blockTag: 'latest' });
  const forkUrl = `http://127.0.0.1:${PORT}`;
  const child = spawn(
    'anvil',
    ['--host', '127.0.0.1', '--port', String(PORT), '--chain-id', '31337', '--fork-url', PUBLIC_RPC, '--fork-block-number', String(head.number), '--no-storage-caching', '--silent'],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  const exited = once(child, 'exit');
  const stop = () => child.kill('SIGTERM');
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);

  try {
    const node = createPublicClient({ transport: http(forkUrl, { retryCount: 0, timeout: 90_000 }), cacheTime: 0 });
    for (let i = 0; i < 100; i++) {
      try { await node.request({ method: 'anvil_nodeInfo' }); break; } catch { await delay(200); }
    }
    const wallet = createWalletClient({ transport: http(forkUrl, { retryCount: 0, timeout: 90_000 }) });

    const owner = getAddress(packet.actors.owner);
    const deployer = getAddress(packet.actors.deployer);
    const operator = getAddress(packet.actors.operator);
    const wokb = getAddress(packet.pinnedDependencies.wokb);
    const usdc = getAddress(packet.pinnedDependencies.usdc);
    const router = getAddress(packet.pinnedDependencies.uniV3Router);

    // Impersonate actual founder, deployer, and operator on the local fork
    await node.request({ method: 'anvil_impersonateAccount', params: [owner] });
    await node.request({ method: 'anvil_impersonateAccount', params: [deployer] });
    await node.request({ method: 'anvil_impersonateAccount', params: [operator] });

    const sendRaw = async (label, from, txReq, expectStatus = 'success') => {
      const hash = await wallet.sendTransaction({
        account: from,
        chain: null,
        maxFeePerGas: BigInt(packet.economics.maxFeePerGasWei),
        maxPriorityFeePerGas: 1n,
        ...txReq,
      });
      const r = await node.waitForTransactionReceipt({ hash });
      assert.equal(r.status, expectStatus, `${label}: expected ${expectStatus}, got ${r.status}`);
      console.log(`[fork] ${label} -> ${r.status} (gas: ${r.gasUsed}${r.contractAddress ? `, created: ${r.contractAddress}` : ''})`);
      return r;
    };

    const records = [];
    // 1. Founder funds conventional deployer with 0.001 OKB
    const tx0 = packet.deployerGasFundingTransaction;
    const r0 = await sendRaw(tx0.label, owner, { to: tx0.to, value: BigInt(tx0.value), data: tx0.data, gas: BigInt(tx0.gas) });
    records.push({ id: tx0.id, from: owner, hash: r0.transactionHash, gasUsed: r0.gasUsed.toString() });

    // 2. Dedicated conventional deployer deploys all 4 core contracts + optional NativeCircuitWitness(2,3,4)
    const deployed = {};
    for (const tx of allDeployTxs) {
      const r = await sendRaw(tx.label, deployer, { data: tx.data, value: 0n, gas: BigInt(tx.gas) });
      assert(r.contractAddress, `Missing contractAddress for ${tx.id}`);
      if (tx.predictedAddress) {
        assert.equal(getAddress(r.contractAddress), getAddress(tx.predictedAddress), `CREATE address mismatch on ${tx.id}`);
      }
      deployed[tx.id] = getAddress(r.contractAddress);
      records.push({ id: tx.id, from: deployer, hash: r.transactionHash, created: getAddress(r.contractAddress), gasUsed: r.gasUsed.toString() });
    }

    const coreAddrs = {
      ChainlinkSwapQuoteSource: deployed.TX1_DEPLOY_QUOTE_SOURCE,
      SinglePoolSwapAdapter: deployed.TX2_DEPLOY_SWAP_ADAPTER,
      NativeExecutionPolicy: deployed.TX3_DEPLOY_EXECUTION_POLICY,
      MainnetSentinelAccount: deployed.TX4_DEPLOY_SENTINEL_ACCOUNT,
    };
    const verified = await verifyDeployedCore(node, owner, coreAddrs, deployed.TX9_OPTIONAL_DEPLOY_WITNESS ?? null);

    // 3. Prove dedicated deployer has ZERO admin/custody authority on MainnetSentinelAccount
    const acctAddr = coreAddrs.MainnetSentinelAccount;
    await assert.rejects(
      () => node.simulateContract({
        account: deployer,
        address: acctAddr,
        abi: accountAbi,
        functionName: 'setGrant',
        args: [deployer, coreAddrs.SinglePoolSwapAdapter, 5, wokb, 1n, 1n, head.timestamp + 3600n],
      }),
      /OwnerOnly/,
      'Deployer must NOT be able to call setGrant()',
    );
    await assert.rejects(
      () => node.simulateContract({
        account: deployer,
        address: acctAddr,
        abi: accountAbi,
        functionName: 'withdraw',
        args: [wokb, 1n],
      }),
      /OwnerOnly/,
      'Deployer must NOT be able to call withdraw()',
    );
    console.log('[fork] Verified deployer has ZERO authority on MainnetSentinelAccount (OwnerOnly on setGrant & withdraw)');

    // 4. Founder executes the 4 standard non-CREATE OKX Wallet calls (wrap 0.08, transfer 0.08, fund operator 0.005, setGrant 0.05/0.05)
    for (const tx of packet.fundingAndGrantTransactions) {
      const r = await sendRaw(tx.label, owner, { to: tx.to, value: BigInt(tx.value), data: tx.data, gas: BigInt(tx.gas) });
      records.push({ id: tx.id, from: owner, hash: r.transactionHash, gasUsed: r.gasUsed.toString() });
    }

    // 5. Restricted operator executes bounded 0.04 WOKB swap (within 0.05 WOKB cap) + 101 bps deny
    const swapIn = parseEther('0.04');
    const [expectedOut] = await node.readContract({
      address: coreAddrs.SinglePoolSwapAdapter,
      abi: adapterAbi,
      functionName: 'executionQuote',
      args: [wokb, swapIn],
    });
    const minOut95 = (expectedOut * 9905n) / 10000n;
    const minOut101 = (expectedOut * 9899n) / 10000n;
    const deadline = head.timestamp + 3600n;

    // 101 bps must revert ExecutionPolicyDenied
    await sendRaw(
      '101 bps loss denied by CPU #410 circuit #4',
      operator,
      { to: acctAddr, data: encodeFunctionData({ abi: accountAbi, functionName: 'swapExactIn', args: [wokb, swapIn, minOut101, deadline] }), gas: 600_000n },
      'reverted',
    );
    // 95 bps authorized swap must succeed
    const rSwap = await sendRaw(
      'Authorized 0.04 WOKB operator swap via Uniswap V3 + CPU #410 circuit #4',
      operator,
      { to: acctAddr, data: encodeFunctionData({ abi: accountAbi, functionName: 'swapExactIn', args: [wokb, swapIn, minOut95, deadline] }), gas: 700_000n },
    );

    const [acctWokbAfter, acctUsdcAfter, remGrant, a1, a2] = await Promise.all([
      node.readContract({ address: wokb, abi: erc20Abi, functionName: 'balanceOf', args: [acctAddr] }),
      node.readContract({ address: usdc, abi: erc20Abi, functionName: 'balanceOf', args: [acctAddr] }),
      node.readContract({ address: acctAddr, abi: accountAbi, functionName: 'grants', args: [operator, coreAddrs.SinglePoolSwapAdapter, 5, wokb] }),
      node.readContract({ address: wokb, abi: erc20Abi, functionName: 'allowance', args: [acctAddr, coreAddrs.SinglePoolSwapAdapter] }),
      node.readContract({ address: wokb, abi: erc20Abi, functionName: 'allowance', args: [coreAddrs.SinglePoolSwapAdapter, router] }),
    ]);
    assert.equal(acctWokbAfter, parseEther('0.04'));
    assert(acctUsdcAfter >= minOut95);
    assert.equal(remGrant[1], parseEther('0.01')); // 0.05 - 0.04 remaining!
    assert.equal(a1, 0n);
    assert.equal(a2, 0n);

    // 6. Emergency revoke + owner full recovery
    await sendRaw('Founder emergency revokeAllOperators()', owner, { to: acctAddr, data: encodeFunctionData({ abi: accountAbi, functionName: 'revokeAllOperators' }), gas: 100_000n });
    await sendRaw(
      'Operator rejected after revokeAllOperators()',
      operator,
      { to: acctAddr, data: encodeFunctionData({ abi: accountAbi, functionName: 'swapExactIn', args: [wokb, parseEther('0.01'), 1n, deadline] }), gas: 200_000n },
      'reverted',
    );
    await sendRaw('Founder withdraw remaining 0.04 WOKB', owner, { to: acctAddr, data: encodeFunctionData({ abi: accountAbi, functionName: 'withdraw', args: [wokb, acctWokbAfter] }), gas: 120_000n });
    await sendRaw('Founder withdraw acquired USDC', owner, { to: acctAddr, data: encodeFunctionData({ abi: accountAbi, functionName: 'withdraw', args: [usdc, acctUsdcAfter] }), gas: 120_000n });
    assert.equal(await node.readContract({ address: wokb, abi: erc20Abi, functionName: 'balanceOf', args: [acctAddr] }), 0n);
    assert.equal(await node.readContract({ address: usdc, abi: erc20Abi, functionName: 'balanceOf', args: [acctAddr] }), 0n);

    const outObj = {
      label: 'FORK: revised dedicated conventional deployer + EIP-7702 founder owner + restricted operator rehearsal',
      upstream: { chainId: 196, block: head.number.toString(), hash: head.hash },
      packetHash: packet.provenance.packetHash,
      actors: { owner, deployer, operator },
      deployed: { ...coreAddrs, NativeCircuitWitness: deployed.TX9_OPTIONAL_DEPLOY_WITNESS ?? null },
      verifiedBindings: verified,
      deployerZeroAuthorityVerified: true,
      swapProof: {
        amountInWokb: '0.04',
        amountOutUsdc: formatUnits(acctUsdcAfter, 6),
        remainingGrantWokb: formatEther(remGrant[1]),
        swapGasUsed: rSwap.gasUsed.toString(),
        allowancesZero: true,
      },
      ownerFullRecoveryVerified: true,
      transactions: records,
    };
    const outPath = resolve(REPO_ROOT, values.out);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(outObj, null, 2) + '\n');
    console.log(`Wrote fork proof to ${outPath}`);
    console.log(`Swap 0.04 WOKB -> ${formatUnits(acctUsdcAfter, 6)} USDC | Remaining grant: 0.01 WOKB | Owner full recovery: OK`);
  } finally {
    process.off('SIGTERM', stop);
    process.off('SIGINT', stop);
    if (child.exitCode === null && child.signalCode === null) stop();
    const t = setTimeout(() => child.kill('SIGKILL'), 5000);
    try { await exited; } finally { clearTimeout(t); }
  }
}

async function runBroadcast() {
  assert.equal(process.env.CONFIRM_MAINNET_DEPLOY, '1', 'Refusing mainnet broadcast without CONFIRM_MAINNET_DEPLOY=1');
  if (values['include-witness']) {
    assert.equal(process.env.CONFIRM_WITNESS_DEPLOY, '1', 'Refusing NativeCircuitWitness broadcast without CONFIRM_WITNESS_DEPLOY=1');
  }
  const keyFile = process.env.MAINNET_DEPLOYER_KEY_FILE;
  assert(keyFile, 'Set MAINNET_DEPLOYER_KEY_FILE to the mode-600 deployer key path outside the repo');
  const mode = statSync(keyFile).mode & 0o777;
  assert.equal(mode & 0o077, 0, 'MAINNET_DEPLOYER_KEY_FILE must be chmod 600');
  let raw = readFileSync(keyFile, 'utf8').trim();
  if (!raw.startsWith('0x')) raw = '0x' + raw;
  const account = privateKeyToAccount(raw);
  raw = null;
  assert.equal(getAddress(account.address), getAddress(packet.actors.deployer), 'Key file does not match packet deployer');

  const chain = defineChain({ id: 196, name: 'X Layer Mainnet', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [PUBLIC_RPC] } } });
  const client = createPublicClient({ chain, transport: http(PUBLIC_RPC, { retryCount: 2, timeout: 60_000 }) });
  const wallet = createWalletClient({ account, chain, transport: http(PUBLIC_RPC, { retryCount: 2, timeout: 60_000 }) });
  assert.equal(await client.getChainId(), 196);
  const liveNonce = await client.getTransactionCount({ address: account.address });
  assert.equal(BigInt(liveNonce), BigInt(packet.actors.expectedDeployerStartNonce), `Live deployer nonce ${liveNonce} != expected ${packet.actors.expectedDeployerStartNonce}`);
  const bal = await client.getBalance({ address: account.address });
  const needed = BigInt(packet.economics.deployGasCeiling) * BigInt(packet.economics.maxFeePerGasWei) + (values['include-witness'] ? BigInt(packet.economics.witnessGasCeiling) * BigInt(packet.economics.maxFeePerGasWei) : 0n);
  assert(bal >= needed, `Deployer balance ${formatEther(bal)} OKB below ceiling ${formatEther(needed)} OKB`);

  const receipts = [];
  const deployed = {};
  for (const tx of allDeployTxs) {
    const hash = await wallet.sendTransaction({
      data: tx.data,
      value: 0n,
      gas: BigInt(tx.gas),
      maxFeePerGas: BigInt(tx.maxFeePerGas),
      maxPriorityFeePerGas: BigInt(tx.maxPriorityFeePerGas),
      type: 'eip1559',
    });
    console.log(`[mainnet-196] Sent ${tx.id}: ${hash}`);
    const r = await client.waitForTransactionReceipt({ hash, confirmations: 2, timeout: 180_000 });
    assert.equal(r.status, 'success', `${tx.id} reverted (${hash})`);
    assert(r.contractAddress, `${tx.id} missing contractAddress`);
    if (tx.predictedAddress) {
      assert.equal(getAddress(r.contractAddress), getAddress(tx.predictedAddress), `${tx.id} address mismatch!`);
    }
    deployed[tx.id] = getAddress(r.contractAddress);
    receipts.push({ id: tx.id, hash, block: r.blockNumber.toString(), contractAddress: getAddress(r.contractAddress), gasUsed: r.gasUsed.toString(), effectiveGasPrice: r.effectiveGasPrice.toString() });
  }
  const coreAddrs = {
    ChainlinkSwapQuoteSource: deployed.TX1_DEPLOY_QUOTE_SOURCE,
    SinglePoolSwapAdapter: deployed.TX2_DEPLOY_SWAP_ADAPTER,
    NativeExecutionPolicy: deployed.TX3_DEPLOY_EXECUTION_POLICY,
    MainnetSentinelAccount: deployed.TX4_DEPLOY_SENTINEL_ACCOUNT,
  };
  const verified = await verifyDeployedCore(client, packet.actors.owner, coreAddrs, deployed.TX9_OPTIONAL_DEPLOY_WITNESS ?? null);
  const outPath = resolve(REPO_ROOT, values.out);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify({ label: 'PUBLIC-MAINNET', chainId: 196, packetHash: packet.provenance.packetHash, deployer: account.address, owner: packet.actors.owner, deployed: { ...coreAddrs, NativeCircuitWitness: deployed.TX9_OPTIONAL_DEPLOY_WITNESS ?? null }, verified, receipts }, null, 2) + '\n');
  console.log(`Mainnet deployment complete & verified -> ${outPath}`);
}

if (values.fork) await runForkRehearsal();
else await runBroadcast();
