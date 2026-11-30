// Live X Layer 196 fork rehearsal for additive Spark ERC-4626 spUSDC integration with MainnetVaultAccount.
// NEVER broadcasts to mainnet (196). All writes go strictly to disposable loopback Anvil (chainId 31337).
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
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
  http,
  keccak256,
  parseAbi,
  parseEventLogs,
  toFunctionSelector,
  toHex,
} from 'viem';

const REPO_ROOT = resolve(new URL('../../../..', import.meta.url).pathname);
const PUBLIC_RPC = 'https://rpc.xlayer.tech';
const PORT = 19729;

const MAINNET = {
  wokb: getAddress('0xe538905cf8410324e03A5A23C1c177a474D59b2b'),
  usdc: getAddress('0xB6CEceAB302E2E4948951eE7843FC24E92933061'),
  sparkUsdc: getAddress('0xf90E63079D97a0A1f479b2b168457F420CAFf6ba'),
  uniV3Router: getAddress('0x4f0C28f5926AFDA16bf2506D5D9e57Ea190f9bcA'),
  uniV3Factory: getAddress('0x4B2ab38DBF28D31D467aA8993f6c2585981D6804'),
  usdcFeed: getAddress('0xB8a08c178D96C315FbFB5661ABD208477391BC40'),
  okbFeed: getAddress('0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE'),
  sequencerFeed: getAddress('0x45c2b8C204568A03Dc7A2E32B71D67Fe97F908A9'),
  tapeoutCpu: getAddress('0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5'),
  tapeoutComponents: getAddress('0x3896076BE165d6a7eC2a70CCF6876673fE245007'),
};

const executionFixture = JSON.parse(
  readFileSync(resolve(REPO_ROOT, 'contracts/expansion/policy/execution.json'), 'utf8'),
);

function loadArtifact(relPath) {
  return JSON.parse(readFileSync(resolve(REPO_ROOT, 'contracts/expansion/out', relPath), 'utf8'));
}

function flattenTrace(frame) {
  return [frame, ...(frame.calls ?? []).flatMap(flattenTrace)];
}

const sponsorAbi = parseAbi([
  'function mint(uint256 id, uint256 amount) payable',
  'function mintPrice() view returns (uint256)',
  'function protocolFee() view returns (uint256)',
  'function TAPEOUT_FEE() view returns (uint256)',
  'function tapeout(bytes netlist, uint32 nIn, uint32 nOut) payable',
  'function nextId() view returns (uint256)',
  'function eval(uint256 id, bytes inputs) view returns (bytes)',
]);

const erc20Abi = parseAbi([
  'function deposit() payable',
  'function transfer(address to, uint256 amount) returns (bool)',
  'function balanceOf(address owner) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
]);

async function main() {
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
      'src/mainnet/MainnetSparkVaultAdapter.sol',
      'src/mainnet/MainnetVaultAccount.sol',
    ],
    { cwd: REPO_ROOT, stdio: 'inherit' },
  );

  const upstream = createPublicClient({ transport: http(PUBLIC_RPC, { retryCount: 2, timeout: 60_000 }), cacheTime: 0 });
  assert.equal(await upstream.getChainId(), 196);
  const latest = await upstream.getBlock({ blockTag: 'latest' });
  const pinBlock = await upstream.getBlock({ blockNumber: latest.number - 10n });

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

    let info;
    for (let i = 0; i < 120 && !info; i++) {
      assert(anvil.exitCode === null && anvil.signalCode === null, 'Anvil exited unexpectedly');
      try {
        info = await node.request({ method: 'anvil_nodeInfo' });
      } catch {
        await delay(250);
      }
    }
    assert.equal(await node.getChainId(), 31337);
    assert.equal((await node.getBlock()).hash, pinBlock.hash);

    const actors = [];
    for (const addr of await wallet.getAddresses()) {
      if (!(await node.getCode({ address: addr }))) actors.push(getAddress(addr));
      if (actors.length === 2) break;
    }
    const [owner, operator] = actors;
    const receipts = [];
    const read = (address, abi, functionName, args = []) => node.readContract({ address, abi, functionName, args });

    const send = async (label, request, actor = owner, expected = 'success') => {
      await node.request({
        method: 'evm_setNextBlockTimestamp',
        params: [toHex(pinBlock.timestamp + BigInt(receipts.length) + 1n)],
      });
      const hash = await wallet.sendTransaction({ account: actor, chain: null, gas: 15_000_000n, ...request });
      let mined;
      for (let i = 0; i < 240 && !mined; i++) {
        mined = await node.request({ method: 'eth_getTransactionReceipt', params: [hash] });
        if (!mined) await delay(150);
      }
      assert(mined, `Missing receipt for ${label}`);
      const r = await node.getTransactionReceipt({ hash });
      assert.equal(r.status, expected, `${label} expected ${expected}, got ${r.status}`);
      receipts.push({ label, hash, actor, to: r.to, created: r.contractAddress, status: r.status, gasUsed: r.gasUsed });
      console.error(`[spark-fork] ${label} -> ${r.status} (gas: ${r.gasUsed})`);
      return r;
    };

    const deploy = async (label, relPath, args = []) => {
      const { abi, bytecode } = loadArtifact(relPath);
      const data = encodeDeployData({ abi, bytecode: bytecode.object, args });
      const r = await send(`Deploy ${label}`, { data });
      const address = getAddress(r.contractAddress);
      return { address, abi, gasUsed: r.gasUsed, runtimeHash: keccak256(await node.getCode({ address })) };
    };

    // 1. Fabricate EXECUTION circuit on forked CPU #410
    const gates = BigInt(executionFixture.gateCount);
    const [mintPrice, protocolFee, tapeoutFee] = await Promise.all([
      read(MAINNET.tapeoutComponents, sponsorAbi, 'mintPrice'),
      read(MAINNET.tapeoutComponents, sponsorAbi, 'protocolFee'),
      read(MAINNET.tapeoutCpu, sponsorAbi, 'TAPEOUT_FEE'),
    ]);
    await send('Fork mint 59 NAND components', {
      to: MAINNET.tapeoutComponents,
      data: encodeFunctionData({ abi: sponsorAbi, functionName: 'mint', args: [0n, gates] }),
      value: mintPrice * gates + protocolFee,
    });
    await send('Fork fabricate EXECUTION circuit on CPU #410', {
      to: MAINNET.tapeoutCpu,
      data: encodeFunctionData({ abi: sponsorAbi, functionName: 'tapeout', args: [executionFixture.netlist, 20, 1] }),
      value: tapeoutFee,
    });
    const circuitId = await read(MAINNET.tapeoutCpu, sponsorAbi, 'nextId');

    // 2. Deploy mainnet swap + Spark vault stack
    const quoteSource = await deploy('ChainlinkSwapQuoteSource', 'ChainlinkSwapQuoteSource.sol/ChainlinkSwapQuoteSource.json', [
      MAINNET.usdc, MAINNET.wokb, MAINNET.usdcFeed, MAINNET.okbFeed, MAINNET.sequencerFeed,
    ]);
    const swapAdapter = await deploy('SinglePoolSwapAdapter', 'SinglePoolSwapAdapter.sol/SinglePoolSwapAdapter.json', [
      MAINNET.uniV3Router, MAINNET.uniV3Factory, MAINNET.usdc, MAINNET.wokb, quoteSource.address, 86_400n, 500,
    ]);
    const executionPolicy = await deploy('NativeExecutionPolicy', 'NativeExecutionPolicy.sol/NativeExecutionPolicy.json', [circuitId]);
    const vaultAdapter = await deploy('MainnetSparkVaultAdapter', 'MainnetSparkVaultAdapter.sol/MainnetSparkVaultAdapter.json', [
      MAINNET.sparkUsdc, MAINNET.usdc,
    ]);
    const account = await deploy('MainnetVaultAccount', 'MainnetVaultAccount.sol/MainnetVaultAccount.json', [
      owner, swapAdapter.address, executionPolicy.address, vaultAdapter.address,
    ]);

    const sparkImpl = await read(vaultAdapter.address, vaultAdapter.abi, 'implementation');
    const sparkImplHash = await read(vaultAdapter.address, vaultAdapter.abi, 'implementationCodeHash');

    // 3. Fund account with 0.15 WOKB, set Spark vault limits (10 USDC cap, >=0.95 spUSDC/USDC), grant SWAP ONLY first
    const initWokb = 150_000_000_000_000_000n;
    const swapIn = 50_000_000_000_000_000n; // 0.05 WOKB (~$4.23)
    const deadline = pinBlock.timestamp + 3600n;

    await send('Wrap 0.15 OKB to WOKB', { to: MAINNET.wokb, data: encodeFunctionData({ abi: erc20Abi, functionName: 'deposit' }), value: initWokb });
    await send('Fund MainnetVaultAccount with 0.15 WOKB', { to: MAINNET.wokb, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [account.address, initWokb] }) });
    await send('Set Spark vault limits (10 USDC cap, 0.95 minShares/USDC)', {
      to: account.address,
      data: encodeFunctionData({ abi: account.abi, functionName: 'setVaultDepositLimits', args: [10_000_000n, 950_000_000_000_000_000n] }),
    });
    await send('Grant SWAP ONLY to operator', {
      to: account.address,
      data: encodeFunctionData({ abi: account.abi, functionName: 'setGrant', args: [operator, swapAdapter.address, 5, MAINNET.wokb, swapIn, swapIn, deadline] }),
    });

    // 4. Operator swaps 0.05 WOKB -> native USDC on real Uniswap V3 pool
    const [expectedUsdc] = await read(swapAdapter.address, swapAdapter.abi, 'executionQuote', [MAINNET.wokb, swapIn]);
    const minUsdc = expectedUsdc - (expectedUsdc * 95n) / 10_000n;
    const rSwap = await send(
      'Operator swaps 0.05 WOKB -> native USDC',
      { to: account.address, data: encodeFunctionData({ abi: account.abi, functionName: 'swapExactIn', args: [MAINNET.wokb, swapIn, minUsdc, deadline] }) },
      operator,
    );
    const swapLogs = parseEventLogs({ abi: account.abi, eventName: 'SwapSettled', logs: rSwap.logs });
    const swapUsdcOut = swapLogs[0].args.amountOut;

    // 5. Prove SWAP grant CANNOT authorize vault deposit!
    const depositAssets = 2_000_000n; // 2.00 USDC
    const expectedShares = await read(vaultAdapter.address, vaultAdapter.abi, 'quoteDeposit', [account.address, depositAssets]);
    const rSwapGrantDenied = await send(
      'SWAP grant rejected on depositToVault',
      { to: account.address, data: encodeFunctionData({ abi: account.abi, functionName: 'depositToVault', args: [depositAssets, expectedShares, deadline] }) },
      operator,
      'reverted',
    );
    const deniedSwapGrantTrace = await node.request({ method: 'debug_traceTransaction', params: [rSwapGrantDenied.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(deniedSwapGrantTrace.output.slice(0, 10), toFunctionSelector('OperatorNotAuthorized()'));

    // 6. Grant independent VAULT_DEPOSIT (op=6), VAULT_REDEEM (op=7), VAULT_WITHDRAW (op=8)
    await send('Grant VAULT_DEPOSIT (op=6) to operator', {
      to: account.address,
      data: encodeFunctionData({ abi: account.abi, functionName: 'setGrant', args: [operator, vaultAdapter.address, 6, MAINNET.usdc, 3_000_000n, 3_000_000n, deadline] }),
    });
    await send('Grant VAULT_WITHDRAW (op=8) to operator', {
      to: account.address,
      data: encodeFunctionData({ abi: account.abi, functionName: 'setGrant', args: [operator, vaultAdapter.address, 8, MAINNET.sparkUsdc, 2_000_000n, 2_000_000n, deadline] }),
    });
    await send('Grant VAULT_REDEEM (op=7) to operator', {
      to: account.address,
      data: encodeFunctionData({ abi: account.abi, functionName: 'setGrant', args: [operator, vaultAdapter.address, 7, MAINNET.sparkUsdc, 2_000_000n, 2_000_000n, deadline] }),
    });

    // 7. 101 bps minShares slippage denied by real TapeOut CPU #410 on depositToVault
    const minShares101 = expectedShares - (expectedShares * 101n) / 10_000n;
    const rDepDeny = await send(
      '101 bps vault deposit slippage denied by TapeOut CPU #410',
      { to: account.address, data: encodeFunctionData({ abi: account.abi, functionName: 'depositToVault', args: [depositAssets, minShares101, deadline] }) },
      operator,
      'reverted',
    );
    const depDenyTrace = await node.request({ method: 'debug_traceTransaction', params: [rDepDeny.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(depDenyTrace.output.slice(0, 10), toFunctionSelector('ExecutionPolicyDenied()'));

    // 8. Operator deposits 2.00 USDC into real Spark spUSDC vault
    const rDep = await send(
      'Operator deposits 2.00 USDC into real Spark spUSDC',
      { to: account.address, data: encodeFunctionData({ abi: account.abi, functionName: 'depositToVault', args: [depositAssets, expectedShares, deadline] }) },
      operator,
    );
    const depTrace = await node.request({ method: 'debug_traceTransaction', params: [rDep.transactionHash, { tracer: 'callTracer' }] });
    const depCpuCalls = flattenTrace(depTrace)
      .filter((f) => f.type === 'STATICCALL' && f.to && getAddress(f.to) === MAINNET.tapeoutCpu && f.input.startsWith(toFunctionSelector('eval(uint256,bytes)')))
      .map((f) => ({ decision: decodeAbiParameters([{ type: 'bytes' }], f.output)[0], gasUsed: BigInt(f.gasUsed) }));
    assert.equal(depCpuCalls.length, 1);
    assert.equal(depCpuCalls[0].decision, '0x01');

    const posAfterDeposit = await read(account.address, account.abi, 'vaultPosition');
    const usdcAllowAfterDeposit = await read(MAINNET.usdc, erc20Abi, 'allowance', [account.address, MAINNET.sparkUsdc]);
    assert.equal(usdcAllowAfterDeposit, 0n);
    assert.equal(posAfterDeposit[0], expectedShares);

    // 9. Operator withdraws exact 0.50 USDC via withdrawFromVault, then redeems remaining shares via redeemFromVault
    const withdrawAssets = 500_000n;
    const maxBurnShares = await read(vaultAdapter.address, vaultAdapter.abi, 'quoteWithdraw', [account.address, withdrawAssets]);
    const rVaultWithdraw = await send(
      'Operator withdraws 0.50 USDC via withdrawFromVault',
      { to: account.address, data: encodeFunctionData({ abi: account.abi, functionName: 'withdrawFromVault', args: [withdrawAssets, maxBurnShares, deadline] }) },
      operator,
    );
    const posAfterWithdraw = await read(account.address, account.abi, 'vaultPosition');

    const remShares = posAfterWithdraw[0];
    const minRedeemAssets = await read(vaultAdapter.address, vaultAdapter.abi, 'quoteRedeem', [account.address, remShares]);
    const rVaultRedeem = await send(
      'Operator redeems remaining spUSDC via redeemFromVault',
      { to: account.address, data: encodeFunctionData({ abi: account.abi, functionName: 'redeemFromVault', args: [remShares, minRedeemAssets, deadline] }) },
      operator,
    );
    const posAfterRedeem = await read(account.address, account.abi, 'vaultPosition');
    assert.equal(posAfterRedeem[0], 0n);

    // 10. Emergency revokeAllOperators() + Owner full recovery of WOKB & USDC
    const rRevokeAll = await send('Emergency revokeAllOperators()', {
      to: account.address,
      data: encodeFunctionData({ abi: account.abi, functionName: 'revokeAllOperators' }),
    });
    const rBlocked = await send(
      'Operator blocked from vault deposit after emergency revoke',
      { to: account.address, data: encodeFunctionData({ abi: account.abi, functionName: 'depositToVault', args: [1_000_000n, 900_000n, deadline] }) },
      operator,
      'reverted',
    );
    const blockedTrace = await node.request({ method: 'debug_traceTransaction', params: [rBlocked.transactionHash, { tracer: 'callTracer' }] });
    assert.equal(blockedTrace.output.slice(0, 10), toFunctionSelector('OperatorNotAuthorized()'));

    const acctWokbBeforeRec = await read(MAINNET.wokb, erc20Abi, 'balanceOf', [account.address]);
    const acctUsdcBeforeRec = await read(MAINNET.usdc, erc20Abi, 'balanceOf', [account.address]);
    await send('Owner full recovery: withdraw WOKB', {
      to: account.address,
      data: encodeFunctionData({ abi: account.abi, functionName: 'withdraw', args: [MAINNET.wokb, acctWokbBeforeRec] }),
    });
    await send('Owner full recovery: withdraw USDC', {
      to: account.address,
      data: encodeFunctionData({ abi: account.abi, functionName: 'withdraw', args: [MAINNET.usdc, acctUsdcBeforeRec] }),
    });

    const finalAcctWokb = await read(MAINNET.wokb, erc20Abi, 'balanceOf', [account.address]);
    const finalAcctUsdc = await read(MAINNET.usdc, erc20Abi, 'balanceOf', [account.address]);
    const finalAcctShares = await read(MAINNET.sparkUsdc, erc20Abi, 'balanceOf', [account.address]);
    const finalOwnerUsdc = await read(MAINNET.usdc, erc20Abi, 'balanceOf', [owner]);
    const finalOwnerWokb = await read(MAINNET.wokb, erc20Abi, 'balanceOf', [owner]);
    assert.equal(finalAcctWokb, 0n);
    assert.equal(finalAcctUsdc, 0n);
    assert.equal(finalAcctShares, 0n);
    assert.equal(finalOwnerWokb, acctWokbBeforeRec);
    assert.equal(finalOwnerUsdc, acctUsdcBeforeRec);

    const evidence = {
      schema: 'peridot-mainnet-spark-vault-fork-v1',
      mode: 'Anvil 31337 local fork of X Layer 196; zero mainnet transactions submitted',
      upstream: {
        rpc: PUBLIC_RPC,
        chainId: 196,
        blockNumber: pinBlock.number,
        blockHash: pinBlock.hash,
        timestamp: pinBlock.timestamp,
      },
      sparkVault: {
        address: MAINNET.sparkUsdc,
        asset: MAINNET.usdc,
        implementation: sparkImpl,
        implementationCodeHash: sparkImplHash,
      },
      deployedContracts: {
        ChainlinkSwapQuoteSource: { address: quoteSource.address, gasUsed: quoteSource.gasUsed, runtimeHash: quoteSource.runtimeHash },
        SinglePoolSwapAdapter: { address: swapAdapter.address, gasUsed: swapAdapter.gasUsed, runtimeHash: swapAdapter.runtimeHash },
        NativeExecutionPolicy: { address: executionPolicy.address, gasUsed: executionPolicy.gasUsed, runtimeHash: executionPolicy.runtimeHash },
        MainnetSparkVaultAdapter: { address: vaultAdapter.address, gasUsed: vaultAdapter.gasUsed, runtimeHash: vaultAdapter.runtimeHash },
        MainnetVaultAccount: { address: account.address, gasUsed: account.gasUsed, runtimeHash: account.runtimeHash },
      },
      results: {
        swapInWokb: formatEther(swapIn),
        swapOutUsdc: formatUnits(swapUsdcOut, 6),
        swapGrantDeniedOnVaultDeposit: true,
        vaultDeposit101BpsDeniedByNativeCpu410: true,
        depositedUsdc: formatUnits(depositAssets, 6),
        mintedSpUsdcShares: formatUnits(posAfterDeposit[0], 6),
        depositCpuEvalGas: depCpuCalls[0].gasUsed,
        usdcAllowanceAfterDeposit: usdcAllowAfterDeposit,
        positionAfterDeposit: {
          shares: posAfterDeposit[0],
          claimAssets: posAfterDeposit[1],
          liquidShares: posAfterDeposit[2],
          liquidAssets: posAfterDeposit[3],
        },
        withdrawnUsdc: formatUnits(withdrawAssets, 6),
        sharesBurnedOnWithdraw: maxBurnShares,
        redeemedShares: remShares,
        positionAfterRedeem: {
          shares: posAfterRedeem[0],
          claimAssets: posAfterRedeem[1],
        },
        emergencyRevokeAllOperatorsGas: rRevokeAll.gasUsed,
        postRevokeOperatorBlocked: true,
        ownerRecoveredWokb: formatEther(finalOwnerWokb),
        ownerRecoveredUsdc: formatUnits(finalOwnerUsdc, 6),
        finalAccountBalances: { wokb: finalAcctWokb, usdc: finalAcctUsdc, spUsdc: finalAcctShares },
      },
      gasSummary: {
        deployVaultAdapter: vaultAdapter.gasUsed,
        deployVaultAccount: account.gasUsed,
        swapExactIn: rSwap.gasUsed,
        depositToVault: rDep.gasUsed,
        withdrawFromVault: rVaultWithdraw.gasUsed,
        redeemFromVault: rVaultRedeem.gasUsed,
        revokeAllOperators: rRevokeAll.gasUsed,
      },
      receipts,
    };

    const outPath = resolve(REPO_ROOT, 'evidence/release-20261130/contracts/mainnet-spark-vault-fork.json');
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(evidence, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n');
    console.log(`Wrote Spark vault fork evidence to ${outPath}`);
    console.log(`Swapped 0.05 WOKB -> ${formatUnits(swapUsdcOut, 6)} USDC | Deposited 2.00 USDC -> ${formatUnits(posAfterDeposit[0], 6)} spUSDC | Recovered ${formatUnits(finalOwnerUsdc, 6)} USDC + ${formatEther(finalOwnerWokb)} WOKB`);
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
