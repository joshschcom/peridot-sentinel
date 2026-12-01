import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { getAddress, keccak256, toBytes } from 'viem';
import {
  FORBIDDEN_DEPLOYER_OWNER,
  MAINNET_CHAIN_ID,
  TESTNET_CHAIN_ID,
  V1_REPAY_BIT,
  assertAllowedChainId,
  assertAllowedOperatorAddress,
  loadOperatorSigner,
  loadRunnerConfig
} from '../src/config.mjs';
import {
  computeSlippageBps,
  evaluateJob,
  withTransientRetry
} from '../src/evaluator.mjs';
import { createRunnerService } from '../src/service.mjs';
import { RunnerStore, computeDecisionId } from '../src/store.mjs';

const TEST_OWNER = getAddress('0x1111111111111111111111111111111111111111');
const TEST_ACCOUNT_V1 = getAddress('0xAD7c0077CbdDe5CbBcDD207F612B124f0c3776A0');
const TEST_ACCOUNT_V2 = getAddress('0x7dC8DD13f3C73DaeecAa37cB1f321A08AF741b5f');
const TEST_OPERATOR = getAddress('0x2c7E78e47deBC84eFac28D336f98d54b4c1FCE88');
const TEST_TOKEN_IN = getAddress('0x3a5f909912c4adbee8776264e6b9fad130321b26');
const TEST_TOKEN_OUT = getAddress('0x3a6cb8bedc251c37dc8258a27575127990a67e95');
const TEST_SWAP_ADAPTER = getAddress('0xf2e6d955158fe77252713d982f9d376f467e7cd3');
const TEST_POLICY = getAddress('0xc72a18670c185f6a5e39dfbf10c27f025aa96d9c');

// Ephemeral test-only private key (Hardhat/Anvil well-known test key #1 — NEVER holds real funds)
const EPHEMERAL_TEST_KEY =
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const EPHEMERAL_TEST_ADDR = getAddress('0x70997970C51812dc3A010C7d01b50e0d17dc79C8');

function makeTempDir() {
  return mkdtempSync(join(tmpdir(), 'peridot-runner-test-'));
}

function makeConfig(overrides = {}) {
  return {
    chainId: TESTNET_CHAIN_ID,
    allowLocalTest: false,
    host: '127.0.0.1',
    port: 0,
    tickMs: 5000,
    maxRetries: 3,
    retryBaseDelayMs: 1000,
    leaseTtlMs: 60_000,
    maxGasPriceWei: 1_000_000_000n,
    maxFeeWei: 1_000_000_000_000_000n,
    oracleMaxAgeSec: 86400,
    policyMaxSlippageBps: 100,
    execute: true,
    operatorAddress: TEST_OPERATOR,
    ...overrides
  };
}

function createMockAdapter(overrides = {}) {
  const calls = {
    signed: [],
    broadcast: [],
    readV1: 0,
    readV2: 0,
    simV1: 0,
    simV2: 0
  };
  let txSeq = 0;

  const baseNowSec = 1_800_000_000;
  let v1AfterCalled = false;
  let v2AfterCalled = false;

  const adapter = {
    calls,
    async getChainId() {
      return TESTNET_CHAIN_ID;
    },
    async getBlockNumber() {
      return 47_600_123n;
    },
    async getDualNonces() {
      return { pendingNonce: 7, latestNonce: 7, witnessLatestNonce: 7 };
    },
    async getGasAndBalance() {
      return {
        gasLimit: 250_000n,
        gasPrice: 100_000_000n, // 0.1 gwei -> fee 0.000025 OKB <= 0.001 OKB
        operatorBalance: 50_000_000_000_000_000n
      };
    },
    async readV1State() {
      calls.readV1 += 1;
      const after = v1AfterCalled;
      return {
        blockNumber: after ? 47_600_125n : 47_600_123n,
        owner: TEST_OWNER,
        controller: getAddress('0xEB9FCDe8C3502BcBb9dfF2A031AC9402baE7a951'),
        factoryRegisteredAccount: TEST_ACCOUNT_V1,
        autoRepayTriggerBps: 5000,
        currentLtvBps: after ? 3751 : 5120,
        grant: {
          opsMask: V1_REPAY_BIT,
          remaining: after ? 0n : 20_000_000n,
          expiry: BigInt(baseNowSec + 86400)
        },
        collateralQuote: { price: 80n * 10n ** 18n, timestamp: BigInt(baseNowSec - 60), fresh: true },
        debtQuote: { price: 1n * 10n ** 18n, timestamp: BigInt(baseNowSec - 60), fresh: true },
        debtTokenBalance: after ? 0n : 20_000_000n
      };
    },
    async simulateV1AutoRepay() {
      calls.simV1 += 1;
      return { amount: 20_000_000n, calldata: '0x12345678' };
    },
    async readV2State() {
      calls.readV2 += 1;
      const after = v2AfterCalled;
      return {
        blockNumber: after ? 47_600_205n : 47_600_200n,
        owner: TEST_OWNER,
        factoryRegisteredAccount: TEST_ACCOUNT_V2,
        swapAdapter: TEST_SWAP_ADAPTER,
        executionPolicy: TEST_POLICY,
        tokenIn: TEST_TOKEN_IN,
        tokenOut: TEST_TOKEN_OUT,
        amountIn: 100_000_000_000_000_000n, // 0.1 mWOKB
        grant: {
          maxPerCall: 500_000_000_000_000_000n,
          remaining: after ? 900_000_000_000_000_000n : 1_000_000_000_000_000_000n,
          expiry: BigInt(baseNowSec + 86400)
        },
        quote: {
          expectedOut: 8_000_000n, // 8.0 mUSDC
          floorOut: 7_600_000n, // 5% hard floor
          timestamp: BigInt(baseNowSec - 120),
          maxAge: 86400n
        },
        balanceIn: after ? 900_000_000_000_000_000n : 1_000_000_000_000_000_000n,
        balanceOut: after ? 7_996_000n : 0n
      };
    },
    async simulateV2Swap() {
      calls.simV2 += 1;
      return { amountOut: 7_996_000n, calldata: '0xabcdef01' };
    },
    async signTransaction(params) {
      assertAllowedChainId(params.chainId, { allowLocalTest: false });
      txSeq += 1;
      const rawTx = `0x${String(txSeq).padStart(64, 'a')}`;
      const hash = keccak256(toBytes(rawTx));
      calls.signed.push({ ...params, hash });
      return { rawTx, hash };
    },
    async sendRawTransaction(rawTx, expectedHash, chainId) {
      assertAllowedChainId(chainId, { allowLocalTest: false });
      calls.broadcast.push({ rawTx, expectedHash, chainId });
      v1AfterCalled = true;
      v2AfterCalled = true;
      return expectedHash;
    },
    async getTransactionReceipt() {
      return null;
    },
    async waitForTransactionReceipt() {
      return {
        status: 'success',
        blockNumber: 47_600_125n,
        gasUsed: 182_000n,
        logs: []
      };
    },
    parseEvents() {
      return [];
    },
    ...overrides
  };

  return adapter;
}

describe('Peridot Continuous Automation Runner (Testnet 1952 ONLY)', () => {
  it('1. hard-refuses X Layer Mainnet (196) at config load, job registration, live RPC, and pre-sign/broadcast', async () => {
    // 1a. Direct guard & config load
    assert.throws(() => assertAllowedChainId(MAINNET_CHAIN_ID), /MAINNET_FORBIDDEN/);
    assert.throws(
      () => assertAllowedChainId(MAINNET_CHAIN_ID, { allowLocalTest: true }),
      /MAINNET_FORBIDDEN/
    );
    assert.throws(
      () => loadRunnerConfig({ RUNNER_CHAIN_ID: '196' }, []),
      /MAINNET_FORBIDDEN/
    );
    // 31337 also refused unless RUNNER_ALLOW_LOCAL_TEST=1
    assert.throws(() => loadRunnerConfig({ RUNNER_CHAIN_ID: '31337' }, []), /UNSUPPORTED_CHAIN/);

    // 1b. Job registration refusal
    const dir = makeTempDir();
    const store = new RunnerStore(dir);
    try {
      assert.throws(
        () =>
          store.registerJob({
            jobId: 'mainnet-forbidden',
            chainId: MAINNET_CHAIN_ID,
            kind: 'v2-bounded-swap',
            account: TEST_ACCOUNT_V2,
            operator: TEST_OPERATOR,
            intervalSec: 30
          }),
        /MAINNET_FORBIDDEN/
      );

      // 1c. Live RPC returning chain 196 aborts before any sign/broadcast
      const job = store.registerJob({
        jobId: 'testnet-job-rpc-spoof',
        chainId: TESTNET_CHAIN_ID,
        kind: 'v1-auto-repay',
        account: TEST_ACCOUNT_V1,
        operator: TEST_OPERATOR,
        intervalSec: 30
      });
      const adapter = createMockAdapter({
        async getChainId() {
          return MAINNET_CHAIN_ID;
        }
      });

      await assert.rejects(
        () =>
          evaluateJob({
            job,
            store,
            adapter,
            config: makeConfig(),
            nowMs: 1_800_000_000_000,
            sleepFn: async () => {}
          }),
        /MAINNET_FORBIDDEN/
      );
      assert.equal(adapter.calls.signed.length, 0);
      assert.equal(adapter.calls.broadcast.length, 0);

      // 1d. Direct pre-sign & pre-broadcast refusal
      await assert.rejects(
        () => adapter.signTransaction({ to: TEST_ACCOUNT_V1, data: '0x', nonce: 0, gasPrice: 1n, gasLimit: 21000n, chainId: 196 }),
        /MAINNET_FORBIDDEN/
      );
      await assert.rejects(
        () => adapter.sendRawTransaction('0x01', '0x02', 196),
        /MAINNET_FORBIDDEN/
      );
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('2. executes genuine no-action (no-op) evaluations for v1 and v2 without signing or broadcasting', async () => {
    const dir = makeTempDir();
    const store = new RunnerStore(dir);
    try {
      const nowMs = 1_800_000_000_000;
      const v1Job = store.registerJob({
        jobId: 'v1-noop',
        chainId: TESTNET_CHAIN_ID,
        kind: 'v1-auto-repay',
        account: TEST_ACCOUNT_V1,
        operator: TEST_OPERATOR,
        intervalSec: 30
      }, nowMs);

      const adapter = createMockAdapter({
        async readV1State() {
          return {
            blockNumber: 47_600_100n,
            owner: TEST_OWNER,
            controller: getAddress('0xEB9FCDe8C3502BcBb9dfF2A031AC9402baE7a951'),
            factoryRegisteredAccount: TEST_ACCOUNT_V1,
            autoRepayTriggerBps: 5000,
            currentLtvBps: 4200, // Below trigger -> no-op
            grant: { opsMask: V1_REPAY_BIT, remaining: 20_000_000n, expiry: BigInt(1_800_086_400) },
            collateralQuote: { price: 80n * 10n ** 18n, timestamp: BigInt(1_799_999_900), fresh: true },
            debtQuote: { price: 1n * 10n ** 18n, timestamp: BigInt(1_799_999_900), fresh: true },
            debtTokenBalance: 20_000_000n
          };
        }
      });

      const res1 = await evaluateJob({
        job: v1Job,
        store,
        adapter,
        config: makeConfig(),
        nowMs,
        sleepFn: async () => {}
      });
      assert.equal(res1.outcome, 'no-op');
      assert.equal(adapter.calls.signed.length, 0);
      assert.equal(adapter.calls.broadcast.length, 0);
      assert.equal(store.getJob('v1-noop').state, 'active');

      // v2 quote below trigger threshold -> no-op
      const v2Job = store.registerJob({
        jobId: 'v2-noop',
        chainId: TESTNET_CHAIN_ID,
        kind: 'v2-bounded-swap',
        account: TEST_ACCOUNT_V2,
        operator: TEST_OPERATOR,
        triggerParams: {
          amountInRaw: '100000000000000000',
          slippageBps: 50,
          minExpectedOutRaw: '9000000' // Quote is 8_000_000 -> below trigger
        },
        intervalSec: 30
      }, nowMs);

      const res2 = await evaluateJob({
        job: v2Job,
        store,
        adapter,
        config: makeConfig(),
        nowMs,
        sleepFn: async () => {}
      });
      assert.equal(res2.outcome, 'no-op');
      assert.equal(adapter.calls.signed.length, 0);
      assert.equal(adapter.calls.broadcast.length, 0);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('3. executes eligible v1 auto-repay and v2 bounded swap, persists pending_tx before broadcast, reconciles receipt and before/after state, and blocks policy slippage > 100 bps', async () => {
    const dir = makeTempDir();
    const store = new RunnerStore(dir);
    try {
      const nowMs = 1_800_000_000_000;
      let pendingExistedAtBroadcast = false;

      const v1Job = store.registerJob({
        jobId: 'v1-exec',
        chainId: TESTNET_CHAIN_ID,
        kind: 'v1-auto-repay',
        account: TEST_ACCOUNT_V1,
        operator: TEST_OPERATOR,
        intervalSec: 30
      }, nowMs);

      const v1Adapter = createMockAdapter();
      const origSend = v1Adapter.sendRawTransaction;
      v1Adapter.sendRawTransaction = async (rawTx, hash, chainId) => {
        const reserved = store.getPendingTx(TEST_OPERATOR);
        pendingExistedAtBroadcast = Boolean(reserved && reserved.hash === hash && reserved.nonce === 7);
        return origSend(rawTx, hash, chainId);
      };

      const v1Res = await evaluateJob({
        job: v1Job,
        store,
        adapter: v1Adapter,
        config: makeConfig(),
        nowMs,
        sleepFn: async () => {}
      });
      assert.equal(v1Res.outcome, 'executed');
      assert.equal(pendingExistedAtBroadcast, true, 'pending_txs MUST be persisted BEFORE sendRawTransaction');
      assert.equal(store.getPendingTx(TEST_OPERATOR), null, 'pending_txs cleared after receipt confirmation');
      assert.equal(v1Res.decision.receiptStatus, 'success');
      assert.equal(v1Res.decision.beforeAfter.before.currentLtvBps, 5120);
      assert.equal(v1Res.decision.beforeAfter.after.currentLtvBps, 3751);

      // v2 bounded swap eligible execution
      const v2Job = store.registerJob({
        jobId: 'v2-exec',
        chainId: TESTNET_CHAIN_ID,
        kind: 'v2-bounded-swap',
        account: TEST_ACCOUNT_V2,
        operator: TEST_OPERATOR,
        triggerParams: {
          amountInRaw: '100000000000000000',
          slippageBps: 50,
          minExpectedOutRaw: '7800000'
        },
        intervalSec: 30
      }, nowMs);

      const v2Adapter = createMockAdapter();
      const v2Res = await evaluateJob({
        job: v2Job,
        store,
        adapter: v2Adapter,
        config: makeConfig(),
        nowMs: nowMs + 60_000,
        sleepFn: async () => {}
      });
      assert.equal(v2Res.outcome, 'executed');
      assert.equal(v2Res.decision.beforeAfter.before.balanceOut, '0');
      assert.equal(v2Res.decision.beforeAfter.after.balanceOut, '7996000');

      // v2 slippage > 100 bps policy denial
      assert.equal(computeSlippageBps(10_000n, 9_899n), 101);
      const v2PolicyJob = store.registerJob({
        jobId: 'v2-policy-denied',
        chainId: TESTNET_CHAIN_ID,
        kind: 'v2-bounded-swap',
        account: TEST_ACCOUNT_V2,
        operator: TEST_OPERATOR,
        triggerParams: {
          amountInRaw: '100000000000000000',
          slippageBps: 150 // Exceeds 100 bps ExecutionPolicy limit
        },
        intervalSec: 30
      }, nowMs);

      const v2DenyAdapter = createMockAdapter();
      const v2Deny = await evaluateJob({
        job: v2PolicyJob,
        store,
        adapter: v2DenyAdapter,
        config: makeConfig(),
        nowMs: nowMs + 120_000,
        sleepFn: async () => {}
      });
      assert.equal(v2Deny.outcome, 'blocked-policy');
      assert.equal(v2Deny.decision.errorCode, 'ExecutionPolicyDenied');
      assert.equal(v2DenyAdapter.calls.broadcast.length, 0);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('4. recovers unfinished pending_txs across restart without duplicate broadcast', async () => {
    const dir = makeTempDir();
    const nowMs = 1_800_000_000_000;
    const pendingHash = keccak256(toBytes('inflight-before-crash'));
    const origDecisionId = computeDecisionId('v1-restart', '100', 'autoRepay', '0x12345678');

    // Simulate process #1 reserving a tx right before crash
    const storeBeforeCrash = new RunnerStore(dir);
    storeBeforeCrash.registerJob({
      jobId: 'v1-restart',
      chainId: TESTNET_CHAIN_ID,
      kind: 'v1-auto-repay',
      account: TEST_ACCOUNT_V1,
      operator: TEST_OPERATOR,
      intervalSec: 30
    }, nowMs);
    const res = storeBeforeCrash.reservePendingTx({
      operator: TEST_OPERATOR,
      jobId: 'v1-restart',
      decisionId: origDecisionId,
      chainId: TESTNET_CHAIN_ID,
      account: TEST_ACCOUNT_V1,
      hash: pendingHash,
      nonce: 7,
      rawCalldataHash: keccak256(toBytes('0x12345678')),
      createdAt: nowMs
    });
    assert.equal(res.reserved, true);
    storeBeforeCrash.close();

    // Process #2 restarts with fresh RunnerStore on the same SQLite directory
    const storeAfterRestart = new RunnerStore(dir);
    try {
      const job = storeAfterRestart.getJob('v1-restart');

      // 4a. While receipt is still pending in mempool -> blocked-overlap, ZERO new broadcast
      const stillPendingAdapter = createMockAdapter({
        async getTransactionReceipt() {
          return null;
        }
      });
      const r1 = await evaluateJob({
        job,
        store: storeAfterRestart,
        adapter: stillPendingAdapter,
        config: makeConfig(),
        nowMs: nowMs + 5000,
        sleepFn: async () => {}
      });
      assert.equal(r1.outcome, 'blocked-overlap');
      assert.equal(r1.decision.errorCode, 'PendingTxAwaitingConfirmation');
      assert.equal(stillPendingAdapter.calls.broadcast.length, 0);
      assert.notEqual(storeAfterRestart.getPendingTx(TEST_OPERATOR), null);

      // 4b. Once receipt is mined -> reconciled cleanly, pending_txs cleared, ZERO duplicate broadcast
      const minedAdapter = createMockAdapter({
        async getTransactionReceipt(hash) {
          assert.equal(hash, pendingHash);
          return {
            status: 'success',
            blockNumber: 47_600_130n,
            gasUsed: 180_000n,
            logs: []
          };
        }
      });
      const r2 = await evaluateJob({
        job,
        store: storeAfterRestart,
        adapter: minedAdapter,
        config: makeConfig(),
        nowMs: nowMs + 15_000,
        sleepFn: async () => {}
      });
      assert.equal(r2.outcome, 'executed');
      assert.equal(r2.reconciledAfterRestart, true);
      assert.equal(r2.decision.txHash, pendingHash);
      assert.equal(minedAdapter.calls.signed.length, 0);
      assert.equal(minedAdapter.calls.broadcast.length, 0);
      assert.equal(storeAfterRestart.getPendingTx(TEST_OPERATOR), null);
    } finally {
      storeAfterRestart.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('5. rejects overlapping job runs when an active lease lock is held, and acquires after TTL expiry', async () => {
    const dir = makeTempDir();
    const store = new RunnerStore(dir);
    try {
      const nowMs = 1_800_000_000_000;
      const job = store.registerJob({
        jobId: 'v1-overlap',
        chainId: TESTNET_CHAIN_ID,
        kind: 'v1-auto-repay',
        account: TEST_ACCOUNT_V1,
        operator: TEST_OPERATOR,
        intervalSec: 30
      }, nowMs);

      const lock = store.acquireLease(TEST_ACCOUNT_V1, 'v1-overlap', 'worker-A', 30_000, nowMs);
      assert.equal(lock.acquired, true);

      const adapter = createMockAdapter();
      const blocked = await evaluateJob({
        job,
        store,
        adapter,
        config: makeConfig(),
        nowMs: nowMs + 5000,
        leaseOwner: 'worker-B',
        sleepFn: async () => {}
      });
      assert.equal(blocked.outcome, 'blocked-overlap');
      assert.equal(blocked.decision.errorCode, 'ActiveLeaseHeld');
      assert.equal(adapter.calls.readV1, 0);
      assert.equal(adapter.calls.broadcast.length, 0);

      // After lease TTL expires, worker-B can acquire and evaluate cleanly
      const recovered = await evaluateJob({
        job,
        store,
        adapter,
        config: makeConfig({ execute: false }),
        nowMs: nowMs + 35_000,
        leaseOwner: 'worker-B',
        sleepFn: async () => {}
      });
      assert.equal(recovered.outcome, 'simulated');
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('6. prevents duplicate transaction submission via deterministic decisionId idempotency', async () => {
    const dir = makeTempDir();
    const store = new RunnerStore(dir);
    try {
      const nowMs = 1_800_000_000_000;
      const job = store.registerJob({
        jobId: 'v1-idempotent',
        chainId: TESTNET_CHAIN_ID,
        kind: 'v1-auto-repay',
        account: TEST_ACCOUNT_V1,
        operator: TEST_OPERATOR,
        triggerParams: { windowKey: 'epoch-42' },
        intervalSec: 30
      }, nowMs);

      const adapter = createMockAdapter({
        async readV1State() {
          // Remaining budget and trigger remain eligible on the second tick
          // so the deterministic decisionId idempotency guard is directly exercised.
          return {
            blockNumber: 47_600_150n,
            owner: TEST_OWNER,
            controller: getAddress('0xEB9FCDe8C3502BcBb9dfF2A031AC9402baE7a951'),
            factoryRegisteredAccount: TEST_ACCOUNT_V1,
            autoRepayTriggerBps: 5000,
            currentLtvBps: 5120,
            grant: {
              opsMask: V1_REPAY_BIT,
              remaining: 50_000_000n,
              expiry: BigInt(1_800_086_400)
            },
            collateralQuote: { price: 80n * 10n ** 18n, timestamp: BigInt(1_799_999_900), fresh: true },
            debtQuote: { price: 1n * 10n ** 18n, timestamp: BigInt(1_799_999_900), fresh: true },
            debtTokenBalance: 50_000_000n
          };
        }
      });
      const first = await evaluateJob({
        job,
        store,
        adapter,
        config: makeConfig(),
        nowMs,
        sleepFn: async () => {}
      });
      assert.equal(first.outcome, 'executed');
      assert.equal(adapter.calls.broadcast.length, 1);

      // Re-evaluate in the exact same idempotency window (e.g., clock jitter or forced replay)
      const second = await evaluateJob({
        job,
        store,
        adapter,
        config: makeConfig(),
        nowMs: nowMs + 2000,
        sleepFn: async () => {}
      });
      assert.equal(second.outcome, 'blocked-duplicate');
      assert.equal(second.decision.errorCode, 'DuplicateDecision');
      assert.equal(second.duplicateOf, first.decision.decisionId);
      assert.equal(adapter.calls.broadcast.length, 1, 'MUST NOT broadcast a duplicate tx');
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('7. rejects stale oracle/quote data (age >= 86400s) and fails closed without broadcasting', async () => {
    const dir = makeTempDir();
    const store = new RunnerStore(dir);
    try {
      const nowMs = 1_800_000_000_000;
      const nowSec = Math.floor(nowMs / 1000);

      const v1Job = store.registerJob({
        jobId: 'v1-stale',
        chainId: TESTNET_CHAIN_ID,
        kind: 'v1-auto-repay',
        account: TEST_ACCOUNT_V1,
        operator: TEST_OPERATOR,
        intervalSec: 30
      }, nowMs);

      const v1StaleAdapter = createMockAdapter({
        async readV1State() {
          return {
            blockNumber: 47_600_200n,
            owner: TEST_OWNER,
            controller: getAddress('0xEB9FCDe8C3502BcBb9dfF2A031AC9402baE7a951'),
            factoryRegisteredAccount: TEST_ACCOUNT_V1,
            autoRepayTriggerBps: 5000,
            currentLtvBps: 5200,
            grant: { opsMask: V1_REPAY_BIT, remaining: 20_000_000n, expiry: BigInt(nowSec + 86400) },
            collateralQuote: { price: 80n * 10n ** 18n, timestamp: BigInt(nowSec - 90_000), fresh: false },
            debtQuote: { price: 1n * 10n ** 18n, timestamp: BigInt(nowSec - 60), fresh: true },
            debtTokenBalance: 20_000_000n
          };
        }
      });

      const r1 = await evaluateJob({
        job: v1Job,
        store,
        adapter: v1StaleAdapter,
        config: makeConfig(),
        nowMs,
        sleepFn: async () => {}
      });
      assert.equal(r1.outcome, 'blocked-stale');
      assert.equal(r1.decision.errorCode, 'QuoteExpired');
      assert.equal(v1StaleAdapter.calls.broadcast.length, 0);

      const v2Job = store.registerJob({
        jobId: 'v2-stale',
        chainId: TESTNET_CHAIN_ID,
        kind: 'v2-bounded-swap',
        account: TEST_ACCOUNT_V2,
        operator: TEST_OPERATOR,
        triggerParams: { amountInRaw: '100000000000000000', slippageBps: 50 },
        intervalSec: 30
      }, nowMs);

      const v2StaleAdapter = createMockAdapter({
        async readV2State() {
          return {
            blockNumber: 47_600_201n,
            owner: TEST_OWNER,
            factoryRegisteredAccount: TEST_ACCOUNT_V2,
            swapAdapter: TEST_SWAP_ADAPTER,
            executionPolicy: TEST_POLICY,
            tokenIn: TEST_TOKEN_IN,
            tokenOut: TEST_TOKEN_OUT,
            amountIn: 100_000_000_000_000_000n,
            grant: {
              maxPerCall: 500_000_000_000_000_000n,
              remaining: 1_000_000_000_000_000_000n,
              expiry: BigInt(nowSec + 86400)
            },
            quote: {
              expectedOut: 8_000_000n,
              floorOut: 7_600_000n,
              timestamp: BigInt(nowSec - 86401), // Stale by 1 second
              maxAge: 86400n
            },
            balanceIn: 1_000_000_000_000_000_000n,
            balanceOut: 0n
          };
        }
      });

      const r2 = await evaluateJob({
        job: v2Job,
        store,
        adapter: v2StaleAdapter,
        config: makeConfig(),
        nowMs,
        sleepFn: async () => {}
      });
      assert.equal(r2.outcome, 'blocked-stale');
      assert.equal(r2.decision.errorCode, 'QuoteExpired');
      assert.equal(v2StaleAdapter.calls.broadcast.length, 0);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('8. transitions job to expired on expired permission, records blocked-expired, and never extends grants', async () => {
    const dir = makeTempDir();
    const store = new RunnerStore(dir);
    try {
      const nowMs = 1_800_000_000_000;
      const nowSec = Math.floor(nowMs / 1000);
      const job = store.registerJob({
        jobId: 'v2-expired-grant',
        chainId: TESTNET_CHAIN_ID,
        kind: 'v2-bounded-swap',
        account: TEST_ACCOUNT_V2,
        operator: TEST_OPERATOR,
        triggerParams: { amountInRaw: '100000000000000000', slippageBps: 50 },
        intervalSec: 30
      }, nowMs);

      const adapter = createMockAdapter({
        async readV2State() {
          return {
            blockNumber: 47_600_300n,
            owner: TEST_OWNER,
            factoryRegisteredAccount: TEST_ACCOUNT_V2,
            swapAdapter: TEST_SWAP_ADAPTER,
            executionPolicy: TEST_POLICY,
            tokenIn: TEST_TOKEN_IN,
            tokenOut: TEST_TOKEN_OUT,
            amountIn: 100_000_000_000_000_000n,
            grant: {
              maxPerCall: 500_000_000_000_000_000n,
              remaining: 1_000_000_000_000_000_000n,
              expiry: BigInt(nowSec - 10) // Expired 10 seconds ago
            },
            quote: {
              expectedOut: 8_000_000n,
              floorOut: 7_600_000n,
              timestamp: BigInt(nowSec - 30),
              maxAge: 86400n
            },
            balanceIn: 1_000_000_000_000_000_000n,
            balanceOut: 0n
          };
        }
      });

      const res = await evaluateJob({
        job,
        store,
        adapter,
        config: makeConfig(),
        nowMs,
        sleepFn: async () => {}
      });
      assert.equal(res.outcome, 'blocked-expired');
      assert.equal(res.decision.errorCode, 'OperatorExpired');
      assert.equal(store.getJob('v2-expired-grant').state, 'expired');
      assert.equal(store.listDueJobs(nowMs + 60_000).length, 0, 'expired job MUST NOT be rescheduled');
      assert.equal(adapter.calls.signed.length, 0);
      assert.equal(adapter.calls.broadcast.length, 0);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('9. transitions job to revoked on revoked permission (on-chain state OR OperatorNotAuthorized revert) and ceases execution', async () => {
    const dir = makeTempDir();
    const store = new RunnerStore(dir);
    try {
      const nowMs = 1_800_000_000_000;
      const nowSec = Math.floor(nowMs / 1000);

      // 9a. Revoked observed in grant read (expiry = 0, maxPerCall = 0)
      const jobA = store.registerJob({
        jobId: 'v2-revoked-grant',
        chainId: TESTNET_CHAIN_ID,
        kind: 'v2-bounded-swap',
        account: TEST_ACCOUNT_V2,
        operator: TEST_OPERATOR,
        triggerParams: { amountInRaw: '100000000000000000', slippageBps: 50 },
        intervalSec: 30
      }, nowMs);

      const revokedReadAdapter = createMockAdapter({
        async readV2State() {
          return {
            blockNumber: 47_600_400n,
            owner: TEST_OWNER,
            factoryRegisteredAccount: TEST_ACCOUNT_V2,
            swapAdapter: TEST_SWAP_ADAPTER,
            executionPolicy: TEST_POLICY,
            tokenIn: TEST_TOKEN_IN,
            tokenOut: TEST_TOKEN_OUT,
            amountIn: 100_000_000_000_000_000n,
            grant: { maxPerCall: 0n, remaining: 0n, expiry: 0n },
            quote: { expectedOut: 8_000_000n, floorOut: 7_600_000n, timestamp: BigInt(nowSec - 30), maxAge: 86400n },
            balanceIn: 1_000_000_000_000_000_000n,
            balanceOut: 0n
          };
        }
      });

      const resA = await evaluateJob({
        job: jobA,
        store,
        adapter: revokedReadAdapter,
        config: makeConfig(),
        nowMs,
        sleepFn: async () => {}
      });
      assert.equal(resA.outcome, 'blocked-revoked');
      assert.equal(resA.decision.errorCode, 'OperatorNotAuthorized');
      assert.equal(store.getJob('v2-revoked-grant').state, 'revoked');
      assert.equal(revokedReadAdapter.calls.broadcast.length, 0);

      // 9b. Revoked between state read and eth_call simulation (OperatorNotAuthorized revert) — zero retry loop!
      const jobB = store.registerJob({
        jobId: 'v1-revoked-sim',
        chainId: TESTNET_CHAIN_ID,
        kind: 'v1-auto-repay',
        account: TEST_ACCOUNT_V1,
        operator: TEST_OPERATOR,
        intervalSec: 30
      }, nowMs);

      let simAttempts = 0;
      const sleeps = [];
      const revokedSimAdapter = createMockAdapter({
        async simulateV1AutoRepay() {
          simAttempts += 1;
          const err = new Error('Contract reverted with OperatorNotAuthorized');
          err.errorName = 'OperatorNotAuthorized';
          throw err;
        }
      });

      const resB = await evaluateJob({
        job: jobB,
        store,
        adapter: revokedSimAdapter,
        config: makeConfig(),
        nowMs,
        sleepFn: async (ms) => {
          sleeps.push(ms);
        }
      });
      assert.equal(resB.outcome, 'blocked-revoked');
      assert.equal(resB.decision.errorCode, 'OperatorNotAuthorized');
      assert.equal(store.getJob('v1-revoked-sim').state, 'revoked');
      assert.equal(simAttempts, 1, 'terminal OperatorNotAuthorized MUST NOT retry');
      assert.equal(sleeps.length, 0);
      assert.equal(store.listDueJobs(nowMs + 60_000).length, 0);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('10. exposes read-only loopback HTTP endpoints (/v1/health, /v1/jobs, /v1/decisions, /v1/status, /v1/activity) with Cache-Control: no-store and rejects POST', async () => {
    const dir = makeTempDir();
    const store = new RunnerStore(dir);
    const nowMs = 1_800_000_000_000;

    store.registerJob({
      jobId: 'http-job-01',
      chainId: TESTNET_CHAIN_ID,
      kind: 'v1-auto-repay',
      account: TEST_ACCOUNT_V1,
      operator: TEST_OPERATOR,
      intervalSec: 30
    }, nowMs);

    const adapter = createMockAdapter();
    const config = makeConfig({ execute: false, port: 0, tickMs: 60_000 });
    const service = createRunnerService({
      config,
      store,
      adapter,
      nowFn: () => nowMs
    });

    const bound = await service.start();
    const baseUrl = `http://${bound.host}:${bound.port}`;
    try {
      // Wait briefly for initial tick to complete
      await service.tickOnce();

      // GET /v1/health
      const healthRes = await fetch(`${baseUrl}/v1/health`);
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.headers.get('cache-control'), 'no-store');
      const health = await healthRes.json();
      assert.equal(health.schemaVersion, 1);
      assert.equal(health.chainId, TESTNET_CHAIN_ID);
      assert.equal(health.executionModel, 'deterministic-onchain-bounded');
      assert.equal(health.activeJobs, 1);
      assert.equal(health.revokedJobs, 0);
      assert.equal(health.expiredJobs, 0);
      assert.equal(health.rpcHeadBlock, '47600123');
      assert.ok(typeof health.heartbeatAt === 'string');
      assert.ok(typeof health.uptimeSec === 'number');

      // GET /v1/jobs
      const jobsRes = await fetch(`${baseUrl}/v1/jobs`);
      assert.equal(jobsRes.status, 200);
      assert.equal(jobsRes.headers.get('cache-control'), 'no-store');
      const jobsPayload = await jobsRes.json();
      assert.equal(jobsPayload.jobs.length, 1);
      assert.equal(jobsPayload.jobs[0].jobId, 'http-job-01');

      // GET /v1/decisions?jobId=http-job-01&limit=10
      const decRes = await fetch(`${baseUrl}/v1/decisions?jobId=http-job-01&limit=10`);
      assert.equal(decRes.status, 200);
      assert.equal(decRes.headers.get('cache-control'), 'no-store');
      const decPayload = await decRes.json();
      assert.ok(decPayload.items.length >= 1);
      assert.equal(decPayload.items[0].jobId, 'http-job-01');
      assert.equal(decPayload.items[0].outcome, 'simulated');

      // Invalid limit returns 400
      const badLimit = await fetch(`${baseUrl}/v1/decisions?limit=999`);
      assert.equal(badLimit.status, 400);

      // Backwards-compatible /v1/status & /v1/activity
      const statusRes = await fetch(`${baseUrl}/v1/status`);
      assert.equal(statusRes.status, 200);
      const statusPayload = await statusRes.json();
      assert.equal(statusPayload.schemaVersion, 1);
      assert.equal(statusPayload.chainId, TESTNET_CHAIN_ID);

      const actRes = await fetch(`${baseUrl}/v1/activity?limit=5`);
      assert.equal(actRes.status, 200);
      const actPayload = await actRes.json();
      assert.ok(actPayload.items.length >= 1);

      // Non-GET rejected with 405
      const postRes = await fetch(`${baseUrl}/v1/health`, { method: 'POST' });
      assert.equal(postRes.status, 405);
      assert.equal(postRes.headers.get('allow'), 'GET');
    } finally {
      await service.stop();
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('11. enforces operator identity isolation, mode-0600 key files, bounded transient RPC retries, dual-RPC nonce parity, and paused-after-revert', async () => {
    // 11a. Reject deployer/owner address as operator
    assert.throws(
      () => assertAllowedOperatorAddress(FORBIDDEN_DEPLOYER_OWNER),
      /FORBIDDEN_OPERATOR_IDENTITY/
    );
    assert.throws(
      () => assertAllowedOperatorAddress(TEST_OWNER, TEST_OWNER),
      /FORBIDDEN_OPERATOR_IDENTITY/
    );

    // 11b. Key file permission enforcement (0644 rejected, 0600 accepted)
    const dir = makeTempDir();
    const keyPath = join(dir, 'operator.key');
    writeFileSync(keyPath, `${EPHEMERAL_TEST_KEY}\n`, { mode: 0o644 });
    chmodSync(keyPath, 0o644);
    try {
      assert.throws(
        () => loadOperatorSigner({ keyFile: keyPath, chainId: TESTNET_CHAIN_ID }),
        /KEY_FILE_PERMISSIONS_UNSAFE/
      );
      chmodSync(keyPath, 0o600);
      const signer = loadOperatorSigner({
        keyFile: keyPath,
        expectedAddress: EPHEMERAL_TEST_ADDR,
        chainId: TESTNET_CHAIN_ID
      });
      assert.equal(signer.address, EPHEMERAL_TEST_ADDR);

      // 11c. Bounded transient retries (max 3 with 1s/2s/4s backoff)
      const delays = [];
      let tries = 0;
      const result = await withTransientRetry(
        async () => {
          tries += 1;
          if (tries < 3) throw new Error('ETIMEDOUT transient rpc timeout');
          return 'ok';
        },
        { maxRetries: 3, baseDelayMs: 1000, sleepFn: async (ms) => delays.push(ms) }
      );
      assert.equal(result, 'ok');
      assert.deepEqual(delays, [1000, 2000]);

      // 11d. Dual-RPC nonce divergence blocks safely
      const store = new RunnerStore(dir);
      const nowMs = 1_800_000_000_000;
      try {
        const job = store.registerJob({
          jobId: 'v1-nonce-div',
          chainId: TESTNET_CHAIN_ID,
          kind: 'v1-auto-repay',
          account: TEST_ACCOUNT_V1,
          operator: TEST_OPERATOR,
          intervalSec: 30
        }, nowMs);

        const divAdapter = createMockAdapter({
          async getDualNonces() {
            return { pendingNonce: 7, latestNonce: 7, witnessLatestNonce: 6 };
          }
        });
        const divRes = await evaluateJob({
          job,
          store,
          adapter: divAdapter,
          config: makeConfig(),
          nowMs,
          sleepFn: async () => {}
        });
        assert.equal(divRes.outcome, 'blocked-overlap');
        assert.equal(divRes.decision.errorCode, 'NonceParityMismatch');
        assert.equal(divAdapter.calls.broadcast.length, 0);

        // 11e. Mined revert transitions job to paused-after-revert
        const revJob = store.registerJob({
          jobId: 'v1-mined-revert',
          chainId: TESTNET_CHAIN_ID,
          kind: 'v1-auto-repay',
          account: TEST_ACCOUNT_V1,
          operator: TEST_OPERATOR,
          intervalSec: 30
        }, nowMs);
        const revAdapter = createMockAdapter({
          async waitForTransactionReceipt() {
            return { status: 'reverted', blockNumber: 47_600_500n, gasUsed: 95_000n, logs: [] };
          }
        });
        const revRes = await evaluateJob({
          job: revJob,
          store,
          adapter: revAdapter,
          config: makeConfig(),
          nowMs: nowMs + 60_000,
          sleepFn: async () => {}
        });
        assert.equal(revRes.outcome, 'paused-after-revert');
        assert.equal(store.getJob('v1-mined-revert').state, 'paused-after-revert');
      } finally {
        store.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
