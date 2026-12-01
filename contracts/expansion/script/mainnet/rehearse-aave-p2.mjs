// Fresh X Layer 196 mainnet fork rehearsal + consolidated unsigned Aave V3 P2 packet builder.
// NEVER sends any transaction to X Layer 196 mainnet. All writes run strictly on disposable loopback Anvil (31337).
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
const PORT = 19739;

const MAINNET = {
  chainId: 196,
  founder: getAddress('0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937'),
  deployer: getAddress('0x36664cC6D129181572C7EF1b9572828A048B3914'),
  operator: getAddress('0x88D1EAD62979F500A7164e414C23463e825c3bb2'),
  wokb: getAddress('0xe538905cf8410324e03A5A23C1c177a474D59b2b'),
  usdc: getAddress('0xB6CEceAB302E2E4948951eE7843FC24E92933061'),
  uniV3Router: getAddress('0x4f0C28f5926AFDA16bf2506D5D9e57Ea190f9bcA'),
  okbFeed: getAddress('0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE'),
  aave: {
    provider: getAddress('0xdFf435BCcf782f11187D3a4454d96702eD78e092'),
    pool: getAddress('0xE3F3Caefdd7180F884c01E57f65Df979Af84f116'),
    dataProvider: getAddress('0x6C505C31714f14e8af2A03633EB2Cdfb4959138F'),
    aToken: getAddress('0x7Da9B238CBd6A227ff054704Ec5cF7e700f03414'),
  },
  tapeout: {
    factory: getAddress('0x1f09DAeFA827f02CBb40967cc91b259763760761'),
    cpu: getAddress('0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5'),
    cpuIndex: 410,
    beacon: getAddress('0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C'),
    implementation: getAddress('0x977f217887E085D298Cb3819cDAD5A0ee35F29B2'),
    components: getAddress('0x3896076BE165d6a7eC2a70CCF6876673fE245007'),
  },
};

const aaveProposal = JSON.parse(
  readFileSync(resolve(REPO_ROOT, 'evidence/release-20261130/contracts/tapeout-aave-circuit-proposal-196.json'), 'utf8'),
);

const loadArtifact = (relPath) => JSON.parse(readFileSync(resolve(REPO_ROOT, 'contracts/expansion/out', relPath), 'utf8'));
const sha256Hex = (hexData) =>
  createHash('sha256').update(hexData === '0x' ? Buffer.alloc(0) : Buffer.from(hexData.slice(2), 'hex')).digest('hex');
const flattenTrace = (frame) => [frame, ...(frame.calls ?? []).flatMap(flattenTrace)];

const sponsorAbi = parseAbi([
  'function balanceOf(address account, uint256 id) view returns (uint256)',
  'function TAPEOUT_FEE() view returns (uint256)',
  'function nextId() view returns (uint256)',
  'function netlist(uint256 id) view returns (bytes)',
  'function circuitInfo(uint256 id) view returns (uint32, uint32, uint32, uint32)',
  'function eval(uint256 id, bytes inputs) view returns (bytes)',
  'event TapedOut(uint256 indexed id, address indexed creator, uint32 gates)',
]);

const erc20Abi = parseAbi([
  'function deposit() payable',
  'function approve(address,uint256) returns (bool)',
  'function transfer(address,uint256) returns (bool)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
]);

const routerAbi = parseAbi([
  'function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96)) payable returns (uint256)',
]);

const aaveReadAbi = parseAbi([
  'function getPool() view returns (address)',
  'function getPoolDataProvider() view returns (address)',
  'function getReserveTokensAddresses(address) view returns (address,address,address)',
  'function getReserveConfigurationData(address) view returns (uint256,uint256,uint256,uint256,uint256,bool,bool,bool,bool,bool)',
  'function getReserveCaps(address) view returns (uint256,uint256)',
  'function getPaused(address) view returns (bool)',
  'function getReserveData(address) view returns (uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint40)',
  'function getVirtualUnderlyingBalance(address) view returns (uint128)',
]);

const feedAbi = parseAbi(['function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)']);

async function main() {
  execFileSync(
    'forge',
    [
      'build',
      '--root',
      'contracts/expansion',
      '--offline',
      'src/mainnet/NativeAavePolicy.sol',
      'src/mainnet/MainnetAaveV3Adapter.sol',
      'src/mainnet/MainnetAaveAccount.sol',
    ],
    { cwd: REPO_ROOT, stdio: 'inherit' },
  );
  const gitCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT }).toString().trim();

  const upstream = createPublicClient({ transport: http(PUBLIC_RPC, { retryCount: 2, timeout: 60_000 }), cacheTime: 0 });
  assert.equal(await upstream.getChainId(), 196);
  const latest = await upstream.getBlock({ blockTag: 'latest' });
  const pinBlock = await upstream.getBlock({ blockNumber: latest.number - 10n });
  const bn = pinBlock.number;

  const EIP1967_IMPL = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';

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
    poolImplSlot,
    provCode,
    poolCode,
    dataCode,
    usdcCode,
    aTokenCode,
    rTokens,
    rCfg,
    rCaps,
    rPaused,
    rData,
    vBal,
    aUsdcBal,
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
    upstream.getStorageAt({ address: MAINNET.aave.pool, slot: EIP1967_IMPL, blockNumber: bn }),
    upstream.getCode({ address: MAINNET.aave.provider, blockNumber: bn }),
    upstream.getCode({ address: MAINNET.aave.pool, blockNumber: bn }),
    upstream.getCode({ address: MAINNET.aave.dataProvider, blockNumber: bn }),
    upstream.getCode({ address: MAINNET.usdc, blockNumber: bn }),
    upstream.getCode({ address: MAINNET.aave.aToken, blockNumber: bn }),
    upstream.readContract({ address: MAINNET.aave.dataProvider, abi: aaveReadAbi, functionName: 'getReserveTokensAddresses', args: [MAINNET.usdc], blockNumber: bn }),
    upstream.readContract({ address: MAINNET.aave.dataProvider, abi: aaveReadAbi, functionName: 'getReserveConfigurationData', args: [MAINNET.usdc], blockNumber: bn }),
    upstream.readContract({ address: MAINNET.aave.dataProvider, abi: aaveReadAbi, functionName: 'getReserveCaps', args: [MAINNET.usdc], blockNumber: bn }),
    upstream.readContract({ address: MAINNET.aave.dataProvider, abi: aaveReadAbi, functionName: 'getPaused', args: [MAINNET.usdc], blockNumber: bn }),
    upstream.readContract({ address: MAINNET.aave.dataProvider, abi: aaveReadAbi, functionName: 'getReserveData', args: [MAINNET.usdc], blockNumber: bn }),
    upstream.readContract({ address: MAINNET.aave.pool, abi: aaveReadAbi, functionName: 'getVirtualUnderlyingBalance', args: [MAINNET.usdc], blockNumber: bn }),
    upstream.readContract({ address: MAINNET.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [MAINNET.aave.aToken], blockNumber: bn }),
  ]);

  const poolImpl = getAddress('0x' + poolImplSlot.slice(-40));
  const poolImplCode = await upstream.getCode({ address: poolImpl, blockNumber: bn });
  assert.equal(getAddress(rTokens[0]), MAINNET.aave.aToken);
  assert.equal(founderNandLive, 143n);
  assert.equal(Number(deployerNonceLive), 8);
  assert.equal(cpuNextIdLive, 5n);

  const okbPriceUsd = Number(okbRound[1]) / 1e8;
  const anticipatedCircuitId = cpuNextIdLive + 1n; // 6n
  const deployerStartNonce = BigInt(deployerNonceLive);

  const predictedPolicy = getContractAddress({ from: MAINNET.deployer, nonce: deployerStartNonce });
  const predictedAdapter = getContractAddress({ from: MAINNET.deployer, nonce: deployerStartNonce + 1n });
  const predictedAccount = getContractAddress({ from: MAINNET.deployer, nonce: deployerStartNonce + 2n });

  const artPolicy = loadArtifact('NativeAavePolicy.sol/NativeAavePolicy.json');
  const artAdapter = loadArtifact('MainnetAaveV3Adapter.sol/MainnetAaveV3Adapter.json');
  const artAccount = loadArtifact('MainnetAaveAccount.sol/MainnetAaveAccount.json');

  const policyArgs = [anticipatedCircuitId];
  const adapterArgs = [MAINNET.aave.provider, MAINNET.aave.dataProvider, MAINNET.usdc, poolImpl];
  const accountArgs = [MAINNET.founder, predictedAdapter, predictedPolicy];

  const policyInit = encodeDeployData({ abi: artPolicy.abi, bytecode: artPolicy.bytecode.object, args: policyArgs });
  const adapterInit = encodeDeployData({ abi: artAdapter.abi, bytecode: artAdapter.bytecode.object, args: adapterArgs });
  const accountInit = encodeDeployData({ abi: artAccount.abi, bytecode: artAccount.bytecode.object, args: accountArgs });

  // Spawn fresh loopback Anvil fork
  const localUrl = `http://127.0.0.1:${PORT}`;
  const busy = await fetch(localUrl, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false);
  assert(!busy, `Port ${PORT} already in use`);

  const anvil = spawn(
    'anvil',
    [
      '--host', '127.0.0.1',
      '--port', String(PORT),
      '--chain-id', '31337',
      '--fork-url', PUBLIC_RPC,
      '--fork-block-number', String(bn),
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

    let info;
    for (let i = 0; i < 120 && !info; i++) {
      assert(anvil.exitCode === null && anvil.signalCode === null, 'Anvil exited unexpectedly');
      try { info = await node.request({ method: 'anvil_nodeInfo' }); } catch { await delay(250); }
    }
    assert.equal(await node.getChainId(), 31337);
    assert.equal((await node.getBlock()).hash, pinBlock.hash);

    const [funder] = await wallet.getAddresses();
    const read = (address, abi, fn, args = []) => node.readContract({ address, abi, functionName: fn, args });

    for (const who of [MAINNET.founder, MAINNET.deployer, MAINNET.operator]) {
      await node.request({ method: 'anvil_impersonateAccount', params: [who] });
    }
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
      receipts.push({ label, actor, hash, to: r.to, created: r.contractAddress, status: r.status, gasUsed: r.gasUsed });
      console.error(`[aave-fork] ${label} -> ${r.status} (gas: ${r.gasUsed})`);
      return r;
    };

    // === P2-A: Founder fabricates AAVE_LENDING_POLICY_V1 (58 NAND) using existing 143 unused NAND ===
    const rFab = await send('P2-A: Founder fabricates AAVE_LENDING_POLICY_V1 (58 of 143 NAND)', MAINNET.founder, {
      to: MAINNET.tapeout.cpu,
      data: aaveProposal.unsignedTransaction.data,
      value: tapeoutFeeLive,
    });
    const tapedLogs = parseEventLogs({
      abi: sponsorAbi,
      eventName: 'TapedOut',
      logs: rFab.logs.filter((l) => getAddress(l.address) === MAINNET.tapeout.cpu),
    });
    // Derive circuitId strictly from TapedOut receipt log (or fallback to nextId check)
    const derivedCircuitId = tapedLogs.length === 1 ? tapedLogs[0].args.id : await read(MAINNET.tapeout.cpu, sponsorAbi, 'nextId');
    assert.equal(derivedCircuitId, 6n);
    const founderNandAfter = await read(MAINNET.tapeout.components, sponsorAbi, 'balanceOf', [MAINNET.founder, 0n]);
    assert.equal(founderNandAfter, 85n);

    // Verify all 39 vectors LIVE on CPU #410 circuits #6, #5, #4!
    let liveVectorsPassed = 0;
    for (const v of aaveProposal.verification.vectors) {
      assert.equal(await read(MAINNET.tapeout.cpu, sponsorAbi, 'eval', [6n, v.inputs]), v.expectedAavePolicy);
      assert.equal(await read(MAINNET.tapeout.cpu, sponsorAbi, 'eval', [5n, v.inputs]), v.vaultV1Circuit5Output);
      assert.equal(await read(MAINNET.tapeout.cpu, sponsorAbi, 'eval', [4n, v.inputs]), v.executionV2Circuit4Output);
      liveVectorsPassed++;
    }
    console.error(`[aave-fork] Verified all ${liveVectorsPassed} vectors LIVE on CPU #410 circuits #6, #5, and #4!`);

    // === P2-B: Dedicated Deployer (existing 0.00083476 OKB, nonce 8..10) deploys 3 Aave contracts ===
    const depBalBefore = await node.getBalance({ address: MAINNET.deployer });
    assert.equal(depBalBefore, deployerOkbLive);

    const rPol = await send('P2-B Tx1 (nonce 8): Deploy NativeAavePolicy(6)', MAINNET.deployer, { data: policyInit });
    const rAdp = await send('P2-B Tx2 (nonce 9): Deploy MainnetAaveV3Adapter', MAINNET.deployer, { data: adapterInit });
    const rAcc = await send('P2-B Tx3 (nonce 10): Deploy MainnetAaveAccount', MAINNET.deployer, { data: accountInit });

    assert.equal(getAddress(rPol.contractAddress), predictedPolicy);
    assert.equal(getAddress(rAdp.contractAddress), predictedAdapter);
    assert.equal(getAddress(rAcc.contractAddress), predictedAccount);

    const depBalAfter = await node.getBalance({ address: MAINNET.deployer });
    const depSpentWei = depBalBefore - depBalAfter;
    const deployTotalGas = rPol.gasUsed + rAdp.gasUsed + rAcc.gasUsed;

    // Acquire 2.00 real USDC via Uniswap V3 for Founder on fork
    await send('Fork helper: wrap 0.04 OKB', funder, { to: MAINNET.wokb, data: encodeFunctionData({ abi: erc20Abi, functionName: 'deposit' }), value: 40_000_000_000_000_000n });
    await send('Fork helper: approve router', funder, { to: MAINNET.wokb, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [MAINNET.uniV3Router, 40_000_000_000_000_000n] }) });
    await send('Fork helper: swap WOKB -> USDC', funder, {
      to: MAINNET.uniV3Router,
      data: encodeFunctionData({
        abi: routerAbi,
        functionName: 'exactInputSingle',
        args: [{ tokenIn: MAINNET.wokb, tokenOut: MAINNET.usdc, fee: 500, recipient: funder, amountIn: 40_000_000_000_000_000n, amountOutMinimum: 2_500_000n, sqrtPriceLimitX96: 0n }],
      }),
    });
    await send('Fork helper: send 2.00 USDC to founder', funder, { to: MAINNET.usdc, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [MAINNET.founder, 2_000_000n] }) });

    // === FOUNDER SETUP: fund 2.00 USDC, setSupplyLimit(2.50 USDC), grant AAVE_SUPPLY (9) & AAVE_WITHDRAW (10) ===
    const deadline = pinBlock.timestamp + 86_400n;
    await send('Founder funds MainnetAaveAccount with 2.00 USDC', MAINNET.founder, {
      to: MAINNET.usdc,
      data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [predictedAccount, 2_000_000n] }),
    });
    await send('Founder sets supply limit (2.50 USDC)', MAINNET.founder, {
      to: predictedAccount,
      data: encodeFunctionData({ abi: artAccount.abi, functionName: 'setSupplyLimit', args: [2_500_000n] }),
    });
    await send('Founder grants AAVE_SUPPLY (1.50/call, 2.00 cum, 24h)', MAINNET.founder, {
      to: predictedAccount,
      data: encodeFunctionData({
        abi: artAccount.abi,
        functionName: 'setGrant',
        args: [MAINNET.operator, predictedAdapter, 9, MAINNET.usdc, 1_500_000n, 2_000_000n, deadline],
      }),
    });
    await send('Founder grants AAVE_WITHDRAW (1.50/call, 2.00 cum, 24h)', MAINNET.founder, {
      to: predictedAccount,
      data: encodeFunctionData({
        abi: artAccount.abi,
        functionName: 'setGrant',
        args: [MAINNET.operator, predictedAdapter, 10, MAINNET.aave.aToken, 1_500_000n, 2_000_000n, deadline],
      }),
    });

    // 1. Excess per-call supply rejected (BudgetExceeded)
    const rOver = await send(
      'Budget check: 1.60 USDC supply (>1.50 per-call) rejected',
      MAINNET.operator,
      { to: predictedAccount, data: encodeFunctionData({ abi: artAccount.abi, functionName: 'supplyToAave', args: [1_600_000n, 1_599_000n, deadline] }) },
      'reverted',
    );
    const overTrace = await node.request({ method: 'debug_traceTransaction', params: [rOver.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(overTrace.output.slice(0, 10), toFunctionSelector('BudgetExceeded()'));

    // 2. 101 bps loss denied by LIVE CPU #410 circuit #6 (AavePolicyDenied)
    const rDeny101 = await send(
      'Native TapeOut circuit #6 denies 101 bps Aave supply loss',
      MAINNET.operator,
      { to: predictedAccount, data: encodeFunctionData({ abi: artAccount.abi, functionName: 'supplyToAave', args: [1_500_000n, 1_484_850n, deadline] }) },
      'reverted',
    );
    const denyTrace = await node.request({ method: 'debug_traceTransaction', params: [rDeny101.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(denyTrace.output.slice(0, 10), toFunctionSelector('AavePolicyDenied()'));
    const denyCpuCalls = flattenTrace(denyTrace)
      .filter((f) => f.type === 'STATICCALL' && f.to && getAddress(f.to) === MAINNET.tapeout.cpu && f.input.startsWith(toFunctionSelector('eval(uint256,bytes)')))
      .map((f) => ({ circuitId: decodeFunctionData({ abi: sponsorAbi, data: f.input }).args[0], decision: decodeAbiParameters([{ type: 'bytes' }], f.output)[0], gasUsed: BigInt(f.gasUsed) }));
    assert.equal(denyCpuCalls.length, 1);
    assert.equal(denyCpuCalls[0].circuitId, 6n);
    assert.equal(denyCpuCalls[0].decision, '0x00');

    // 3. Owner-only withdraw rejected for operator (OwnerOnly)
    const rOwnerOnly = await send(
      'Operator rejected on owner-only withdraw()',
      MAINNET.operator,
      { to: predictedAccount, data: encodeFunctionData({ abi: artAccount.abi, functionName: 'withdraw', args: [MAINNET.usdc, 1n] }) },
      'reverted',
    );
    const ownerOnlyTrace = await node.request({ method: 'debug_traceTransaction', params: [rOwnerOnly.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(ownerOnlyTrace.output.slice(0, 10), toFunctionSelector('OwnerOnly()'));

    // 4. Authorized 1.50 USDC supplyToAave on REAL Aave V3 X Layer Pool gated by circuit #6!
    const rSupply = await send('Operator supplies 1.50 USDC to real Aave V3 Pool (circuit #6)', MAINNET.operator, {
      to: predictedAccount,
      data: encodeFunctionData({ abi: artAccount.abi, functionName: 'supplyToAave', args: [1_500_000n, 1_499_990n, deadline] }),
    });
    const supplyTrace = await node.request({ method: 'debug_traceTransaction', params: [rSupply.transactionHash, { tracer: 'callTracer' }] });
    const supplyCpuCalls = flattenTrace(supplyTrace)
      .filter((f) => f.type === 'STATICCALL' && f.to && getAddress(f.to) === MAINNET.tapeout.cpu && f.input.startsWith(toFunctionSelector('eval(uint256,bytes)')))
      .map((f) => ({ circuitId: decodeFunctionData({ abi: sponsorAbi, data: f.input }).args[0], decision: decodeAbiParameters([{ type: 'bytes' }], f.output)[0], gasUsed: BigInt(f.gasUsed) }));
    assert.equal(supplyCpuCalls.length, 1);
    assert.equal(supplyCpuCalls[0].circuitId, 6n);
    assert.equal(supplyCpuCalls[0].decision, '0x01');

    const [aBalAfterSupply, allowAfterSupply] = await Promise.all([
      read(MAINNET.aave.aToken, erc20Abi, 'balanceOf', [predictedAccount]),
      read(MAINNET.usdc, erc20Abi, 'allowance', [predictedAccount, MAINNET.aave.pool]),
    ]);
    assert.equal(allowAfterSupply, 0n);
    assert(aBalAfterSupply >= 1_499_999n);

    // 5. Authorized 1.00 USDC withdrawFromAave gated by circuit #6!
    const rWithdrawAave = await send('Operator withdraws 1.00 USDC from real Aave V3 Pool (circuit #6)', MAINNET.operator, {
      to: predictedAccount,
      data: encodeFunctionData({ abi: artAccount.abi, functionName: 'withdrawFromAave', args: [1_000_000n, 999_990n, deadline] }),
    });
    const wdrTrace = await node.request({ method: 'debug_traceTransaction', params: [rWithdrawAave.transactionHash, { tracer: 'callTracer' }] });
    const wdrCpuCalls = flattenTrace(wdrTrace)
      .filter((f) => f.type === 'STATICCALL' && f.to && getAddress(f.to) === MAINNET.tapeout.cpu && f.input.startsWith(toFunctionSelector('eval(uint256,bytes)')))
      .map((f) => ({ circuitId: decodeFunctionData({ abi: sponsorAbi, data: f.input }).args[0], decision: decodeAbiParameters([{ type: 'bytes' }], f.output)[0], gasUsed: BigInt(f.gasUsed) }));
    assert.equal(wdrCpuCalls.length, 1);
    assert.equal(wdrCpuCalls[0].circuitId, 6n);
    assert.equal(wdrCpuCalls[0].decision, '0x01');

    // 6. Emergency revokeAllOperators() -> post-revoke operator blocked
    const rRevoke = await send('Founder calls emergency revokeAllOperators()', MAINNET.founder, {
      to: predictedAccount,
      data: encodeFunctionData({ abi: artAccount.abi, functionName: 'revokeAllOperators' }),
    });
    const rPostRevoke = await send(
      'Operator rejected after emergency revokeAllOperators()',
      MAINNET.operator,
      { to: predictedAccount, data: encodeFunctionData({ abi: artAccount.abi, functionName: 'withdrawFromAave', args: [100_000n, 99_990n, deadline] }) },
      'reverted',
    );
    const postRevTrace = await node.request({ method: 'debug_traceTransaction', params: [rPostRevoke.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(postRevTrace.output.slice(0, 10), toFunctionSelector('OperatorNotAuthorized()'));

    // 7. Owner full recovery DURING SIMULATED COMPLETE TAPE-OUT CPU #410 OUTAGE!
    const origCpuCode = await node.getCode({ address: MAINNET.tapeout.cpu });
    await node.request({ method: 'anvil_setCode', params: [MAINNET.tapeout.cpu, '0x00'] });
    const remATokens = await read(MAINNET.aave.aToken, erc20Abi, 'balanceOf', [predictedAccount]);
    const remUsdc = await read(MAINNET.usdc, erc20Abi, 'balanceOf', [predictedAccount]);
    const rExitATokens = await send('Owner exits remaining aXlrUSDC in-kind DURING CPU outage', MAINNET.founder, {
      to: predictedAccount,
      data: encodeFunctionData({ abi: artAccount.abi, functionName: 'exitATokens', args: [remATokens] }),
    });
    const rWithdrawIdle = await send('Owner withdraws all idle USDC DURING CPU outage', MAINNET.founder, {
      to: predictedAccount,
      data: encodeFunctionData({ abi: artAccount.abi, functionName: 'withdraw', args: [MAINNET.usdc, remUsdc] }),
    });
    await node.request({ method: 'anvil_setCode', params: [MAINNET.tapeout.cpu, origCpuCode] });

    const finalAcctUsdc = await read(MAINNET.usdc, erc20Abi, 'balanceOf', [predictedAccount]);
    const finalAcctATokens = await read(MAINNET.aave.aToken, erc20Abi, 'balanceOf', [predictedAccount]);
    assert.equal(finalAcctUsdc, 0n);
    assert(finalAcctATokens <= 1n, `Unexpected residual aTokens: ${finalAcctATokens}`);

    // === Build Unsigned P2 Packet + Initial Manifest + Fork Evidence ===
    const maxFeeWei = 50_000_000n; // 0.05 gwei
    const GAS = {
      p2aFabricate: 620_000n,
      p2bPolicy: 750_000n,
      p2bAdapter: 1_150_000n,
      p2bAccount: 3_100_000n,
      fundUsdc: 90_000n,
      setLimit: 80_000n,
      grantSupply: 220_000n,
      grantWithdraw: 160_000n,
      revokeAll: 80_000n,
    };
    const p2bGasCeiling = GAS.p2bPolicy + GAS.p2bAdapter + GAS.p2bAccount;
    const p2bCeilingWei = p2bGasCeiling * maxFeeWei;
    assert(deployerOkbLive >= p2bCeilingWei, 'Deployer balance must cover P2-B ceiling with ZERO top-up!');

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

    const p2Packet = {
      schema: 'peridot-mainnet-aave-p2-packet-v1',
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
          p2bObservedForkCostOKB: formatEther(depSpentWei),
          p2bCeilingCostAt005GweiOKB: formatEther(p2bCeilingWei),
          extraDeployerFundingNeededOKB: '0',
          deployerCoversCeilingWithZeroTopup: true,
        },
        restrictedOperator: { address: MAINNET.operator, liveOkb: formatEther(operatorOkbLive) },
      },
      aaveV3LiveInspection: {
        blockNumber: bn,
        provider: MAINNET.aave.provider,
        providerCodeHash: keccak256(provCode),
        pool: MAINNET.aave.pool,
        poolCodeHash: keccak256(poolCode),
        poolImplementation: poolImpl,
        poolImplCodeHash: keccak256(poolImplCode),
        dataProvider: MAINNET.aave.dataProvider,
        dataProviderCodeHash: keccak256(dataCode),
        usdc: MAINNET.usdc,
        usdcCodeHash: keccak256(usdcCode),
        aToken: MAINNET.aave.aToken,
        aTokenSymbol: 'aXlrUSDC',
        aTokenCodeHash: keccak256(aTokenCode),
        variableDebtToken: getAddress(rTokens[2]),
        isActive: rCfg[8],
        isFrozen: rCfg[9],
        isPaused: rPaused,
        borrowingEnabled: rCfg[6],
        ltvBps: rCfg[1],
        liquidationThresholdBps: rCfg[2],
        supplyCapWholeUsdc: rCaps[1],
        borrowCapWholeUsdc: rCaps[0],
        totalATokenUsdc: formatUnits(rData[2], 6),
        liquidityRateRay: rData[5],
        supplyApyPct: Number((Number(rData[5]) / 1e25).toFixed(4)),
        variableBorrowRateRay: rData[6],
        borrowApyPct: Number((Number(rData[6]) / 1e25).toFixed(4)),
        availableLiquidityUsdc: formatUnits(vBal < aUsdcBal ? vBal : aUsdcBal, 6),
      },
      proposalP2A_TapeOutCircuitFabrication: {
        circuitName: 'AAVE_LENDING_POLICY_V1',
        anticipatedCircuitId: 6,
        circuitIdNote: 'Anticipated ID #6; final ID MUST be derived strictly from finalized TapedOut receipt log.',
        gateCount: 58,
        netlistHash: aaveProposal.circuit.netlistHash,
        founderUnusedNandBefore: 143,
        founderUnusedNandAfter: 85,
        nandMintCostOKB: '0',
        observedForkGas: rFab.gasUsed,
        transaction: makeEnvelope({
          id: 'P2A_FABRICATE_AAVE_LENDING_POLICY_V1',
          label: 'Fabricate AAVE_LENDING_POLICY_V1 (58 NAND) on TapeOut CPU #410 -> anticipated circuit #6',
          from: MAINNET.founder,
          nonce: BigInt(founderNonceLive),
          to: MAINNET.tapeout.cpu,
          value: tapeoutFeeLive,
          gas: GAS.p2aFabricate,
          data: aaveProposal.unsignedTransaction.data,
        }),
      },
      proposalP2B_ContractDeployment: {
        predictedAddresses: {
          NativeAavePolicy: predictedPolicy,
          MainnetAaveV3Adapter: predictedAdapter,
          MainnetAaveAccount: predictedAccount,
        },
        constructorArgs: {
          NativeAavePolicy: policyArgs,
          MainnetAaveV3Adapter: adapterArgs,
          MainnetAaveAccount: accountArgs,
        },
        bytecodeHashes: {
          NativeAavePolicy: { creationKeccak256: keccak256(policyInit), compilerRuntimeHash: keccak256(artPolicy.deployedBytecode.object), observedForkGas: rPol.gasUsed },
          MainnetAaveV3Adapter: { creationKeccak256: keccak256(adapterInit), compilerRuntimeHash: keccak256(artAdapter.deployedBytecode.object), observedForkGas: rAdp.gasUsed },
          MainnetAaveAccount: { creationKeccak256: keccak256(accountInit), compilerRuntimeHash: keccak256(artAccount.deployedBytecode.object), observedForkGas: rAcc.gasUsed },
        },
        gasSummary: {
          observedTotalGas: deployTotalGas,
          ceilingTotalGas: p2bGasCeiling,
          ceilingCostAt005GweiOKB: formatEther(p2bCeilingWei),
        },
        transactions: [
          makeEnvelope({ id: 'P2B_TX1_DEPLOY_NATIVE_AAVE_POLICY', label: 'Deploy NativeAavePolicy(6)', from: MAINNET.deployer, nonce: deployerStartNonce, to: null, predictedAddress: predictedPolicy, value: 0n, gas: GAS.p2bPolicy, data: policyInit }),
          makeEnvelope({ id: 'P2B_TX2_DEPLOY_AAVE_V3_ADAPTER', label: 'Deploy MainnetAaveV3Adapter', from: MAINNET.deployer, nonce: deployerStartNonce + 1n, to: null, predictedAddress: predictedAdapter, value: 0n, gas: GAS.p2bAdapter, data: adapterInit }),
          makeEnvelope({ id: 'P2B_TX3_DEPLOY_AAVE_ACCOUNT', label: 'Deploy MainnetAaveAccount', from: MAINNET.deployer, nonce: deployerStartNonce + 2n, to: null, predictedAddress: predictedAccount, value: 0n, gas: GAS.p2bAccount, data: accountInit }),
        ],
      },
      proposalP2C_FounderFundingAndGrants: {
        recoverableCapitalUSDC: '2.00',
        maxSupplyAssetsUSDC: '2.50',
        transactions: [
          makeEnvelope({ id: 'P2C_TX1_FUND_2_USDC', label: 'Transfer 2.00 USDC to MainnetAaveAccount', from: MAINNET.founder, nonce: BigInt(founderNonceLive) + 1n, to: MAINNET.usdc, value: 0n, gas: GAS.fundUsdc, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [predictedAccount, 2_000_000n] }) }),
          makeEnvelope({ id: 'P2C_TX2_SET_SUPPLY_LIMIT', label: 'Set maxSupplyAssets = 2.50 USDC', from: MAINNET.founder, nonce: BigInt(founderNonceLive) + 2n, to: predictedAccount, value: 0n, gas: GAS.setLimit, data: encodeFunctionData({ abi: artAccount.abi, functionName: 'setSupplyLimit', args: [2_500_000n] }) }),
          makeEnvelope({ id: 'P2C_TX3_GRANT_AAVE_SUPPLY', label: 'Grant AAVE_SUPPLY (1.50/call, 2.00 cum, 24h)', from: MAINNET.founder, nonce: BigInt(founderNonceLive) + 3n, to: predictedAccount, value: 0n, gas: GAS.grantSupply, data: encodeFunctionData({ abi: artAccount.abi, functionName: 'setGrant', args: [MAINNET.operator, predictedAdapter, 9, MAINNET.usdc, 1_500_000n, 2_000_000n, deadline] }) }),
          makeEnvelope({ id: 'P2C_TX4_GRANT_AAVE_WITHDRAW', label: 'Grant AAVE_WITHDRAW (1.50/call, 2.00 cum, 24h)', from: MAINNET.founder, nonce: BigInt(founderNonceLive) + 4n, to: predictedAccount, value: 0n, gas: GAS.grantWithdraw, data: encodeFunctionData({ abi: artAccount.abi, functionName: 'setGrant', args: [MAINNET.operator, predictedAdapter, 10, MAINNET.aave.aToken, 1_500_000n, 2_000_000n, deadline] }) }),
        ],
      },
      emergencyAndRecovery: {
        revokeAllOperators: { to: predictedAccount, data: encodeFunctionData({ abi: artAccount.abi, functionName: 'revokeAllOperators' }), gas: toHex(GAS.revokeAll) },
        withdrawSelector: toFunctionSelector('withdraw(address,uint256)'),
        exitATokensSelector: toFunctionSelector('exitATokens(uint256)'),
      },
    };

    const forkEvidence = {
      schema: 'peridot-mainnet-aave-p2-fork-v1',
      mode: 'Anvil 31337 local fork of X Layer 196; zero mainnet transactions submitted',
      upstream: { blockNumber: bn, blockHash: pinBlock.hash, timestamp: pinBlock.timestamp, baseFeeWei: pinBlock.baseFeePerGas },
      p2aFabrication: { circuitId: derivedCircuitId, gateCount: 58, netlistHash: aaveProposal.circuit.netlistHash, unusedNandBefore: 143, unusedNandAfter: founderNandAfter, fabricationGas: rFab.gasUsed, liveVectorsVerifiedAcrossCircuits456: liveVectorsPassed },
      p2bDeployment: { deployer: MAINNET.deployer, deployerBalanceBeforeWei: depBalBefore, deployerBalanceAfterWei: depBalAfter, deployerSpentOKB: formatEther(depSpentWei), extraDeployerFundingNeededOKB: '0', totalDeployGas: deployTotalGas, predictedAddresses: { NativeAavePolicy: predictedPolicy, MainnetAaveV3Adapter: predictedAdapter, MainnetAaveAccount: predictedAccount }, gasByContract: { NativeAavePolicy: rPol.gasUsed, MainnetAaveV3Adapter: rAdp.gasUsed, MainnetAaveAccount: rAcc.gasUsed } },
      lifecycleVerification: {
        excessPerCall160UsdcRejected: true,
        supply101BpsDeniedByCircuit6: true,
        supply101BpsCpu6EvalGas: denyCpuCalls[0].gasUsed,
        operatorOwnerWithdrawRejected: true,
        suppliedUsdc: '1.50',
        aTokenBalanceAfterSupply: formatUnits(aBalAfterSupply, 6),
        supplyCpu6EvalGas: supplyCpuCalls[0].gasUsed,
        usdcAllowanceAfterSupply: allowAfterSupply,
        withdrawnUsdcFromAave: '1.00',
        withdrawCpu6EvalGas: wdrCpuCalls[0].gasUsed,
        emergencyRevokeAllGas: rRevoke.gasUsed,
        postRevokeOperatorBlocked: true,
        ownerExitATokensDuringCpuOutage: formatUnits(remATokens, 6),
        ownerWithdrawIdleUsdcDuringCpuOutage: formatUnits(remUsdc, 6),
        finalAccountBalances: { usdc: finalAcctUsdc, aToken: finalAcctATokens },
      },
      receipts,
    };

    const initialManifest = {
      schema: 'peridot-mainnet-aave-manifest-v1',
      chainId: 196,
      network: 'X Layer Mainnet',
      rpcUrl: PUBLIC_RPC,
      secondaryRpcUrl: 'https://xlayerrpc.okx.com',
      explorerUrl: 'https://www.okx.com/web3/explorer/xlayer',
      status: 'awaiting-founder-approval',
      writesEnabled: false,
      scope: 'Aave V3 USDC supply & withdraw pilot on MainnetAaveAccount gated by dedicated TapeOut CPU #410 AAVE_LENDING_POLICY_V1 (58 NAND). Zero borrowing.',
      pinnedDependencies: {
        tokens: {
          USDC: { address: MAINNET.usdc, symbol: 'USDC', decimals: 6, identity: 'Circle native USDC' },
        },
        aaveV3: {
          provider: MAINNET.aave.provider,
          pool: MAINNET.aave.pool,
          poolImplementation: poolImpl,
          dataProvider: MAINNET.aave.dataProvider,
          aToken: MAINNET.aave.aToken,
          aTokenSymbol: 'aXlrUSDC',
          variableDebtToken: getAddress(rTokens[2]),
        },
        tapeout: {
          factory: MAINNET.tapeout.factory,
          cpu: MAINNET.tapeout.cpu,
          cpuIndex: 410,
          beacon: MAINNET.tapeout.beacon,
          implementation: MAINNET.tapeout.implementation,
          components: MAINNET.tapeout.components,
          aaveNetlistHash: aaveProposal.circuit.netlistHash,
          aaveGateCount: 58,
          aaveCircuitId: null,
        },
      },
      predictedContracts: {
        NativeAavePolicy: predictedPolicy,
        MainnetAaveV3Adapter: predictedAdapter,
        MainnetAaveAccount: predictedAccount,
      },
      contracts: {
        NativeAavePolicy: null,
        MainnetAaveV3Adapter: null,
        MainnetAaveAccount: null,
      },
      owner: MAINNET.founder,
      deployer: MAINNET.deployer,
      restrictedOperator: MAINNET.operator,
      forkRehearsalEvidence: 'evidence/release-20261130/contracts/mainnet-aave-fork.json',
      packetEvidence: 'evidence/release-20261130/contracts/mainnet-aave-packet.json',
    };

    const dump = (obj) => JSON.stringify(obj, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n';
    const packetOut = resolve(REPO_ROOT, 'evidence/release-20261130/contracts/mainnet-aave-packet.json');
    const forkOut = resolve(REPO_ROOT, 'evidence/release-20261130/contracts/mainnet-aave-fork.json');
    const manifestOut = resolve(REPO_ROOT, 'packages/chain-config/expansion/deployments/mainnet-aave-196.json');
    mkdirSync(dirname(packetOut), { recursive: true });
    mkdirSync(dirname(manifestOut), { recursive: true });
    writeFileSync(packetOut, dump(p2Packet));
    writeFileSync(forkOut, dump(forkEvidence));
    writeFileSync(manifestOut, dump(initialManifest));

    console.log(`Wrote Aave P2 packet: ${packetOut}`);
    console.log(`Wrote Aave P2 fork evidence: ${forkOut}`);
    console.log(`Wrote Aave manifest: ${manifestOut}`);
    console.log(`Predicted P2-B addresses: AavePolicy=${predictedPolicy} | AaveAdapter=${predictedAdapter} | AaveAccount=${predictedAccount}`);
    console.log(`Deployer spent on fork: ${formatEther(depSpentWei)} OKB (existing ${formatEther(deployerOkbLive)} OKB -> ZERO top-up needed!)`);
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    if (anvil.exitCode === null && anvil.signalCode === null) stop();
    const t = setTimeout(() => anvil.kill('SIGKILL'), 5000);
    try { await exited; } finally { clearTimeout(t); }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
