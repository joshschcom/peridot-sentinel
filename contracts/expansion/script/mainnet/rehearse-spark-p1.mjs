// Fresh X Layer 196 mainnet fork rehearsal + consolidated unsigned P1-A & P1-B Spark ERC-4626 packet builder.
// NEVER sends any transaction to X Layer 196 mainnet. All writes execute strictly on disposable loopback Anvil (31337).
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  createPublicClient,
  createWalletClient,
  decodeAbiParameters,
  decodeFunctionData,
  encodeDeployData,
  encodeFunctionData,
  formatEther,
  formatUnits,
  getAddress,
  getContractAddress,
  http,
  keccak256,
  parseAbi,
  parseEventLogs,
  size,
  toFunctionSelector,
  toHex,
} from 'viem';

const REPO_ROOT = resolve(new URL('../../../..', import.meta.url).pathname);
const PUBLIC_RPC = 'https://rpc.xlayer.tech';
const PORT = 19731;

const MAINNET = {
  chainId: 196,
  founder: getAddress('0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937'),
  deployer: getAddress('0x36664cC6D129181572C7EF1b9572828A048B3914'),
  operator: getAddress('0x88D1EAD62979F500A7164e414C23463e825c3bb2'),
  liveSwapAdapter: getAddress('0xEccBcD919d9A229CFb69D0a06696A2FAc7D9fC66'),
  liveExecutionPolicy: getAddress('0x5d27B559D483b56D674929958015c1A8D24eFb48'),
  wokb: getAddress('0xe538905cf8410324e03A5A23C1c177a474D59b2b'),
  usdc: getAddress('0xB6CEceAB302E2E4948951eE7843FC24E92933061'),
  sparkUsdc: getAddress('0xf90E63079D97a0A1f479b2b168457F420CAFf6ba'),
  uniV3Router: getAddress('0x4f0C28f5926AFDA16bf2506D5D9e57Ea190f9bcA'),
  gasOracle: getAddress('0x420000000000000000000000000000000000000F'),
  okbFeed: getAddress('0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE'),
  tapeout: {
    factory: getAddress('0x1f09DAeFA827f02CBb40967cc91b259763760761'),
    cpu: getAddress('0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5'),
    cpuIndex: 410,
    beacon: getAddress('0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C'),
    implementation: getAddress('0x977f217887E085D298Cb3819cDAD5A0ee35F29B2'),
    components: getAddress('0x3896076BE165d6a7eC2a70CCF6876673fE245007'),
  },
};

const vaultProposal = JSON.parse(
  readFileSync(resolve(REPO_ROOT, 'evidence/release-20261130/contracts/tapeout-vault-circuit-proposal-196.json'), 'utf8'),
);

function loadArtifact(relPath) {
  return JSON.parse(readFileSync(resolve(REPO_ROOT, 'contracts/expansion/out', relPath), 'utf8'));
}

function sha256Hex(hexData) {
  const buf = hexData === '0x' ? Buffer.alloc(0) : Buffer.from(hexData.slice(2), 'hex');
  return createHash('sha256').update(buf).digest('hex');
}

function flattenTrace(frame) {
  return [frame, ...(frame.calls ?? []).flatMap(flattenTrace)];
}

const sponsorAbi = parseAbi([
  'function balanceOf(address account, uint256 id) view returns (uint256)',
  'function TAPEOUT_FEE() view returns (uint256)',
  'function tapeout(bytes netlist, uint32 nIn, uint32 nOut) payable',
  'function nextId() view returns (uint256)',
  'function netlist(uint256 id) view returns (bytes)',
  'function circuitInfo(uint256 id) view returns (uint32, uint32, uint32, uint32)',
  'function eval(uint256 id, bytes inputs) view returns (bytes)',
]);

const erc20Abi = parseAbi([
  'function deposit() payable',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function transfer(address to, uint256 amount) returns (bool)',
  'function balanceOf(address owner) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
]);

const sparkAbi = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function asset() view returns (address)',
  'function getImplementation() view returns (address)',
  'function totalAssets() view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function depositCap() view returns (uint256)',
  'function maxDeposit(address) view returns (uint256)',
  'function maxWithdraw(address) view returns (uint256)',
  'function maxRedeem(address) view returns (uint256)',
  'function convertToAssets(uint256) view returns (uint256)',
  'function convertToShares(uint256) view returns (uint256)',
  'function previewDeposit(uint256) view returns (uint256)',
  'function previewRedeem(uint256) view returns (uint256)',
  'function previewWithdraw(uint256) view returns (uint256)',
  'function vsr() view returns (uint256)',
  'function chi() view returns (uint256)',
  'function getRoleMemberCount(bytes32) view returns (uint256)',
  'function getRoleMember(bytes32,uint256) view returns (address)',
]);

const routerAbi = parseAbi([
  'function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96)) payable returns (uint256)',
]);

const feedAbi = parseAbi(['function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)']);

async function main() {
  // 1. Offline build of exact P1 contracts
  execFileSync(
    'forge',
    [
      'build',
      '--root',
      'contracts/expansion',
      '--offline',
      'src/mainnet/NativeVaultPolicy.sol',
      'src/mainnet/MainnetSparkVaultAdapter.sol',
      'src/mainnet/MainnetVaultAccount.sol',
    ],
    { cwd: REPO_ROOT, stdio: 'inherit' },
  );
  const gitCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT }).toString().trim();

  // 2. Read-only live X Layer 196 snapshot (10 blocks behind head for non-reorg stability)
  const upstream = createPublicClient({ transport: http(PUBLIC_RPC, { retryCount: 2, timeout: 60_000 }), cacheTime: 0 });
  assert.equal(await upstream.getChainId(), 196);
  const latest = await upstream.getBlock({ blockTag: 'latest' });
  const pinBlock = await upstream.getBlock({ blockNumber: latest.number - 10n });
  const bn = pinBlock.number;

  const [
    founderOkbLive,
    founderNonceLive,
    founderNandLive,
    deployerOkbLive,
    deployerNonceLive,
    operatorOkbLive,
    cpuNextIdLive,
    tapeoutFeeLive,
    okbRound,
    vName,
    vSym,
    vDec,
    vAsset,
    vImpl,
    vTotalAssets,
    vTotalSupply,
    vCap,
    vMaxDep,
    vCash,
    vConv1e6,
    vConvShares2e6,
    vPrevDep2e6,
    vPrevWdr2e6,
    vVsr,
    vChi,
    vCode,
    uCode,
    eip1967ImplSlot,
    eip1967AdminSlot,
  ] = await Promise.all([
    upstream.getBalance({ address: MAINNET.founder, blockNumber: bn }),
    upstream.getTransactionCount({ address: MAINNET.founder, blockNumber: bn }),
    upstream.readContract({ address: MAINNET.tapeout.components, abi: sponsorAbi, functionName: 'balanceOf', args: [MAINNET.founder, 0n], blockNumber: bn }),
    upstream.getBalance({ address: MAINNET.deployer, blockNumber: bn }),
    upstream.getTransactionCount({ address: MAINNET.deployer, blockNumber: bn }),
    upstream.getBalance({ address: MAINNET.operator, blockNumber: bn }),
    upstream.readContract({ address: MAINNET.tapeout.cpu, abi: sponsorAbi, functionName: 'nextId', blockNumber: bn }),
    upstream.readContract({ address: MAINNET.tapeout.cpu, abi: sponsorAbi, functionName: 'TAPEOUT_FEE', blockNumber: bn }),
    upstream.readContract({ address: MAINNET.okbFeed, abi: feedAbi, functionName: 'latestRoundData', blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'name', blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'symbol', blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'decimals', blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'asset', blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'getImplementation', blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'totalAssets', blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'totalSupply', blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'depositCap', blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'maxDeposit', args: [MAINNET.founder], blockNumber: bn }),
    upstream.readContract({ address: MAINNET.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [MAINNET.sparkUsdc], blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'convertToAssets', args: [1_000_000n], blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'convertToShares', args: [2_000_000n], blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'previewDeposit', args: [2_000_000n], blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'previewWithdraw', args: [2_000_000n], blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'vsr', blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'chi', blockNumber: bn }),
    upstream.getCode({ address: MAINNET.sparkUsdc, blockNumber: bn }),
    upstream.getCode({ address: MAINNET.usdc, blockNumber: bn }),
    upstream.getStorageAt({ address: MAINNET.sparkUsdc, slot: '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc', blockNumber: bn }),
    upstream.getStorageAt({ address: MAINNET.sparkUsdc, slot: '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103', blockNumber: bn }),
  ]);

  const [vImplCode, vPrevRed2e6, vConvRed2e6] = await Promise.all([
    upstream.getCode({ address: vImpl, blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'previewRedeem', args: [vPrevDep2e6], blockNumber: bn }),
    upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'convertToAssets', args: [vPrevDep2e6], blockNumber: bn }),
  ]);

  const roleNames = {
    DEFAULT_ADMIN_ROLE: '0x0000000000000000000000000000000000000000000000000000000000000000',
    SETTER_ROLE: keccak256(toHex('SETTER_ROLE')),
    TAKER_ROLE: keccak256(toHex('TAKER_ROLE')),
    UPGRADER_ROLE: keccak256(toHex('UPGRADER_ROLE')),
  };
  const sparkRoleMembers = {};
  for (const [label, role] of Object.entries(roleNames)) {
    const cnt = await upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'getRoleMemberCount', args: [role], blockNumber: bn });
    sparkRoleMembers[label] = [];
    for (let i = 0n; i < cnt && i < 10n; i++) {
      sparkRoleMembers[label].push(
        await upstream.readContract({ address: MAINNET.sparkUsdc, abi: sparkAbi, functionName: 'getRoleMember', args: [role, i], blockNumber: bn }),
      );
    }
  }

  assert.equal(cpuNextIdLive, 4n, `Expected CPU #410 nextId=4, got ${cpuNextIdLive}`);
  assert.equal(founderNandLive, 209n, `Expected founder unused NAND=209, got ${founderNandLive}`);
  assert.equal(Number(deployerNonceLive), 5, `Expected deployer nonce=5, got ${deployerNonceLive}`);
  const okbPriceUsd = Number(okbRound[1]) / 1e8;

  // 3. Deterministic CREATE addresses for P1-B from Deployer's live nonce (5, 6, 7)
  const deployerStartNonce = BigInt(deployerNonceLive);
  const expectedCircuitId = cpuNextIdLive + 1n; // 5n
  const predictedVaultPolicy = getContractAddress({ from: MAINNET.deployer, nonce: deployerStartNonce });
  const predictedVaultAdapter = getContractAddress({ from: MAINNET.deployer, nonce: deployerStartNonce + 1n });
  const predictedVaultAccount = getContractAddress({ from: MAINNET.deployer, nonce: deployerStartNonce + 2n });

  const artVaultPolicy = loadArtifact('NativeVaultPolicy.sol/NativeVaultPolicy.json');
  const artVaultAdapter = loadArtifact('MainnetSparkVaultAdapter.sol/MainnetSparkVaultAdapter.json');
  const artVaultAccount = loadArtifact('MainnetVaultAccount.sol/MainnetVaultAccount.json');

  const vaultPolicyArgs = [expectedCircuitId];
  const vaultAdapterArgs = [MAINNET.sparkUsdc, MAINNET.usdc];
  const vaultAccountArgs = [
    MAINNET.founder,
    MAINNET.liveSwapAdapter,
    MAINNET.liveExecutionPolicy,
    predictedVaultPolicy,
    predictedVaultAdapter,
  ];

  const vaultPolicyInit = encodeDeployData({ abi: artVaultPolicy.abi, bytecode: artVaultPolicy.bytecode.object, args: vaultPolicyArgs });
  const vaultAdapterInit = encodeDeployData({ abi: artVaultAdapter.abi, bytecode: artVaultAdapter.bytecode.object, args: vaultAdapterArgs });
  const vaultAccountInit = encodeDeployData({ abi: artVaultAccount.abi, bytecode: artVaultAccount.bytecode.object, args: vaultAccountArgs });

  // 4. Spawn fresh loopback Anvil fork of X Layer 196 at pinBlock
  const localUrl = `http://127.0.0.1:${PORT}`;
  const busy = await fetch(localUrl, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false);
  assert(!busy, `Port ${PORT} already in use`);

  const anvil = spawn(
    'anvil',
    [
      '--host',
      '127.0.0.1',
      '--port',
      String(PORT),
      '--chain-id',
      '31337',
      '--fork-url',
      PUBLIC_RPC,
      '--fork-block-number',
      String(bn),
      '--no-storage-caching',
      '--silent',
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  const exited = once(anvil, 'exit');
  const stop = () => anvil.kill('SIGTERM');
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  try {
    const node = createPublicClient({ transport: http(localUrl, { retryCount: 0, timeout: 120_000 }), cacheTime: 0 });
    const wallet = createWalletClient({ transport: http(localUrl, { retryCount: 0, timeout: 120_000 }) });

    let nodeInfo;
    for (let i = 0; i < 120 && !nodeInfo; i++) {
      assert(anvil.exitCode === null && anvil.signalCode === null, 'Anvil exited unexpectedly');
      try {
        nodeInfo = await node.request({ method: 'anvil_nodeInfo' });
      } catch {
        await delay(250);
      }
    }
    assert.equal(await node.getChainId(), 31337);
    assert.equal((await node.getBlock()).hash, pinBlock.hash);

    const [funder] = await wallet.getAddresses();
    const read = (address, abi, functionName, args = []) => node.readContract({ address, abi, functionName, args });

    // Impersonate actual mainnet wallets locally on disposable fork (NO balance top-up for Founder or Deployer!)
    for (const who of [MAINNET.founder, MAINNET.deployer, MAINNET.operator]) {
      await node.request({ method: 'anvil_impersonateAccount', params: [who] });
    }
    // Ensure operator has enough gas on fork if its mainnet OKB is low (leave Founder and Deployer balances 100% authentic!)
    if (operatorOkbLive < 10_000_000_000_000_000n) {
      await node.request({ method: 'anvil_setBalance', params: [MAINNET.operator, toHex(10_000_000_000_000_000n)] });
    }

    const receipts = [];
    const send = async (label, actor, request, expectedStatus = 'success') => {
      await node.request({
        method: 'evm_setNextBlockTimestamp',
        params: [toHex(pinBlock.timestamp + BigInt(receipts.length) + 1n)],
      });
      const hash = await wallet.sendTransaction({
        account: actor,
        chain: null,
        gas: 6_000_000n,
        maxFeePerGas: 20_000_000n,
        maxPriorityFeePerGas: 1n,
        ...request,
      });
      let mined;
      for (let i = 0; i < 240 && !mined; i++) {
        mined = await node.request({ method: 'eth_getTransactionReceipt', params: [hash] });
        if (!mined) await delay(150);
      }
      assert(mined, `Missing receipt for ${label}`);
      const r = await node.getTransactionReceipt({ hash });
      assert.equal(r.status, expectedStatus, `${label} expected ${expectedStatus}, got ${r.status}`);
      receipts.push({
        label,
        actor,
        hash,
        to: r.to,
        created: r.contractAddress,
        status: r.status,
        gasUsed: r.gasUsed,
        effectiveGasPrice: r.effectiveGasPrice,
      });
      console.error(`[p1-fork] ${label} -> ${r.status} (gas: ${r.gasUsed})`);
      return r;
    };

    // === PROPOSAL P1-A: Founder fabricates VAULT_POLICY_V1 (66 NAND) using existing 209 unused NAND ===
    const rFab = await send('P1-A: Founder fabricates VAULT_POLICY_V1 on CPU #410 (uses 66 of 209 NAND)', MAINNET.founder, {
      to: MAINNET.tapeout.cpu,
      data: vaultProposal.unsignedTransaction.data,
      value: tapeoutFeeLive,
    });
    const newCircuitId = await read(MAINNET.tapeout.cpu, sponsorAbi, 'nextId');
    assert.equal(newCircuitId, 5n, `Expected circuitId=5, got ${newCircuitId}`);
    const founderNandAfter = await read(MAINNET.tapeout.components, sponsorAbi, 'balanceOf', [MAINNET.founder, 0n]);
    assert.equal(founderNandAfter, 143n, `Expected 143 unused NAND remaining, got ${founderNandAfter}`);

    // Verify circuitInfo, netlist, and ALL 49 vectors live on CPU #410 circuit #5!
    const [dims5, nl5] = await Promise.all([
      read(MAINNET.tapeout.cpu, sponsorAbi, 'circuitInfo', [5n]),
      read(MAINNET.tapeout.cpu, sponsorAbi, 'netlist', [5n]),
    ]);
    assert.deepEqual(dims5, [20, 1, 0, 66]);
    assert.equal(keccak256(nl5), vaultProposal.circuit.netlistHash);

    let liveVectorsPassed = 0;
    for (const v of vaultProposal.verification.vectors) {
      const out5 = await read(MAINNET.tapeout.cpu, sponsorAbi, 'eval', [5n, v.inputs]);
      assert.equal(out5, v.expectedVaultPolicy, `Live CPU #410 circuit #5 mismatch on ${v.label}`);
      const out4 = await read(MAINNET.tapeout.cpu, sponsorAbi, 'eval', [4n, v.inputs]);
      assert.equal(out4, v.executionV2Circuit4Output, `Live CPU #410 circuit #4 mismatch on ${v.label}`);
      liveVectorsPassed++;
    }
    console.error(`[p1-fork] Verified all ${liveVectorsPassed} vectors live on CPU #410 circuits #5 and #4!`);

    // === PROPOSAL P1-B: Dedicated Deployer (existing 0.00092164 OKB, nonce 5..7) deploys 3 P1 contracts ===
    const deployerBalBefore = await node.getBalance({ address: MAINNET.deployer });
    assert.equal(deployerBalBefore, deployerOkbLive);

    const rDepPolicy = await send('P1-B Tx1 (nonce 5): Deploy NativeVaultPolicy(5)', MAINNET.deployer, { data: vaultPolicyInit });
    const rDepAdapter = await send('P1-B Tx2 (nonce 6): Deploy MainnetSparkVaultAdapter(spUSDC, USDC)', MAINNET.deployer, { data: vaultAdapterInit });
    const rDepAccount = await send('P1-B Tx3 (nonce 7): Deploy MainnetVaultAccount', MAINNET.deployer, { data: vaultAccountInit });

    assert.equal(getAddress(rDepPolicy.contractAddress), predictedVaultPolicy, 'NativeVaultPolicy address mismatch');
    assert.equal(getAddress(rDepAdapter.contractAddress), predictedVaultAdapter, 'MainnetSparkVaultAdapter address mismatch');
    assert.equal(getAddress(rDepAccount.contractAddress), predictedVaultAccount, 'MainnetVaultAccount address mismatch');

    const deployerBalAfter = await node.getBalance({ address: MAINNET.deployer });
    const deployerSpentWei = deployerBalBefore - deployerBalAfter;
    const deployTotalGas = rDepPolicy.gasUsed + rDepAdapter.gasUsed + rDepAccount.gasUsed;

    // Acquire 2.00 real USDC via funder -> Uniswap V3 WOKB/USDC swap so Founder can fund MainnetVaultAccount authentically
    await send('Fork test helper: wrap 0.04 OKB for USDC liquidity', funder, {
      to: MAINNET.wokb,
      data: encodeFunctionData({ abi: erc20Abi, functionName: 'deposit' }),
      value: 40_000_000_000_000_000n,
    });
    await send('Fork test helper: approve Uniswap V3 Router', funder, {
      to: MAINNET.wokb,
      data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [MAINNET.uniV3Router, 40_000_000_000_000_000n] }),
    });
    await send('Fork test helper: swap 0.04 WOKB -> real USDC to supply founder 2.00 USDC', funder, {
      to: MAINNET.uniV3Router,
      data: encodeFunctionData({
        abi: routerAbi,
        functionName: 'exactInputSingle',
        args: [
          {
            tokenIn: MAINNET.wokb,
            tokenOut: MAINNET.usdc,
            fee: 500,
            recipient: funder,
            amountIn: 40_000_000_000_000_000n,
            amountOutMinimum: 2_500_000n,
            sqrtPriceLimitX96: 0n,
          },
        ],
      }),
    });
    await send('Fork test helper: transfer 2.00 USDC to founder', funder, {
      to: MAINNET.usdc,
      data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [MAINNET.founder, 2_000_000n] }),
    });

    // === FOUNDER SETUP: fund 2.00 USDC, setVaultDepositLimits(2.50 USDC, 0.95 spUSDC/USDC), grant VAULT_DEPOSIT & VAULT_REDEEM ===
    const minSharesPerAssetWad = 950_000_000_000_000_000n; // 0.95 spUSDC/USDC (live rate ~0.993 spUSDC/USDC)
    const maxVaultPos = 2_500_000n; // 2.50 USDC cap
    const grantDeadline = pinBlock.timestamp + 86_400n; // 24h
    const maxRedeemShares = 2_050_000n; // bounded share budget covering 2.00 USDC (~1.986M shares)

    const rFundUsdc = await send('Founder funds MainnetVaultAccount with 2.00 USDC', MAINNET.founder, {
      to: MAINNET.usdc,
      data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [predictedVaultAccount, 2_000_000n] }),
    });
    const rSetLimits = await send('Founder sets vault limits (2.50 USDC cap, 0.95 minShares/USDC)', MAINNET.founder, {
      to: predictedVaultAccount,
      data: encodeFunctionData({ abi: artVaultAccount.abi, functionName: 'setVaultDepositLimits', args: [maxVaultPos, minSharesPerAssetWad] }),
    });
    const rGrantDep = await send('Founder grants VAULT_DEPOSIT (1.50/call, 2.00 cum, 24h)', MAINNET.founder, {
      to: predictedVaultAccount,
      data: encodeFunctionData({
        abi: artVaultAccount.abi,
        functionName: 'setGrant',
        args: [MAINNET.operator, predictedVaultAdapter, 6, MAINNET.usdc, 1_500_000n, 2_000_000n, grantDeadline],
      }),
    });

    // Cross-op isolation check: operator with VAULT_DEPOSIT grant CANNOT swap or redeem!
    const rIsoSwap = await send(
      'Cross-op isolation: VAULT_DEPOSIT grant rejected on swapExactIn',
      MAINNET.operator,
      {
        to: predictedVaultAccount,
        data: encodeFunctionData({ abi: artVaultAccount.abi, functionName: 'swapExactIn', args: [MAINNET.usdc, 1_000_000n, 1n, grantDeadline] }),
      },
      'reverted',
    );
    const isoSwapTrace = await node.request({ method: 'debug_traceTransaction', params: [rIsoSwap.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(isoSwapTrace.output.slice(0, 10), toFunctionSelector('OperatorNotAuthorized()'));

    // Excess per-call deposit (1.60 USDC > 1.50 maxPerCall) rejected
    const rOverPerCall = await send(
      'Budget check: 1.60 USDC deposit (>1.50 per-call) rejected',
      MAINNET.operator,
      {
        to: predictedVaultAccount,
        data: encodeFunctionData({ abi: artVaultAccount.abi, functionName: 'depositToVault', args: [1_600_000n, 1_500_000n, grantDeadline] }),
      },
      'reverted',
    );
    const overTrace = await node.request({ method: 'debug_traceTransaction', params: [rOverPerCall.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(overTrace.output.slice(0, 10), toFunctionSelector('BudgetExceeded()'));

    // 101 bps slippage on depositToVault denied by LIVE CPU #410 circuit #5 (VaultPolicyDenied)!
    const depAmount = 1_500_000n; // 1.50 USDC
    const expShares = await read(predictedVaultAdapter, artVaultAdapter.abi, 'quoteDeposit', [predictedVaultAccount, depAmount]);
    const minShares101 = expShares - (expShares * 101n) / 10_000n;
    const rDeny101 = await send(
      'Native TapeOut circuit #5 denies 101 bps vault deposit slippage',
      MAINNET.operator,
      {
        to: predictedVaultAccount,
        data: encodeFunctionData({ abi: artVaultAccount.abi, functionName: 'depositToVault', args: [depAmount, minShares101, grantDeadline] }),
      },
      'reverted',
    );
    const deny101Trace = await node.request({ method: 'debug_traceTransaction', params: [rDeny101.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(deny101Trace.output.slice(0, 10), toFunctionSelector('VaultPolicyDenied()'));
    const deny101CpuCalls = flattenTrace(deny101Trace)
      .filter((f) => f.type === 'STATICCALL' && f.to && getAddress(f.to) === MAINNET.tapeout.cpu && f.input.startsWith(toFunctionSelector('eval(uint256,bytes)')))
      .map((f) => ({
        circuitId: decodeFunctionData({ abi: sponsorAbi, data: f.input }).args[0],
        decision: decodeAbiParameters([{ type: 'bytes' }], f.output)[0],
        gasUsed: BigInt(f.gasUsed),
      }));
    assert.equal(deny101CpuCalls.length, 1);
    assert.equal(deny101CpuCalls[0].circuitId, 5n);
    assert.equal(deny101CpuCalls[0].decision, '0x00');

    // Authorized 1.50 USDC deposit into real Spark spUSDC gated by circuit #5!
    const rDep = await send('Operator deposits 1.50 USDC into real Spark spUSDC (circuit #5)', MAINNET.operator, {
      to: predictedVaultAccount,
      data: encodeFunctionData({ abi: artVaultAccount.abi, functionName: 'depositToVault', args: [depAmount, expShares, grantDeadline] }),
    });
    const depTrace = await node.request({ method: 'debug_traceTransaction', params: [rDep.transactionHash, { tracer: 'callTracer' }] });
    const depCpuCalls = flattenTrace(depTrace)
      .filter((f) => f.type === 'STATICCALL' && f.to && getAddress(f.to) === MAINNET.tapeout.cpu && f.input.startsWith(toFunctionSelector('eval(uint256,bytes)')))
      .map((f) => ({
        circuitId: decodeFunctionData({ abi: sponsorAbi, data: f.input }).args[0],
        decision: decodeAbiParameters([{ type: 'bytes' }], f.output)[0],
        gasUsed: BigInt(f.gasUsed),
      }));
    assert.equal(depCpuCalls.length, 1);
    assert.equal(depCpuCalls[0].circuitId, 5n);
    assert.equal(depCpuCalls[0].decision, '0x01');

    const posAfterDep = await read(predictedVaultAccount, artVaultAccount.abi, 'vaultPosition');
    const allowAfterDep = await read(MAINNET.usdc, erc20Abi, 'allowance', [predictedVaultAccount, MAINNET.sparkUsdc]);
    assert.equal(allowAfterDep, 0n);
    assert.equal(posAfterDep[0], expShares);

    // Cross-op isolation: operator CANNOT redeem before VAULT_REDEEM grant exists
    const rIsoRedeem = await send(
      'Cross-op isolation: VAULT_DEPOSIT grant rejected on redeemFromVault',
      MAINNET.operator,
      {
        to: predictedVaultAccount,
        data: encodeFunctionData({ abi: artVaultAccount.abi, functionName: 'redeemFromVault', args: [expShares, 1_400_000n, grantDeadline] }),
      },
      'reverted',
    );
    const isoRedTrace = await node.request({ method: 'debug_traceTransaction', params: [rIsoRedeem.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(isoRedTrace.output.slice(0, 10), toFunctionSelector('OperatorNotAuthorized()'));

    // Grant bounded VAULT_REDEEM (op=7), test 101 bps deny on redeem, then execute partial redeem (1.0M shares)
    const rGrantRed = await send('Founder grants VAULT_REDEEM (bounded shares, 24h)', MAINNET.founder, {
      to: predictedVaultAccount,
      data: encodeFunctionData({
        abi: artVaultAccount.abi,
        functionName: 'setGrant',
        args: [MAINNET.operator, predictedVaultAdapter, 7, MAINNET.sparkUsdc, maxRedeemShares, maxRedeemShares, grantDeadline],
      }),
    });

    const partialRedeemShares = 1_000_000n;
    const expRedAssets = await read(predictedVaultAdapter, artVaultAdapter.abi, 'quoteRedeem', [predictedVaultAccount, partialRedeemShares]);
    const minRed101 = expRedAssets - (expRedAssets * 101n) / 10_000n;
    const rRedDeny101 = await send(
      'Native TapeOut circuit #5 denies 101 bps vault redeem slippage',
      MAINNET.operator,
      {
        to: predictedVaultAccount,
        data: encodeFunctionData({ abi: artVaultAccount.abi, functionName: 'redeemFromVault', args: [partialRedeemShares, minRed101, grantDeadline] }),
      },
      'reverted',
    );
    const redDenyTrace = await node.request({ method: 'debug_traceTransaction', params: [rRedDeny101.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(redDenyTrace.output.slice(0, 10), toFunctionSelector('VaultPolicyDenied()'));

    const rRed = await send('Operator redeems 1.00 spUSDC back to USDC (circuit #5)', MAINNET.operator, {
      to: predictedVaultAccount,
      data: encodeFunctionData({ abi: artVaultAccount.abi, functionName: 'redeemFromVault', args: [partialRedeemShares, expRedAssets, grantDeadline] }),
    });
    const redTrace = await node.request({ method: 'debug_traceTransaction', params: [rRed.transactionHash, { tracer: 'callTracer' }] });
    const redCpuCalls = flattenTrace(redTrace)
      .filter((f) => f.type === 'STATICCALL' && f.to && getAddress(f.to) === MAINNET.tapeout.cpu && f.input.startsWith(toFunctionSelector('eval(uint256,bytes)')))
      .map((f) => ({
        circuitId: decodeFunctionData({ abi: sponsorAbi, data: f.input }).args[0],
        decision: decodeAbiParameters([{ type: 'bytes' }], f.output)[0],
        gasUsed: BigInt(f.gasUsed),
      }));
    assert.equal(redCpuCalls.length, 1);
    assert.equal(redCpuCalls[0].circuitId, 5n);
    assert.equal(redCpuCalls[0].decision, '0x01');

    // Emergency revokeAllOperators() -> post-revoke operator blocked
    const rRevokeAll = await send('Founder calls emergency revokeAllOperators()', MAINNET.founder, {
      to: predictedVaultAccount,
      data: encodeFunctionData({ abi: artVaultAccount.abi, functionName: 'revokeAllOperators' }),
    });
    const rPostRevoke = await send(
      'Operator rejected after emergency revokeAllOperators()',
      MAINNET.operator,
      {
        to: predictedVaultAccount,
        data: encodeFunctionData({ abi: artVaultAccount.abi, functionName: 'depositToVault', args: [200_000n, 190_000n, grantDeadline] }),
      },
      'reverted',
    );
    const postRevTrace = await node.request({ method: 'debug_traceTransaction', params: [rPostRevoke.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(postRevTrace.output.slice(0, 10), toFunctionSelector('OperatorNotAuthorized()'));

    // Owner recovery EVEN UNDER SIMULATED CPU OUTAGE (etch CPU #410 to 0x00 temporarily on fork!)
    const origCpuCode = await node.getCode({ address: MAINNET.tapeout.cpu });
    await node.request({ method: 'anvil_setCode', params: [MAINNET.tapeout.cpu, '0x00'] });
    const remShares = await read(MAINNET.sparkUsdc, erc20Abi, 'balanceOf', [predictedVaultAccount]);
    const remUsdc = await read(MAINNET.usdc, erc20Abi, 'balanceOf', [predictedVaultAccount]);
    const rExitShares = await send('Owner exits remaining spUSDC shares in-kind DURING simulated CPU outage', MAINNET.founder, {
      to: predictedVaultAccount,
      data: encodeFunctionData({ abi: artVaultAccount.abi, functionName: 'exitVaultShares', args: [remShares] }),
    });
    const rWithdrawUsdc = await send('Owner withdraws all idle USDC DURING simulated CPU outage', MAINNET.founder, {
      to: predictedVaultAccount,
      data: encodeFunctionData({ abi: artVaultAccount.abi, functionName: 'withdraw', args: [MAINNET.usdc, remUsdc] }),
    });
    await node.request({ method: 'anvil_setCode', params: [MAINNET.tapeout.cpu, origCpuCode] });

    const finalAcctUsdc = await read(MAINNET.usdc, erc20Abi, 'balanceOf', [predictedVaultAccount]);
    const finalAcctShares = await read(MAINNET.sparkUsdc, erc20Abi, 'balanceOf', [predictedVaultAccount]);
    const founderUsdcFinal = await read(MAINNET.usdc, erc20Abi, 'balanceOf', [MAINNET.founder]);
    const founderSharesFinal = await read(MAINNET.sparkUsdc, erc20Abi, 'balanceOf', [MAINNET.founder]);
    assert.equal(finalAcctUsdc, 0n);
    assert.equal(finalAcctShares, 0n);
    assert.equal(founderUsdcFinal, remUsdc);
    assert.equal(founderSharesFinal, remShares);

    // 5. Build consolidated unsigned P1-A + P1-B deployment, funding & recovery packet
    const maxFeeWei = 50_000_000n; // 0.05 gwei (2.5x spot)
    const GAS = {
      p1aFabricate: 620_000n,
      p1bPolicy: 750_000n,
      p1bAdapter: 980_000n,
      p1bAccount: 4_100_000n,
      fundUsdc: 90_000n,
      setLimits: 100_000n,
      grantDep: 220_000n,
      grantRed: 160_000n,
      revokeAll: 80_000n,
      withdraw: 110_000n,
      exitShares: 110_000n,
    };

    const p1bDeployGasCeiling = GAS.p1bPolicy + GAS.p1bAdapter + GAS.p1bAccount;
    const p1bDeployCeilingWei = p1bDeployGasCeiling * maxFeeWei;
    const p1bSpotWei = deployTotalGas * (pinBlock.baseFeePerGas ?? 20_000_000n);
    const deployerCoversWithZeroTopup = deployerOkbLive >= p1bDeployCeilingWei;
    assert(deployerCoversWithZeroTopup, 'Deployer balance must cover P1-B ceiling with zero extra funding!');

    const makeEnvelope = ({ id, label, from, nonce, to, predictedAddress, value, gas, data }) => ({
      id,
      label,
      chainId: '0xc4',
      type: '0x2',
      from,
      expectedNonce: nonce.toString(),
      to,
      predictedAddress: predictedAddress ?? null,
      value: toHex(value),
      valueOKB: formatEther(value),
      gas: toHex(gas),
      gasDecimal: gas.toString(),
      maxFeePerGas: toHex(maxFeeWei),
      maxPriorityFeePerGas: '0x1',
      dataBytes: size(data),
      dataSha256: sha256Hex(data),
      dataKeccak256: keccak256(data),
      data,
    });

    const p1Packet = {
      schema: 'peridot-mainnet-spark-p1-packet-v1',
      status: 'unsigned-ready-for-founder-and-deployer-review',
      chainId: 196,
      network: 'X Layer Mainnet',
      rpcUrl: PUBLIC_RPC,
      provenance: {
        gitCommit,
        compiler: 'solc 0.8.26 (paris, via_ir=true, optimizer_runs=200)',
        upstreamBlock: bn,
        upstreamBlockHash: pinBlock.hash,
        upstreamTimestamp: pinBlock.timestamp,
        baseFeePerGasWei: pinBlock.baseFeePerGas ?? 20_000_000n,
        okbUsdReference: okbPriceUsd,
      },
      actors: {
        founder: { address: MAINNET.founder, liveNonce: founderNonceLive, liveOkb: formatEther(founderOkbLive), unusedNand: founderNandLive },
        deployer: {
          address: MAINNET.deployer,
          liveNonce: deployerNonceLive,
          liveOkb: formatEther(deployerOkbLive),
          p1bObservedSpotCostOKB: formatEther(p1bSpotWei),
          p1bCeilingCostAt005GweiOKB: formatEther(p1bDeployCeilingWei),
          extraDeployerFundingNeededOKB: '0',
          deployerCoversCeilingWithZeroTopup: deployerCoversWithZeroTopup,
        },
        restrictedOperator: { address: MAINNET.operator, liveOkb: formatEther(operatorOkbLive) },
      },
      sparkLiveInspection11Points: {
        blockNumber: bn,
        vault: MAINNET.sparkUsdc,
        name: vName,
        symbol: vSym,
        decimals: vDec,
        vaultCodeHash: keccak256(vCode),
        underlyingUsdc: vAsset,
        usdcDecimals: 6,
        usdcCodeHash: keccak256(uCode),
        uupsImplementation: vImpl,
        implementationCodeHash: keccak256(vImplCode),
        eip1967ImplSlot,
        eip1967AdminSlot,
        roleMembers: sparkRoleMembers,
        totalAssetsUsdc: formatUnits(vTotalAssets, 6),
        totalSupplySpUsdc: formatUnits(vTotalSupply, 6),
        depositCapUsdc: formatUnits(vCap, 6),
        maxDepositUsdc: formatUnits(vMaxDep, 6),
        immediateLiquidityCashUsdc: formatUnits(vCash, 6),
        exchangeRateAssetsPer1SpUsdc: formatUnits(vConv1e6, 6),
        vsr: vVsr,
        chi: vChi,
        feeCheck2Usdc: {
          convertToShares: vConvShares2e6,
          previewDeposit: vPrevDep2e6,
          previewRedeem: vPrevRed2e6,
          convertToAssets: vConvRed2e6,
          previewWithdraw: vPrevWdr2e6,
          zeroDepositAndRedemptionFees: vConvShares2e6 === vPrevDep2e6 && vPrevRed2e6 === vConvRed2e6,
        },
      },
      proposalP1A_TapeOutCircuitFabrication: {
        circuitName: 'VAULT_POLICY_V1',
        expectedCircuitId: 5,
        gateCount: 66,
        netlistHash: vaultProposal.circuit.netlistHash,
        founderUnusedNandBefore: 209,
        founderUnusedNandAfter: 143,
        nandMintCostOKB: '0',
        observedForkGas: rFab.gasUsed,
        transaction: makeEnvelope({
          id: 'P1A_FABRICATE_VAULT_POLICY_V1',
          label: 'Fabricate VAULT_POLICY_V1 (66 NAND) on TapeOut CPU #410 -> circuit #5',
          from: MAINNET.founder,
          nonce: BigInt(founderNonceLive),
          to: MAINNET.tapeout.cpu,
          value: tapeoutFeeLive,
          gas: GAS.p1aFabricate,
          data: vaultProposal.unsignedTransaction.data,
        }),
      },
      proposalP1B_ContractDeployment: {
        existingLiveSwapPilotContractsReused: {
          SinglePoolSwapAdapter: MAINNET.liveSwapAdapter,
          NativeExecutionPolicy: MAINNET.liveExecutionPolicy,
        },
        predictedAddresses: {
          NativeVaultPolicy: predictedVaultPolicy,
          MainnetSparkVaultAdapter: predictedVaultAdapter,
          MainnetVaultAccount: predictedVaultAccount,
        },
        constructorArgs: {
          NativeVaultPolicy: vaultPolicyArgs,
          MainnetSparkVaultAdapter: vaultAdapterArgs,
          MainnetVaultAccount: vaultAccountArgs,
        },
        bytecodeHashes: {
          NativeVaultPolicy: { creationKeccak256: keccak256(vaultPolicyInit), compilerRuntimeHash: keccak256(artVaultPolicy.deployedBytecode.object), observedForkGas: rDepPolicy.gasUsed },
          MainnetSparkVaultAdapter: { creationKeccak256: keccak256(vaultAdapterInit), compilerRuntimeHash: keccak256(artVaultAdapter.deployedBytecode.object), observedForkGas: rDepAdapter.gasUsed },
          MainnetVaultAccount: { creationKeccak256: keccak256(vaultAccountInit), compilerRuntimeHash: keccak256(artVaultAccount.deployedBytecode.object), observedForkGas: rDepAccount.gasUsed },
        },
        transactions: [
          makeEnvelope({
            id: 'P1B_TX1_DEPLOY_NATIVE_VAULT_POLICY',
            label: 'Deploy NativeVaultPolicy(5)',
            from: MAINNET.deployer,
            nonce: deployerStartNonce,
            to: null,
            predictedAddress: predictedVaultPolicy,
            value: 0n,
            gas: GAS.p1bPolicy,
            data: vaultPolicyInit,
          }),
          makeEnvelope({
            id: 'P1B_TX2_DEPLOY_SPARK_VAULT_ADAPTER',
            label: 'Deploy MainnetSparkVaultAdapter(spUSDC, USDC)',
            from: MAINNET.deployer,
            nonce: deployerStartNonce + 1n,
            to: null,
            predictedAddress: predictedVaultAdapter,
            value: 0n,
            gas: GAS.p1bAdapter,
            data: vaultAdapterInit,
          }),
          makeEnvelope({
            id: 'P1B_TX3_DEPLOY_MAINNET_VAULT_ACCOUNT',
            label: 'Deploy MainnetVaultAccount',
            from: MAINNET.deployer,
            nonce: deployerStartNonce + 2n,
            to: null,
            predictedAddress: predictedVaultAccount,
            value: 0n,
            gas: GAS.p1bAccount,
            data: vaultAccountInit,
          }),
        ],
      },
      proposalP1C_FounderFundingAndGrants: {
        recoverableCapitalUSDC: '2.00',
        maxVaultPositionUSDC: '2.50',
        minVaultSharesPerAssetWad: minSharesPerAssetWad.toString(),
        transactions: [
          makeEnvelope({
            id: 'P1C_TX1_FUND_2_USDC',
            label: 'Transfer 2.00 USDC to MainnetVaultAccount (100% owner-recoverable)',
            from: MAINNET.founder,
            nonce: BigInt(founderNonceLive) + 1n,
            to: MAINNET.usdc,
            value: 0n,
            gas: GAS.fundUsdc,
            data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [predictedVaultAccount, 2_000_000n] }),
          }),
          makeEnvelope({
            id: 'P1C_TX2_SET_VAULT_LIMITS',
            label: 'Set vault limits (2.50 USDC cap, 0.95 spUSDC/USDC floor)',
            from: MAINNET.founder,
            nonce: BigInt(founderNonceLive) + 2n,
            to: predictedVaultAccount,
            value: 0n,
            gas: GAS.setLimits,
            data: encodeFunctionData({ abi: artVaultAccount.abi, functionName: 'setVaultDepositLimits', args: [maxVaultPos, minSharesPerAssetWad] }),
          }),
          makeEnvelope({
            id: 'P1C_TX3_GRANT_VAULT_DEPOSIT',
            label: 'Grant VAULT_DEPOSIT (1.50/call, 2.00 cum, 24h) to restricted operator',
            from: MAINNET.founder,
            nonce: BigInt(founderNonceLive) + 3n,
            to: predictedVaultAccount,
            value: 0n,
            gas: GAS.grantDep,
            data: encodeFunctionData({
              abi: artVaultAccount.abi,
              functionName: 'setGrant',
              args: [MAINNET.operator, predictedVaultAdapter, 6, MAINNET.usdc, 1_500_000n, 2_000_000n, grantDeadline],
            }),
          }),
          makeEnvelope({
            id: 'P1C_TX4_GRANT_VAULT_REDEEM',
            label: 'Grant VAULT_REDEEM (2.05 spUSDC shares, 24h) to restricted operator',
            from: MAINNET.founder,
            nonce: BigInt(founderNonceLive) + 4n,
            to: predictedVaultAccount,
            value: 0n,
            gas: GAS.grantRed,
            data: encodeFunctionData({
              abi: artVaultAccount.abi,
              functionName: 'setGrant',
              args: [MAINNET.operator, predictedVaultAdapter, 7, MAINNET.sparkUsdc, maxRedeemShares, maxRedeemShares, grantDeadline],
            }),
          }),
        ],
      },
      emergencyAndRecovery: {
        revokeAllOperators: {
          to: predictedVaultAccount,
          data: encodeFunctionData({ abi: artVaultAccount.abi, functionName: 'revokeAllOperators' }),
          gas: toHex(GAS.revokeAll),
        },
        withdrawUsdcSelector: toFunctionSelector('withdraw(address,uint256)'),
        exitVaultSharesSelector: toFunctionSelector('exitVaultShares(uint256)'),
      },
    };

    const forkEvidence = {
      schema: 'peridot-mainnet-spark-p1-fork-v1',
      mode: 'Anvil 31337 local fork of X Layer 196; zero mainnet transactions submitted',
      upstream: { blockNumber: bn, blockHash: pinBlock.hash, timestamp: pinBlock.timestamp, baseFeeWei: pinBlock.baseFeePerGas },
      p1aFabrication: {
        founder: MAINNET.founder,
        circuitId: newCircuitId,
        gateCount: 66,
        netlistHash: vaultProposal.circuit.netlistHash,
        unusedNandBefore: 209,
        unusedNandAfter: founderNandAfter,
        fabricationGas: rFab.gasUsed,
        liveVectorsVerifiedOnCpu410Circuits4And5: liveVectorsPassed,
      },
      p1bDeployment: {
        deployer: MAINNET.deployer,
        deployerBalanceBeforeWei: deployerBalBefore,
        deployerBalanceAfterWei: deployerBalAfter,
        deployerSpentWei,
        deployerSpentOKB: formatEther(deployerSpentWei),
        extraDeployerFundingNeededOKB: '0',
        totalDeployGas: deployTotalGas,
        NativeVaultPolicy: { address: predictedVaultPolicy, gasUsed: rDepPolicy.gasUsed },
        MainnetSparkVaultAdapter: { address: predictedVaultAdapter, gasUsed: rDepAdapter.gasUsed },
        MainnetVaultAccount: { address: predictedVaultAccount, gasUsed: rDepAccount.gasUsed },
      },
      lifecycleVerification: {
        crossOpSwapRejectedWithVaultGrant: true,
        excessPerCall160UsdcRejected: true,
        deposit101BpsDeniedByCircuit5: true,
        deposit101BpsCpu5EvalGas: deny101CpuCalls[0].gasUsed,
        depositedUsdc: '1.50',
        mintedSpUsdcShares: formatUnits(expShares, 6),
        depositCpu5EvalGas: depCpuCalls[0].gasUsed,
        usdcAllowanceAfterDeposit: allowAfterDep,
        crossOpRedeemRejectedBeforeRedeemGrant: true,
        redeem101BpsDeniedByCircuit5: true,
        redeemedShares: formatUnits(partialRedeemShares, 6),
        redeemedUsdc: formatUnits(expRedAssets, 6),
        redeemCpu5EvalGas: redCpuCalls[0].gasUsed,
        emergencyRevokeAllGas: rRevokeAll.gasUsed,
        postRevokeOperatorBlocked: true,
        ownerExitVaultSharesDuringCpuOutage: formatUnits(remShares, 6),
        ownerWithdrawUsdcDuringCpuOutage: formatUnits(remUsdc, 6),
        finalAccountBalances: { usdc: finalAcctUsdc, spUsdc: finalAcctShares },
      },
      receipts,
    };

    const packetOut = resolve(REPO_ROOT, 'evidence/release-20261130/contracts/mainnet-spark-p1-packet.json');
    const forkOut = resolve(REPO_ROOT, 'evidence/release-20261130/contracts/mainnet-spark-p1-fork.json');
    mkdirSync(dirname(packetOut), { recursive: true });
    const dump = (obj) => JSON.stringify(obj, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n';
    writeFileSync(packetOut, dump(p1Packet));
    writeFileSync(forkOut, dump(forkEvidence));

    console.log(`Wrote P1 packet: ${packetOut}`);
    console.log(`Wrote P1 fork evidence: ${forkOut}`);
    console.log(`Predicted P1-B addresses: VaultPolicy=${predictedVaultPolicy} | VaultAdapter=${predictedVaultAdapter} | VaultAccount=${predictedVaultAccount}`);
    console.log(`Deployer spent on fork: ${formatEther(deployerSpentWei)} OKB (existing balance ${formatEther(deployerOkbLive)} OKB -> ZERO top-up needed!)`);
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    if (anvil.exitCode === null && anvil.signalCode === null) stop();
    const timer = setTimeout(() => anvil.kill('SIGKILL'), 5000);
    try {
      await exited;
    } finally {
      clearTimeout(timer);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
