// Mainnet swap pilot rehearsal & economics measurement on a disposable loopback fork of X Layer 196.
// NEVER sends any transaction to X Layer 196 mainnet. All writes go strictly to 127.0.0.1 Anvil (chainId 31337).
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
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
const PORT = 19716;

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
    cpuIndex: 410n,
    beacon: getAddress('0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C'),
    implementation: getAddress('0x977f217887E085D298Cb3819cDAD5A0ee35F29B2'),
    components: getAddress('0x3896076BE165d6a7eC2a70CCF6876673fE245007'),
    expectedCodeHashes: {
      cpu: '0x8c799a18cd8e0d5f5f3c0cec4fbc145e2daf79f70c2b131c09d0f380921db545',
      beacon: '0xc7cc9854e1465f48d6d8d6d220c04efa6509939832930be4b04ee7fe86575362',
      implementation: '0x7a15c353205e5245f40f5f5524542a982a4bb3b9a28476e4f10845163f941b30',
    },
  },
};

const { values } = parseArgs({
  options: {
    published: { type: 'boolean', default: false },
    'circuit-id': { type: 'string' },
    block: { type: 'string' },
    out: { type: 'string', default: 'evidence/release-20261130/contracts/mainnet-pilot-fork.json' },
  },
});

const executionFixture = JSON.parse(
  readFileSync(resolve(REPO_ROOT, 'contracts/expansion/policy/execution.json'), 'utf8'),
);

function loadArtifact(relPath) {
  return JSON.parse(readFileSync(resolve(REPO_ROOT, 'contracts/expansion/out', relPath), 'utf8'));
}

function flattenTrace(frame) {
  return [frame, ...(frame.calls ?? []).flatMap(flattenTrace)];
}

function parseSingleEvent(receipt, abi, address, eventName) {
  const logs = parseEventLogs({
    abi,
    eventName,
    strict: true,
    logs: receipt.logs.filter((l) => getAddress(l.address) === getAddress(address)),
  });
  assert.equal(logs.length, 1, `Expected 1 ${eventName} event, got ${logs.length}`);
  return logs[0].args;
}

const sponsorAbi = parseAbi([
  'function mint(uint256 id, uint256 amount) payable',
  'function mintPrice() view returns (uint256)',
  'function protocolFee() view returns (uint256)',
  'function TAPEOUT_FEE() view returns (uint256)',
  'function tapeout(bytes netlist, uint32 nIn, uint32 nOut) payable',
  'function nextId() view returns (uint256)',
  'function netlist(uint256 id) view returns (bytes)',
  'function circuitInfo(uint256 id) view returns (uint32, uint32, uint32, uint32)',
  'function eval(uint256 id, bytes inputs) view returns (bytes)',
  'function isCPU(address cpu) view returns (bool)',
  'function cpuAt(uint256 index) view returns (address)',
  'function implementation() view returns (address)',
]);

const gasOracleAbi = parseAbi([
  'function getL1FeeUpperBound(uint256 unsignedTxSize) view returns (uint256)',
  'function getOperatorFee(uint256 gasUsed) view returns (uint256)',
]);

const feedAbi = parseAbi([
  'function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)',
  'function decimals() view returns (uint8)',
]);

const erc20Abi = parseAbi([
  'function deposit() payable',
  'function transfer(address to, uint256 amount) returns (bool)',
  'function balanceOf(address owner) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
]);

const poolSwapAbi = parseAbi([
  'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)',
  'function liquidity() view returns (uint128)',
]);

async function main() {
  // 1. Compile all required mainnet artifacts offline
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
    ],
    { cwd: REPO_ROOT, stdio: 'inherit' },
  );

  // 2. Read-only snapshot of live X Layer 196 block and bindings
  const upstream = createPublicClient({ transport: http(PUBLIC_RPC, { retryCount: 2, timeout: 60_000 }), cacheTime: 0 });
  assert.equal(await upstream.getChainId(), 196, 'Upstream RPC must be X Layer 196');
  const pinBlock = values.block
    ? await upstream.getBlock({ blockNumber: BigInt(values.block) })
    : await upstream.getBlock({ blockTag: 'latest' });

  const [cpuCode, beaconCode, implCode, liveBeaconImpl, factoryIsCpu, factoryCpu410, usdcRound, okbRound, seqRound, poolLiq] =
    await Promise.all([
      upstream.getCode({ address: MAINNET.tapeout.cpu, blockNumber: pinBlock.number }),
      upstream.getCode({ address: MAINNET.tapeout.beacon, blockNumber: pinBlock.number }),
      upstream.getCode({ address: MAINNET.tapeout.implementation, blockNumber: pinBlock.number }),
      upstream.readContract({ address: MAINNET.tapeout.beacon, abi: sponsorAbi, functionName: 'implementation', blockNumber: pinBlock.number }),
      upstream.readContract({ address: MAINNET.tapeout.factory, abi: sponsorAbi, functionName: 'isCPU', args: [MAINNET.tapeout.cpu], blockNumber: pinBlock.number }),
      upstream.readContract({ address: MAINNET.tapeout.factory, abi: sponsorAbi, functionName: 'cpuAt', args: [MAINNET.tapeout.cpuIndex], blockNumber: pinBlock.number }),
      upstream.readContract({ address: MAINNET.usdcFeed, abi: feedAbi, functionName: 'latestRoundData', blockNumber: pinBlock.number }),
      upstream.readContract({ address: MAINNET.okbFeed, abi: feedAbi, functionName: 'latestRoundData', blockNumber: pinBlock.number }),
      upstream.readContract({ address: MAINNET.sequencerFeed, abi: feedAbi, functionName: 'latestRoundData', blockNumber: pinBlock.number }),
      upstream.readContract({ address: MAINNET.uniV3Pool, abi: poolSwapAbi, functionName: 'liquidity', blockNumber: pinBlock.number }),
    ]);

  assert.equal(keccak256(cpuCode), MAINNET.tapeout.expectedCodeHashes.cpu, 'CPU codehash mismatch on 196');
  assert.equal(keccak256(beaconCode), MAINNET.tapeout.expectedCodeHashes.beacon, 'Beacon codehash mismatch on 196');
  assert.equal(keccak256(implCode), MAINNET.tapeout.expectedCodeHashes.implementation, 'Impl codehash mismatch on 196');
  assert.equal(getAddress(liveBeaconImpl), MAINNET.tapeout.implementation, 'Beacon implementation mismatch on 196');
  assert.equal(factoryIsCpu, true, 'Factory isCPU(410) false');
  assert.equal(getAddress(factoryCpu410), MAINNET.tapeout.cpu, 'Factory cpuAt(410) mismatch');

  const okbPriceUsd = Number(okbRound[1]) / 1e8;
  const usdcPriceUsd = Number(usdcRound[1]) / 1e8;
  const okbFeedAgeSec = Number(pinBlock.timestamp - okbRound[3]);
  const usdcFeedAgeSec = Number(pinBlock.timestamp - usdcRound[3]);
  assert(usdcFeedAgeSec <= 86_400, `USDC feed age ${usdcFeedAgeSec}s exceeds 86400s at pin block`);
  assert(okbFeedAgeSec <= 86_400, `OKB feed age ${okbFeedAgeSec}s exceeds 86400s at pin block`);
  assert.equal(seqRound[1], 0n, 'Sequencer down at pin block');

  // 3. Spawn disposable loopback Anvil fork (chainId 31337)
  const localUrl = `http://127.0.0.1:${PORT}`;
  const busy = await fetch(localUrl, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false);
  assert(!busy, `Port ${PORT} is already in use`);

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
      String(pinBlock.number),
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
    assert.equal(nodeInfo.forkConfig.forkUrl, PUBLIC_RPC);
    assert.equal(BigInt(nodeInfo.forkConfig.forkBlockNumber), pinBlock.number);
    assert.equal((await node.getBlock()).hash, pinBlock.hash);

    const actors = [];
    for (const addr of await wallet.getAddresses()) {
      if (!(await node.getCode({ address: addr }))) actors.push(getAddress(addr));
      if (actors.length === 3) break;
    }
    assert.equal(actors.length, 3, 'Need 3 EOA actors (owner, operator, unauthorized)');
    const [owner, operator, unauthorized] = actors;

    const receipts = [];
    const read = (address, abi, functionName, args = []) => node.readContract({ address, abi, functionName, args });

    const send = async (label, request, actor = owner, expectedStatus = 'success') => {
      const nextTs = pinBlock.timestamp + BigInt(receipts.length) + 1n;
      await node.request({ method: 'evm_setNextBlockTimestamp', params: [toHex(nextTs)] });
      const hash = await wallet.sendTransaction({ account: actor, chain: null, gas: 15_000_000n, ...request });
      let mined;
      for (let i = 0; i < 240 && !mined; i++) {
        mined = await node.request({ method: 'eth_getTransactionReceipt', params: [hash] });
        if (!mined) await delay(150);
      }
      assert(mined, `Missing fork receipt for ${label} (${hash})`);
      const r = await node.getTransactionReceipt({ hash });
      assert.equal(r.status, expectedStatus, `${label} expected ${expectedStatus}, got ${r.status} (${hash})`);
      receipts.push({
        label,
        hash,
        actor,
        to: r.to,
        created: r.contractAddress,
        status: r.status,
        blockNumber: r.blockNumber,
        gasUsed: r.gasUsed,
        dataBytes: request.data ? size(request.data) : 0,
      });
      console.error(`[fork] ${label} -> ${r.status} (gas: ${r.gasUsed})`);
      return r;
    };

    const deploy = async (label, artifactPath, args = []) => {
      const { abi, bytecode } = loadArtifact(artifactPath);
      const data = encodeDeployData({ abi, bytecode: bytecode.object, args });
      const receipt = await send(`Deploy ${label}`, { data });
      const address = getAddress(receipt.contractAddress);
      const code = await node.getCode({ address });
      return {
        label,
        address,
        abi,
        initBytes: size(data),
        runtimeBytes: (code.length - 2) / 2,
        runtimeHash: keccak256(code),
        gasUsed: receipt.gasUsed,
        txHash: receipt.transactionHash,
      };
    };

    // 4. Resolve or fabricate EXECUTION circuit on real forked CPU #410
    let executionCircuitId;
    let fabricationMode = 'fork-fabricated';
    let fabricationFeesWei = 0n;
    let fabricationGas = 0n;

    if (values.published) {
      if (values['circuit-id']) {
        executionCircuitId = BigInt(values['circuit-id']);
      } else {
        const tapeoutCfg = JSON.parse(readFileSync(resolve(REPO_ROOT, 'packages/chain-config/expansion/tapeout-196.json'), 'utf8'));
        const execEntry = tapeoutCfg.circuits.find((c) => c.kind === 'EXECUTION');
        assert(execEntry?.publishedId, 'No published EXECUTION circuit ID found; pass --circuit-id or omit --published');
        executionCircuitId = BigInt(execEntry.publishedId);
      }
      fabricationMode = 'published-196';
    } else {
      const gates = BigInt(executionFixture.gateCount);
      const [mintPrice, protocolFee, tapeoutFee] = await Promise.all([
        read(MAINNET.tapeout.components, sponsorAbi, 'mintPrice'),
        read(MAINNET.tapeout.components, sponsorAbi, 'protocolFee'),
        read(MAINNET.tapeout.cpu, sponsorAbi, 'TAPEOUT_FEE'),
      ]);
      const mintValue = mintPrice * gates + protocolFee;
      const rMint = await send('Fork mint 59 NAND components', {
        to: MAINNET.tapeout.components,
        data: encodeFunctionData({ abi: sponsorAbi, functionName: 'mint', args: [0n, gates] }),
        value: mintValue,
      });
      const rFab = await send('Fork fabricate EXECUTION circuit on CPU #410', {
        to: MAINNET.tapeout.cpu,
        data: encodeFunctionData({ abi: sponsorAbi, functionName: 'tapeout', args: [executionFixture.netlist, 20, 1] }),
        value: tapeoutFee,
      });
      executionCircuitId = await read(MAINNET.tapeout.cpu, sponsorAbi, 'nextId');
      fabricationFeesWei = mintValue + tapeoutFee;
      fabricationGas = rMint.gasUsed + rFab.gasUsed;
    }

    const [dims, storedNetlist] = await Promise.all([
      read(MAINNET.tapeout.cpu, sponsorAbi, 'circuitInfo', [executionCircuitId]),
      read(MAINNET.tapeout.cpu, sponsorAbi, 'netlist', [executionCircuitId]),
    ]);
    assert.deepEqual(dims, [20, 1, 0, 59], 'Unexpected EXECUTION circuit dimensions');
    assert.equal(keccak256(storedNetlist), executionFixture.netlistHash, 'Unexpected EXECUTION netlist hash');

    // 5. Deploy the 4-contract mainnet swap pilot stack
    const quoteSource = await deploy('ChainlinkSwapQuoteSource', 'ChainlinkSwapQuoteSource.sol/ChainlinkSwapQuoteSource.json', [
      MAINNET.usdc,
      MAINNET.wokb,
      MAINNET.usdcFeed,
      MAINNET.okbFeed,
      MAINNET.sequencerFeed,
    ]);
    const swapAdapter = await deploy('SinglePoolSwapAdapter', 'SinglePoolSwapAdapter.sol/SinglePoolSwapAdapter.json', [
      MAINNET.uniV3Router,
      MAINNET.uniV3Factory,
      MAINNET.usdc,
      MAINNET.wokb,
      quoteSource.address,
      86_400n,
      500,
    ]);
    const executionPolicy = await deploy('NativeExecutionPolicy', 'NativeExecutionPolicy.sol/NativeExecutionPolicy.json', [
      executionCircuitId,
    ]);
    const account = await deploy('MainnetSentinelAccount', 'MainnetSentinelAccount.sol/MainnetSentinelAccount.json', [
      owner,
      swapAdapter.address,
      executionPolicy.address,
    ]);

    assert.equal(getAddress(await read(swapAdapter.address, swapAdapter.abi, 'pool')), MAINNET.uniV3Pool);

    // 6. Fund pilot account with 0.20 WOKB (~$16.90) and set bounded operator grant
    const initialWokb = 200_000_000_000_000_000n; // 0.20 WOKB
    const swapAmount = 50_000_000_000_000_000n; // 0.05 WOKB (~$4.20)
    const cumulativeLimit = 100_000_000_000_000_000n; // 0.10 WOKB
    const deadline = pinBlock.timestamp + 3600n;

    await send('Wrap 0.20 OKB into real WOKB', {
      to: MAINNET.wokb,
      data: encodeFunctionData({ abi: erc20Abi, functionName: 'deposit' }),
      value: initialWokb,
    });
    await send('Fund MainnetSentinelAccount with 0.20 WOKB', {
      to: MAINNET.wokb,
      data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [account.address, initialWokb] }),
    });
    const grantReceipt = await send('Grant bounded WOKB swap authority to operator', {
      to: account.address,
      data: encodeFunctionData({
        abi: account.abi,
        functionName: 'setGrant',
        args: [operator, swapAdapter.address, 5, MAINNET.wokb, swapAmount, cumulativeLimit, deadline],
      }),
    });

    const snapshotState = async () => {
      const [acctWokb, acctUsdc, opWokb, opUsdc, ownerWokb, ownerUsdc, poolWokb, poolUsdc, acctAllow, adapterAllow, grantTuple, opCount, epoch] =
        await Promise.all([
          read(MAINNET.wokb, erc20Abi, 'balanceOf', [account.address]),
          read(MAINNET.usdc, erc20Abi, 'balanceOf', [account.address]),
          read(MAINNET.wokb, erc20Abi, 'balanceOf', [operator]),
          read(MAINNET.usdc, erc20Abi, 'balanceOf', [operator]),
          read(MAINNET.wokb, erc20Abi, 'balanceOf', [owner]),
          read(MAINNET.usdc, erc20Abi, 'balanceOf', [owner]),
          read(MAINNET.wokb, erc20Abi, 'balanceOf', [MAINNET.uniV3Pool]),
          read(MAINNET.usdc, erc20Abi, 'balanceOf', [MAINNET.uniV3Pool]),
          read(MAINNET.wokb, erc20Abi, 'allowance', [account.address, swapAdapter.address]),
          read(MAINNET.wokb, erc20Abi, 'allowance', [swapAdapter.address, MAINNET.uniV3Router]),
          read(account.address, account.abi, 'grants', [operator, swapAdapter.address, 5, MAINNET.wokb]),
          read(account.address, account.abi, 'operatorCount'),
          read(account.address, account.abi, 'operatorEpoch'),
        ]);
      return {
        accountWokb: acctWokb,
        accountUsdc: acctUsdc,
        operatorWokb: opWokb,
        operatorUsdc: opUsdc,
        ownerWokb,
        ownerUsdc,
        poolWokb,
        poolUsdc,
        accountToAdapterAllowance: acctAllow,
        adapterToRouterAllowance: adapterAllow,
        grantMaxPerCall: grantTuple[0],
        grantRemaining: grantTuple[1],
        grantExpiry: grantTuple[2],
        operatorCount: opCount,
        operatorEpoch: epoch,
      };
    };

    const [expectedOut, floorOut, quoteTimestamp] = await read(swapAdapter.address, swapAdapter.abi, 'executionQuote', [
      MAINNET.wokb,
      swapAmount,
    ]);
    // 101 bps loss -> denied by TapeOut EXECUTION circuit; 95 bps loss -> allowed
    const deniedMinOut = expectedOut - (expectedOut * 101n) / 10_000n;
    const allowedMinOut = expectedOut - (expectedOut * 95n) / 10_000n;
    assert(deniedMinOut >= floorOut, '101 bps minOut must sit above 500 bps adapter floor');

    const beforeOps = await snapshotState();

    // 7a. Unauthorized operator rejection
    const rUnauth = await send(
      'Unauthorized operator swap rejected',
      {
        to: account.address,
        data: encodeFunctionData({
          abi: account.abi,
          functionName: 'swapExactIn',
          args: [MAINNET.wokb, swapAmount, allowedMinOut, deadline],
        }),
      },
      unauthorized,
      'reverted',
    );
    const unauthTrace = await node.request({ method: 'debug_traceTransaction', params: [rUnauth.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(unauthTrace.output.slice(0, 10), toFunctionSelector('OperatorNotAuthorized()'));
    assert.deepEqual(await snapshotState(), beforeOps);

    // 7b. 101 bps native TapeOut rejection
    const rDenied = await send(
      '101 bps loss rejected by native TapeOut CPU #410',
      {
        to: account.address,
        data: encodeFunctionData({
          abi: account.abi,
          functionName: 'swapExactIn',
          args: [MAINNET.wokb, swapAmount, deniedMinOut, deadline],
        }),
      },
      operator,
      'reverted',
    );
    const deniedTrace = await node.request({ method: 'debug_traceTransaction', params: [rDenied.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(deniedTrace.output.slice(0, 10), toFunctionSelector('ExecutionPolicyDenied()'));
    const deniedCpuCalls = flattenTrace(deniedTrace)
      .filter((f) => f.type === 'STATICCALL' && f.to && getAddress(f.to) === MAINNET.tapeout.cpu && f.input.startsWith(toFunctionSelector('eval(uint256,bytes)')))
      .map((f) => ({
        args: decodeFunctionData({ abi: sponsorAbi, data: f.input }).args,
        decision: decodeAbiParameters([{ type: 'bytes' }], f.output)[0],
        gasUsed: BigInt(f.gasUsed),
      }));
    assert.equal(deniedCpuCalls.length, 1, 'Expected 1 native CPU #410 eval call on 101 bps deny');
    assert.equal(deniedCpuCalls[0].decision, '0x00');
    assert.deepEqual(await snapshotState(), beforeOps);

    // 7c. Authorized 0.05 WOKB (~$4.20) operator swap on real Uniswap V3 pool
    const rSwap = await send(
      'Authorized 0.05 WOKB operator swap via Uniswap V3 + TapeOut CPU #410',
      {
        to: account.address,
        data: encodeFunctionData({
          abi: account.abi,
          functionName: 'swapExactIn',
          args: [MAINNET.wokb, swapAmount, allowedMinOut, deadline],
        }),
      },
      operator,
      'success',
    );
    const swapTrace = await node.request({ method: 'debug_traceTransaction', params: [rSwap.transactionHash, { tracer: 'callTracer' }] });
    const swapCpuCalls = flattenTrace(swapTrace)
      .filter((f) => f.type === 'STATICCALL' && f.to && getAddress(f.to) === MAINNET.tapeout.cpu && f.input.startsWith(toFunctionSelector('eval(uint256,bytes)')))
      .map((f) => ({
        args: decodeFunctionData({ abi: sponsorAbi, data: f.input }).args,
        decision: decodeAbiParameters([{ type: 'bytes' }], f.output)[0],
        gasUsed: BigInt(f.gasUsed),
      }));
    assert.equal(swapCpuCalls.length, 1, 'Expected 1 native CPU #410 eval call on authorized swap');
    assert.equal(swapCpuCalls[0].decision, '0x01');

    const settledEvent = parseSingleEvent(rSwap, account.abi, account.address, 'SwapSettled');
    const poolEvent = parseSingleEvent(rSwap, poolSwapAbi, MAINNET.uniV3Pool, 'Swap');
    const afterSwap = await snapshotState();

    assert.equal(beforeOps.accountWokb - afterSwap.accountWokb, swapAmount);
    assert.equal(afterSwap.accountUsdc - beforeOps.accountUsdc, settledEvent.amountOut);
    assert.equal(afterSwap.poolWokb - beforeOps.poolWokb, swapAmount);
    assert.equal(beforeOps.poolUsdc - afterSwap.poolUsdc, settledEvent.amountOut);
    assert.equal(afterSwap.accountToAdapterAllowance, 0n);
    assert.equal(afterSwap.adapterToRouterAllowance, 0n);
    assert.equal(afterSwap.operatorWokb, 0n);
    assert.equal(afterSwap.operatorUsdc, 0n);
    assert.equal(beforeOps.grantRemaining - afterSwap.grantRemaining, swapAmount);
    assert.equal(getAddress(poolEvent.recipient), account.address);

    // 7d. Emergency revokeAllOperators()
    const rRevokeAll = await send('Emergency revokeAllOperators()', {
      to: account.address,
      data: encodeFunctionData({ abi: account.abi, functionName: 'revokeAllOperators' }),
    });
    const afterRevoke = await snapshotState();
    assert.equal(afterRevoke.operatorEpoch, 1n);
    assert.equal(afterRevoke.operatorCount, 0n);
    assert.equal(afterRevoke.grantRemaining, 0n);

    const rPostRevoke = await send(
      'Operator swap rejected after emergency revokeAllOperators()',
      {
        to: account.address,
        data: encodeFunctionData({
          abi: account.abi,
          functionName: 'swapExactIn',
          args: [MAINNET.wokb, swapAmount, allowedMinOut, deadline],
        }),
      },
      operator,
      'reverted',
    );
    const postRevokeTrace = await node.request({ method: 'debug_traceTransaction', params: [rPostRevoke.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(postRevokeTrace.output.slice(0, 10), toFunctionSelector('OperatorNotAuthorized()'));

    // 7e. Owner full asset recovery (100% of remaining WOKB + 100% of acquired USDC)
    const rWithdrawWokb = await send('Owner full recovery: withdraw remaining WOKB', {
      to: account.address,
      data: encodeFunctionData({
        abi: account.abi,
        functionName: 'withdraw',
        args: [MAINNET.wokb, afterRevoke.accountWokb],
      }),
    });
    const rWithdrawUsdc = await send('Owner full recovery: withdraw acquired USDC', {
      to: account.address,
      data: encodeFunctionData({
        abi: account.abi,
        functionName: 'withdraw',
        args: [MAINNET.usdc, afterRevoke.accountUsdc],
      }),
    });
    const afterRecovery = await snapshotState();
    assert.equal(afterRecovery.accountWokb, 0n);
    assert.equal(afterRecovery.accountUsdc, 0n);
    assert.equal(afterRecovery.ownerWokb - afterRevoke.ownerWokb, afterRevoke.accountWokb);
    assert.equal(afterRecovery.ownerUsdc - afterRevoke.ownerUsdc, afterRevoke.accountUsdc);

    // 8. Pilot economics & X Layer mainnet gas cost calculations
    const deployTotalGas =
      quoteSource.gasUsed + swapAdapter.gasUsed + executionPolicy.gasUsed + account.gasUsed;
    const lifecycleGas =
      grantReceipt.gasUsed + rSwap.gasUsed + rRevokeAll.gasUsed + rWithdrawWokb.gasUsed + rWithdrawUsdc.gasUsed;
    const totalGasWithFabrication = fabricationGas + deployTotalGas + lifecycleGas;

    const baseFeeWei = pinBlock.baseFeePerGas ?? 20_000_000n;
    const conservativeFeePerGasWei = baseFeeWei * 5n; // 5x buffer (0.10 gwei)
    const deployInitBytes = quoteSource.initBytes + swapAdapter.initBytes + executionPolicy.initBytes + account.initBytes;

    const [l1FeeUpperDeployWei, operatorFeeDeployWei] = await Promise.all([
      upstream.readContract({
        address: MAINNET.gasOracle,
        abi: gasOracleAbi,
        functionName: 'getL1FeeUpperBound',
        args: [BigInt(deployInitBytes + 1200)],
        blockNumber: pinBlock.number,
      }),
      upstream.readContract({
        address: MAINNET.gasOracle,
        abi: gasOracleAbi,
        functionName: 'getOperatorFee',
        args: [totalGasWithFabrication],
        blockNumber: pinBlock.number,
      }),
    ]);

    const l2ExecAtSpotWei = totalGasWithFabrication * baseFeeWei;
    const l2ExecAt5xWei = totalGasWithFabrication * conservativeFeePerGasWei;
    const allInSpotWei = fabricationFeesWei + l2ExecAtSpotWei + l1FeeUpperDeployWei + operatorFeeDeployWei;
    const allIn5xWei = fabricationFeesWei + l2ExecAt5xWei + l1FeeUpperDeployWei + operatorFeeDeployWei;

    const allInSpotUsd = Number(formatEther(allInSpotWei)) * okbPriceUsd;
    const allIn5xUsd = Number(formatEther(allIn5xWei)) * okbPriceUsd;
    const swapNotionalUsd = Number(formatEther(swapAmount)) * okbPriceUsd;
    const realizedUsdc = Number(formatUnits(settledEvent.amountOut, 6));
    const expectedUsdc = Number(formatUnits(expectedOut, 6));

    const evidence = {
      schema: 'peridot-mainnet-pilot-fork-v1',
      mode: 'Anvil 31337 local fork of X Layer 196; zero mainnet transactions submitted',
      fabricationMode,
      upstream: {
        rpc: PUBLIC_RPC,
        chainId: 196,
        blockNumber: pinBlock.number,
        blockHash: pinBlock.hash,
        timestamp: pinBlock.timestamp,
        baseFeePerGasWei: baseFeeWei,
      },
      liveMarketObservations: {
        okbUsd: okbPriceUsd,
        usdcUsd: usdcPriceUsd,
        okbFeedAgeSeconds: okbFeedAgeSec,
        usdcFeedAgeSeconds: usdcFeedAgeSec,
        usdcHeartbeatNote:
          'Chainlink USDC/USD heartbeat is 86400s (1 day). SinglePoolSwapAdapter maxAge=86400s reused verbatim; fails closed cleanly during the brief ~5-60s transmission window if age crosses 86400s.',
        sequencerStatus: seqRound[1],
        uniV3PoolLiquidity: poolLiq,
      },
      tapeoutBindings: {
        ...MAINNET.tapeout,
        executionCircuitId,
        circuitDimensions: dims,
        netlistHash: executionFixture.netlistHash,
      },
      deployedContracts: {
        ChainlinkSwapQuoteSource: {
          address: quoteSource.address,
          runtimeHash: quoteSource.runtimeHash,
          initBytes: quoteSource.initBytes,
          runtimeBytes: quoteSource.runtimeBytes,
          gasUsed: quoteSource.gasUsed,
        },
        SinglePoolSwapAdapter: {
          address: swapAdapter.address,
          runtimeHash: swapAdapter.runtimeHash,
          initBytes: swapAdapter.initBytes,
          runtimeBytes: swapAdapter.runtimeBytes,
          gasUsed: swapAdapter.gasUsed,
        },
        NativeExecutionPolicy: {
          address: executionPolicy.address,
          runtimeHash: executionPolicy.runtimeHash,
          initBytes: executionPolicy.initBytes,
          runtimeBytes: executionPolicy.runtimeBytes,
          gasUsed: executionPolicy.gasUsed,
        },
        MainnetSentinelAccount: {
          address: account.address,
          runtimeHash: account.runtimeHash,
          initBytes: account.initBytes,
          runtimeBytes: account.runtimeBytes,
          gasUsed: account.gasUsed,
        },
      },
      rehearsalResults: {
        actors: { owner, operator, unauthorized },
        swapParameters: {
          amountInWokb: formatEther(swapAmount),
          amountInUsdApprox: Number(swapNotionalUsd.toFixed(2)),
          chainlinkExpectedUsdc: expectedUsdc,
          adapterFloorUsdc: Number(formatUnits(floorOut, 6)),
          quoteTimestamp,
          deniedMinOut101BpsUsdc: Number(formatUnits(deniedMinOut, 6)),
          allowedMinOut95BpsUsdc: Number(formatUnits(allowedMinOut, 6)),
          realizedUsdc,
        },
        checks: {
          unauthorizedOperatorRejected: true,
          policy101BpsNativeCpuDenied: true,
          policy101BpsCpuEvalGas: deniedCpuCalls[0].gasUsed,
          authorizedSwapSettled: true,
          authorizedSwapCpuEvalGas: swapCpuCalls[0].gasUsed,
          poolRecipientMatchedAccount: true,
          zeroLeftoverAllowances: true,
          emergencyRevokeAllOperatorsO1: true,
          postRevokeOperatorBlocked: true,
          ownerFullRecoveryVerified: true,
        },
        states: {
          beforeOps,
          afterSwap,
          afterRevoke,
          afterRecovery,
        },
      },
      economics: {
        gas: {
          fabricationGas,
          deployChainlinkQuoteSource: quoteSource.gasUsed,
          deploySinglePoolSwapAdapter: swapAdapter.gasUsed,
          deployNativeExecutionPolicy: executionPolicy.gasUsed,
          deployMainnetSentinelAccount: account.gasUsed,
          deployTotalGas,
          setGrantGas: grantReceipt.gasUsed,
          swapExactInGas: rSwap.gasUsed,
          revokeAllOperatorsGas: rRevokeAll.gasUsed,
          withdrawWokbGas: rWithdrawWokb.gasUsed,
          withdrawUsdcGas: rWithdrawUsdc.gasUsed,
          lifecycleGas,
          totalGasWithFabrication,
        },
        feesWei: {
          tapeoutFabricationFeesWei: fabricationFeesWei,
          l2ExecutionSpotWei: l2ExecAtSpotWei,
          l2Execution5xBufferWei: l2ExecAt5xWei,
          l1FeeUpperDeployWei,
          operatorFeeDeployWei,
          allInSpotWei,
          allIn5xBufferWei: allIn5xWei,
        },
        costs: {
          allInSpotOKB: formatEther(allInSpotWei),
          allInSpotUSD: Number(allInSpotUsd.toFixed(4)),
          allIn5xBufferOKB: formatEther(allIn5xWei),
          allIn5xBufferUSD: Number(allIn5xUsd.toFixed(4)),
          recommendedGasWalletOKB: '0.05',
          recommendedGasWalletUSD: Number((0.05 * okbPriceUsd).toFixed(2)),
          recommendedPilotSwapCapitalWOKB: '0.15 - 0.25',
          recommendedPilotSwapCapitalUSD: `${(0.15 * okbPriceUsd).toFixed(2)} - ${(0.25 * okbPriceUsd).toFixed(2)}`,
          minimumViablePilotTotalUSD: '$15 - $25 (covers 0.002 OKB TapeOut + deploy gas, 0.05 OKB gas reserve, and 0.15-0.25 WOKB for multiple ~$4.20-$8.40 pilot swaps with full owner recovery)',
        },
      },
      receipts,
    };

    const outPath = resolve(REPO_ROOT, values.out);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(
      outPath,
      JSON.stringify(evidence, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n',
    );
    console.log(`Wrote mainnet pilot fork evidence to ${outPath}`);
    console.log(`Deploy gas: ${deployTotalGas} | Swap gas: ${rSwap.gasUsed} | All-in spot OKB: ${formatEther(allInSpotWei)} (~$${allInSpotUsd.toFixed(4)})`);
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
