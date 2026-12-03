import { setTimeout as delay } from 'node:timers/promises';
import {
  BaseError,
  ContractFunctionRevertedError,
  TransactionReceiptNotFoundError,
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  http,
  keccak256,
  parseEventLogs
} from 'viem';
import { foundry } from 'viem/chains';
import {
  IsolatedControllerAbi,
  SentinelAccountAbi,
  SentinelAccountFactoryAbi,
  TestnetOracleAbi,
  xLayerTestnet
} from '@peridot/chain-config';
import {
  ORACLE_MAX_AGE_SEC,
  POLICY_MAX_SLIPPAGE_BPS,
  V1_REPAY_BIT,
  V2_SWAP_OP,
  assertAllowedChainId,
  assertAllowedOperatorAddress
} from './config.mjs';
import { computeDecisionId } from './store.mjs';

export const TERMINAL_ERROR_CODES = new Set([
  'OperatorNotAuthorized',
  'OperatorExpired',
  'BudgetExceeded',
  'ExceedsOperatorLimit',
  'ExecutionPolicyDenied',
  'SlippageExceeded',
  'SlippageLimit',
  'QuoteExpired',
  'PriceUnavailable',
  'TriggerNotMet',
  'InvalidGrant',
  'AdapterChanged',
  'OwnerOnly',
  'UnsupportedChain',
  'DeadlineExpired',
  'InsufficientInput',
  'MAINNET_FORBIDDEN',
  'UNSUPPORTED_CHAIN',
  'FORBIDDEN_OPERATOR_IDENTITY'
]);

/**
 * Exact Solidity ceil-rounding slippage formula matching SinglePoolSwapAdapter.
 */
export function computeSlippageBps(expectedOut, minOut) {
  const expected = BigInt(expectedOut);
  const minimum = BigInt(minOut);
  if (expected <= 0n) return 10_000;
  if (minimum >= expected) return 0;
  return Number(((expected - minimum) * 10_000n + expected - 1n) / expected);
}

export function classifyRevertError(error) {
  if (!error) return null;
  if (typeof error.errorName === 'string' && error.errorName.length > 0) {
    return error.errorName;
  }
  if (error instanceof BaseError) {
    const reverted = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError) {
      return reverted.data?.errorName ?? 'ExecutionReverted';
    }
  }
  const msg = String(error.shortMessage ?? error.message ?? '');
  for (const name of TERMINAL_ERROR_CODES) {
    if (msg.includes(name)) return name;
  }
  return null;
}

export function isTerminalError(error) {
  const code = classifyRevertError(error);
  if (code && TERMINAL_ERROR_CODES.has(code)) return true;
  if (error?.terminal === true) return true;
  const msg = String(error?.message ?? '');
  if (
    msg.startsWith('MAINNET_FORBIDDEN') ||
    msg.startsWith('UNSUPPORTED_CHAIN') ||
    msg.startsWith('FORBIDDEN_OPERATOR_IDENTITY')
  ) {
    return true;
  }
  return false;
}

export async function withTransientRetry(fn, { maxRetries = 3, baseDelayMs = 1000, sleepFn = delay } = {}) {
  let attempt = 0;
  let lastError;
  while (attempt <= maxRetries) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      if (isTerminalError(error) || attempt >= maxRetries) {
        throw error;
      }
      const backoffMs = baseDelayMs * 2 ** attempt;
      await sleepFn(backoffMs);
      attempt += 1;
    }
  }
  throw lastError;
}

let nonActionAuditSeq = 0;

function makeNonActionDecisionId(jobId, windowKey, outcome, salt) {
  nonActionAuditSeq += 1;
  return computeDecisionId(jobId, `${windowKey}:${salt}:${nonActionAuditSeq}`, outcome, '0x');
}

export function createViemChainAdapter({
  primaryRpcUrl,
  witnessRpcUrl = null,
  chainId,
  allowLocalTest = false,
  manifests,
  signer = null
}) {
  const allowedChainId = assertAllowedChainId(chainId, { allowLocalTest });
  const chain = allowedChainId === 31337 ? foundry : defineChain(xLayerTestnet);
  const primaryTransport = http(primaryRpcUrl, { retryCount: 0, timeout: 20_000 });
  const primaryClient = createPublicClient({ chain, transport: primaryTransport });
  const witnessClient = witnessRpcUrl
    ? createPublicClient({ chain, transport: http(witnessRpcUrl, { retryCount: 0, timeout: 20_000 }) })
    : null;

  const v1Factory = getAddress(manifests.v1.contracts.SentinelAccountFactory);
  const v1Oracle = getAddress(manifests.v1.contracts.TestnetOracle);
  const v1CollateralAsset = getAddress(manifests.v1.contracts.MockCollateral);
  const v1DebtAsset = getAddress(manifests.v1.contracts.MockDebt);
  const v2Factory = getAddress(manifests.v2.contracts.factory);
  const v2SwapAdapterDefault = getAddress(manifests.v2.contracts.swap);

  const v2AccountAbi = manifests.v2Abis.SentinelAccountV2;
  const v2FactoryAbi = manifests.v2Abis.SentinelAccountFactoryV2;
  const v2SwapAbi = manifests.v2Abis.SinglePoolSwapAdapter;

  return {
    async getChainId() {
      const primaryId = await primaryClient.getChainId();
      assertAllowedChainId(primaryId, { allowLocalTest });
      if (witnessClient) {
        const witnessId = await witnessClient.getChainId();
        assertAllowedChainId(witnessId, { allowLocalTest });
        if (witnessId !== primaryId) {
          throw new Error(`RPC_CHAIN_DIVERGENCE: primary=${primaryId} witness=${witnessId}`);
        }
      }
      return primaryId;
    },

    async getBlockNumber() {
      return await primaryClient.getBlockNumber({ cacheTime: 0 });
    },

    async getDualNonces(operator) {
      const normalized = getAddress(operator);
      const [pendingNonce, latestNonce, witnessLatestNonce] = await Promise.all([
        primaryClient.getTransactionCount({ address: normalized, blockTag: 'pending' }),
        primaryClient.getTransactionCount({ address: normalized, blockTag: 'latest' }),
        witnessClient
          ? witnessClient.getTransactionCount({ address: normalized, blockTag: 'latest' })
          : Promise.resolve(null)
      ]);
      return {
        pendingNonce,
        latestNonce,
        witnessLatestNonce: witnessLatestNonce ?? latestNonce
      };
    },

    async getGasAndBalance(operator, txRequest) {
      const normalized = getAddress(operator);
      const [gasEstimate, gasPrice, operatorBalance] = await Promise.all([
        primaryClient.estimateGas({
          account: normalized,
          to: getAddress(txRequest.to),
          data: txRequest.data,
          value: 0n
        }),
        primaryClient.getGasPrice(),
        primaryClient.getBalance({ address: normalized })
      ]);
      const gasLimit = gasEstimate + gasEstimate / 4n + 30_000n;
      return { gasLimit, gasPrice, operatorBalance };
    },

    async readV1State(account, operator, triggerParams = {}) {
      const acct = getAddress(account);
      const op = getAddress(operator);
      const oracle = triggerParams.oracle ? getAddress(triggerParams.oracle) : v1Oracle;
      const factory = triggerParams.factory ? getAddress(triggerParams.factory) : v1Factory;
      const collateralAsset = triggerParams.collateralAsset
        ? getAddress(triggerParams.collateralAsset)
        : v1CollateralAsset;
      const debtAsset = triggerParams.debtAsset ? getAddress(triggerParams.debtAsset) : v1DebtAsset;

      const blockNumber = await primaryClient.getBlockNumber({ cacheTime: 0 });
      const at = { blockNumber };
      const [owner, controller, autoRepayTriggerBps, grantTuple] = await Promise.all([
        primaryClient.readContract({ ...at, address: acct, abi: SentinelAccountAbi, functionName: 'owner' }),
        primaryClient.readContract({ ...at, address: acct, abi: SentinelAccountAbi, functionName: 'controller' }),
        primaryClient.readContract({ ...at, address: acct, abi: SentinelAccountAbi, functionName: 'autoRepayTriggerBps' }),
        primaryClient.readContract({ ...at, address: acct, abi: SentinelAccountAbi, functionName: 'operators', args: [op] })
      ]);

      const [
        factoryRegisteredAccount,
        currentLtvBps,
        collateralQuote,
        debtQuote,
        collateralFresh,
        debtFresh,
        debtTokenBalance
      ] = await Promise.all([
        primaryClient.readContract({
          ...at,
          address: factory,
          abi: SentinelAccountFactoryAbi,
          functionName: 'accountOf',
          args: [owner, controller]
        }),
        primaryClient.readContract({
          ...at,
          address: controller,
          abi: IsolatedControllerAbi,
          functionName: 'currentLtvBps',
          args: [acct]
        }),
        primaryClient.readContract({
          ...at,
          address: oracle,
          abi: TestnetOracleAbi,
          functionName: 'quotes',
          args: [collateralAsset]
        }),
        primaryClient.readContract({
          ...at,
          address: oracle,
          abi: TestnetOracleAbi,
          functionName: 'quotes',
          args: [debtAsset]
        }),
        primaryClient.readContract({
          ...at,
          address: oracle,
          abi: TestnetOracleAbi,
          functionName: 'price',
          args: [collateralAsset]
        }),
        primaryClient.readContract({
          ...at,
          address: oracle,
          abi: TestnetOracleAbi,
          functionName: 'price',
          args: [debtAsset]
        }),
        primaryClient.readContract({
          ...at,
          address: debtAsset,
          abi: erc20Abi,
          functionName: 'balanceOf',
          args: [acct]
        })
      ]);

      return {
        blockNumber,
        owner: getAddress(owner),
        controller: getAddress(controller),
        factoryRegisteredAccount: getAddress(factoryRegisteredAccount),
        autoRepayTriggerBps: Number(autoRepayTriggerBps),
        currentLtvBps: Number(currentLtvBps),
        grant: {
          opsMask: Number(grantTuple[0]),
          remaining: BigInt(grantTuple[1]),
          expiry: BigInt(grantTuple[2])
        },
        collateralQuote: {
          price: BigInt(collateralQuote[0]),
          timestamp: BigInt(collateralQuote[1]),
          fresh: Boolean(collateralFresh[1])
        },
        debtQuote: {
          price: BigInt(debtQuote[0]),
          timestamp: BigInt(debtQuote[1]),
          fresh: Boolean(debtFresh[1])
        },
        debtTokenBalance: BigInt(debtTokenBalance)
      };
    },

    async simulateV1AutoRepay(account, operator) {
      const acct = getAddress(account);
      const op = getAddress(operator);
      const { result } = await primaryClient.simulateContract({
        address: acct,
        abi: SentinelAccountAbi,
        functionName: 'autoRepay',
        account: op
      });
      const calldata = encodeFunctionData({
        abi: SentinelAccountAbi,
        functionName: 'autoRepay'
      });
      return { amount: BigInt(result), calldata };
    },

    async readV2State(account, operator, triggerParams = {}) {
      const acct = getAddress(account);
      const op = getAddress(operator);
      const factory = triggerParams.factory ? getAddress(triggerParams.factory) : v2Factory;
      const tokenIn = getAddress(triggerParams.tokenIn ?? manifests.v2.contracts.mockWokb);
      const tokenOut = getAddress(triggerParams.tokenOut ?? manifests.v2.contracts.mockUsdc);
      const amountIn = BigInt(triggerParams.amountInRaw ?? '100000000000000000');

      const blockNumber = await primaryClient.getBlockNumber({ cacheTime: 0 });
      const at = { blockNumber };
      const [owner, swapAdapter, executionPolicy] = await Promise.all([
        primaryClient.readContract({ ...at, address: acct, abi: v2AccountAbi, functionName: 'owner' }),
        primaryClient.readContract({ ...at, address: acct, abi: v2AccountAbi, functionName: 'swapAdapter' }),
        primaryClient.readContract({ ...at, address: acct, abi: v2AccountAbi, functionName: 'executionPolicy' })
      ]);

      const resolvedAdapter = getAddress(swapAdapter || v2SwapAdapterDefault);
      const [factoryRegisteredAccount, grantTuple, quoteTuple, maxAge, balanceIn, balanceOut] = await Promise.all([
        primaryClient.readContract({
          ...at,
          address: factory,
          abi: v2FactoryAbi,
          functionName: 'accountOf',
          args: [owner]
        }),
        primaryClient.readContract({
          ...at,
          address: acct,
          abi: v2AccountAbi,
          functionName: 'grants',
          args: [op, resolvedAdapter, V2_SWAP_OP, tokenIn]
        }),
        primaryClient.readContract({
          ...at,
          address: resolvedAdapter,
          abi: v2SwapAbi,
          functionName: 'executionQuote',
          args: [tokenIn, amountIn]
        }),
        primaryClient.readContract({
          ...at,
          address: resolvedAdapter,
          abi: v2SwapAbi,
          functionName: 'maxAge'
        }),
        primaryClient.readContract({
          ...at,
          address: tokenIn,
          abi: erc20Abi,
          functionName: 'balanceOf',
          args: [acct]
        }),
        primaryClient.readContract({
          ...at,
          address: tokenOut,
          abi: erc20Abi,
          functionName: 'balanceOf',
          args: [acct]
        })
      ]);

      return {
        blockNumber,
        owner: getAddress(owner),
        factoryRegisteredAccount: getAddress(factoryRegisteredAccount),
        swapAdapter: resolvedAdapter,
        executionPolicy: getAddress(executionPolicy),
        tokenIn,
        tokenOut,
        amountIn,
        grant: {
          maxPerCall: BigInt(grantTuple[0]),
          remaining: BigInt(grantTuple[1]),
          expiry: BigInt(grantTuple[2])
        },
        quote: {
          expectedOut: BigInt(quoteTuple[0]),
          floorOut: BigInt(quoteTuple[1]),
          timestamp: BigInt(quoteTuple[2]),
          maxAge: BigInt(maxAge)
        },
        balanceIn: BigInt(balanceIn),
        balanceOut: BigInt(balanceOut)
      };
    },

    async simulateV2Swap(account, operator, { tokenIn, amountIn, minOut, deadline }) {
      const acct = getAddress(account);
      const op = getAddress(operator);
      const args = [getAddress(tokenIn), BigInt(amountIn), BigInt(minOut), BigInt(deadline)];
      const { result } = await primaryClient.simulateContract({
        address: acct,
        abi: v2AccountAbi,
        functionName: 'swapExactIn',
        args,
        account: op
      });
      const calldata = encodeFunctionData({
        abi: v2AccountAbi,
        functionName: 'swapExactIn',
        args
      });
      return { amountOut: BigInt(result), calldata };
    },

    async signTransaction({ to, data, nonce, gasPrice, gasLimit, chainId: txChainId }) {
      // Final pre-sign chain guard — mainnet 196 is impossible to sign.
      assertAllowedChainId(txChainId, { allowLocalTest });
      if (!signer?.account) {
        throw new Error('SIGNER_UNAVAILABLE: operator signer is required to sign transactions');
      }
      const wallet = createWalletClient({
        chain,
        transport: primaryTransport,
        account: signer.account
      });
      const rawTx = await wallet.signTransaction({
        to: getAddress(to),
        data,
        value: 0n,
        chain,
        type: 'legacy',
        nonce: Number(nonce),
        gasPrice: BigInt(gasPrice),
        gas: BigInt(gasLimit)
      });
      return { rawTx, hash: keccak256(rawTx) };
    },

    async sendRawTransaction(rawTx, expectedHash, txChainId) {
      // Final pre-broadcast chain guard — mainnet 196 is impossible to broadcast.
      assertAllowedChainId(txChainId, { allowLocalTest });
      const broadcastHash = await primaryClient.sendRawTransaction({ serializedTransaction: rawTx });
      if (expectedHash && broadcastHash.toLowerCase() !== expectedHash.toLowerCase()) {
        throw new Error('BROADCAST_HASH_MISMATCH: returned tx hash differs from locally signed hash');
      }
      return broadcastHash;
    },

    async getTransactionReceipt(hash) {
      try {
        const receipt = await primaryClient.getTransactionReceipt({ hash });
        return {
          status: receipt.status,
          blockNumber: receipt.blockNumber,
          gasUsed: receipt.gasUsed,
          logs: receipt.logs
        };
      } catch (error) {
        if (error instanceof TransactionReceiptNotFoundError) return null;
        throw error;
      }
    },

    async waitForTransactionReceipt(hash) {
      const receipt = await primaryClient.waitForTransactionReceipt({
        hash,
        timeout: 60_000,
        retryCount: 0
      });
      return {
        status: receipt.status,
        blockNumber: receipt.blockNumber,
        gasUsed: receipt.gasUsed,
        logs: receipt.logs
      };
    },

    parseEvents(kind, receipt) {
      if (!receipt?.logs?.length) return [];
      try {
        if (kind === 'v1-auto-repay') {
          return parseEventLogs({
            abi: SentinelAccountAbi,
            eventName: 'AutoRepayExecuted',
            logs: receipt.logs
          }).map((e) => e.args);
        }
        return parseEventLogs({
          abi: v2AccountAbi,
          eventName: 'SwapSettled',
          logs: receipt.logs
        }).map((e) => e.args);
      } catch {
        return [];
      }
    }
  };
}

function buildBeforeAfterSnapshot(kind, beforeState, afterState, events = []) {
  if (kind === 'v1-auto-repay') {
    return {
      before: beforeState
        ? {
            currentLtvBps: beforeState.currentLtvBps,
            debtTokenBalance: beforeState.debtTokenBalance?.toString?.() ?? null,
            grantRemaining: beforeState.grant?.remaining?.toString?.() ?? null
          }
        : null,
      after: afterState
        ? {
            currentLtvBps: afterState.currentLtvBps,
            debtTokenBalance: afterState.debtTokenBalance?.toString?.() ?? null,
            grantRemaining: afterState.grant?.remaining?.toString?.() ?? null
          }
        : null,
      events
    };
  }
  return {
    before: beforeState
      ? {
          balanceIn: beforeState.balanceIn?.toString?.() ?? null,
          balanceOut: beforeState.balanceOut?.toString?.() ?? null,
          grantRemaining: beforeState.grant?.remaining?.toString?.() ?? null
        }
      : null,
    after: afterState
      ? {
          balanceIn: afterState.balanceIn?.toString?.() ?? null,
          balanceOut: afterState.balanceOut?.toString?.() ?? null,
          grantRemaining: afterState.grant?.remaining?.toString?.() ?? null
        }
      : null,
    events
  };
}

/**
 * Evaluates a single persisted automation job end-to-end with:
 * - Hard chain 196 refusal (config, job, live RPC, pre-sign, pre-broadcast)
 * - Per-(account, jobId) SQLite lease lock
 * - Pending tx restart recovery before any new signing
 * - On-chain grant, expiry, revocation, oracle freshness, policy & slippage checks
 * - Deterministic decisionId idempotency
 * - Bounded transient RPC retries (never retrying terminal contract denials)
 */
export async function evaluateJob({
  job,
  store,
  adapter,
  config,
  nowMs = Date.now(),
  leaseOwner = `runner-${process.pid}`,
  sleepFn = delay
}) {
  const allowLocalTest = Boolean(config.allowLocalTest);
  // 1. Hard chain guard on both runner config and persisted job.
  assertAllowedChainId(config.chainId, { allowLocalTest });
  assertAllowedChainId(job.chainId, { allowLocalTest });
  if (job.chainId !== config.chainId) {
    throw new Error(`JOB_CHAIN_MISMATCH: job chain ${job.chainId} != runner chain ${config.chainId}`);
  }
  assertAllowedOperatorAddress(job.operator);

  const nowSec = Math.floor(nowMs / 1000);
  const windowKey =
    job.triggerParams?.windowKey !== undefined
      ? String(job.triggerParams.windowKey)
      : String(Math.floor(nowMs / (job.intervalSec * 1000)));

  const retryOpts = {
    maxRetries: config.maxRetries ?? 3,
    baseDelayMs: config.retryBaseDelayMs ?? 1000,
    sleepFn
  };

  // 2. Acquire per-(account, jobId) lease lock to prevent overlapping executions.
  const lease = store.acquireLease(
    job.account,
    job.jobId,
    leaseOwner,
    config.leaseTtlMs ?? 60_000,
    nowMs
  );
  if (!lease.acquired) {
    const decision = store.recordDecision({
      decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-overlap', `lease-${nowMs}`),
      jobId: job.jobId,
      chainId: job.chainId,
      account: job.account,
      operator: job.operator,
      evaluatedAt: nowMs,
      blockNumber: null,
      outcome: 'blocked-overlap',
      observed: { reason: 'Active lease held by another evaluation', holder: lease.holder },
      errorCode: 'ActiveLeaseHeld'
    });
    return { outcome: 'blocked-overlap', decision, blockNumber: null };
  }

  try {
    // 3. Re-verify live RPC chainId before any state read or transaction.
    let liveChainId;
    try {
      liveChainId = await withTransientRetry(() => adapter.getChainId(), retryOpts);
    } catch (error) {
      if (isTerminalError(error)) throw error;
      const decision = store.recordDecision({
        decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'rpc-error', `chain-${nowMs}`),
        jobId: job.jobId,
        chainId: job.chainId,
        account: job.account,
        operator: job.operator,
        evaluatedAt: nowMs,
        blockNumber: null,
        outcome: 'rpc-error',
        observed: { stage: 'getChainId', message: String(error?.message ?? 'RPC error') },
        errorCode: 'RpcUnavailable'
      });
      store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
      return { outcome: 'rpc-error', decision, blockNumber: null };
    }
    assertAllowedChainId(liveChainId, { allowLocalTest });
    if (liveChainId !== job.chainId) {
      throw new Error(`RPC_CHAIN_MISMATCH: expected ${job.chainId}, got ${liveChainId}`);
    }

    // 4. Restart recovery: reconcile any existing pending_tx for this operator BEFORE issuing any new tx.
    const pending = store.getPendingTx(job.operator);
    if (pending) {
      const receipt = await withTransientRetry(() => adapter.getTransactionReceipt(pending.hash), retryOpts);
      if (!receipt) {
        const decision = store.recordDecision({
          decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-overlap', `pending-${nowMs}`),
          jobId: job.jobId,
          chainId: job.chainId,
          account: job.account,
          operator: job.operator,
          evaluatedAt: nowMs,
          blockNumber: null,
          outcome: 'blocked-overlap',
          observed: {
            pendingHash: pending.hash,
            pendingJobId: pending.jobId,
            pendingNonce: pending.nonce
          },
          txHash: pending.hash,
          errorCode: 'PendingTxAwaitingConfirmation'
        });
        store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
        return { outcome: 'blocked-overlap', decision, blockNumber: null };
      }

      // Receipt mined — clear pending slot and record reconciled decision without rebroadcasting.
      let afterState = null;
      try {
        afterState =
          job.kind === 'v1-auto-repay'
            ? await adapter.readV1State(job.account, job.operator, job.triggerParams)
            : await adapter.readV2State(job.account, job.operator, job.triggerParams);
      } catch {
        afterState = null;
      }
      store.clearPendingTx(job.operator, pending.hash);

      const events = adapter.parseEvents ? adapter.parseEvents(job.kind, receipt) : [];
      const reverted = receipt.status === 'reverted';
      const outcome = reverted ? 'paused-after-revert' : 'executed';
      const reconcileDecisionId = store.hasDecision(pending.decisionId)
        ? makeNonActionDecisionId(job.jobId, windowKey, outcome, `reconcile-${pending.hash}`)
        : pending.decisionId;

      if (reverted) {
        store.updateJobState(pending.jobId, 'paused-after-revert', nowMs);
      } else {
        store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
      }

      const decision = store.recordDecision({
        decisionId: reconcileDecisionId,
        jobId: pending.jobId,
        chainId: job.chainId,
        account: pending.account,
        operator: pending.operator,
        evaluatedAt: nowMs,
        blockNumber: receipt.blockNumber ?? null,
        outcome,
        observed: {
          reconciledAfterRestart: true,
          nonce: pending.nonce,
          gasUsed: receipt.gasUsed?.toString?.() ?? null
        },
        txHash: pending.hash,
        receiptStatus: receipt.status,
        beforeAfter: buildBeforeAfterSnapshot(job.kind, null, afterState, events),
        errorCode: reverted ? 'TransactionReverted' : null
      });
      return {
        outcome,
        reconciledAfterRestart: true,
        decision,
        blockNumber: receipt.blockNumber ?? null
      };
    }

    // 5. Read current on-chain state (with bounded transient RPC retries).
    let state;
    try {
      state = await withTransientRetry(
        () =>
          job.kind === 'v1-auto-repay'
            ? adapter.readV1State(job.account, job.operator, job.triggerParams)
            : adapter.readV2State(job.account, job.operator, job.triggerParams),
        retryOpts
      );
    } catch (error) {
      if (isTerminalError(error)) {
        const code = classifyRevertError(error) ?? 'ExecutionReverted';
        if (code === 'QuoteExpired' || code === 'PriceUnavailable') {
          const decision = store.recordDecision({
            decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-stale', `read-${nowMs}`),
            jobId: job.jobId,
            chainId: job.chainId,
            account: job.account,
            operator: job.operator,
            evaluatedAt: nowMs,
            blockNumber: null,
            outcome: 'blocked-stale',
            observed: { stage: 'readState', reason: code },
            errorCode: code
          });
          store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
          return { outcome: 'blocked-stale', decision, blockNumber: null };
        }
        throw error;
      }
      const decision = store.recordDecision({
        decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'rpc-error', `read-${nowMs}`),
        jobId: job.jobId,
        chainId: job.chainId,
        account: job.account,
        operator: job.operator,
        evaluatedAt: nowMs,
        blockNumber: null,
        outcome: 'rpc-error',
        observed: { stage: 'readState', message: String(error?.message ?? 'RPC read failed') },
        errorCode: 'RpcUnavailable'
      });
      store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
      return { outcome: 'rpc-error', decision, blockNumber: null };
    }

    const blockNumber = state.blockNumber ?? null;

    // 6. Identity & factory registration verification.
    assertAllowedOperatorAddress(job.operator, state.owner);
    if (getAddress(state.factoryRegisteredAccount) !== getAddress(job.account)) {
      throw new Error('UNREGISTERED_SENTINEL_ACCOUNT: account does not match factory registry');
    }

    // 7. On-chain grant authorization, revocation & expiry checks (NEVER extends grants!).
    const isRevoked =
      job.kind === 'v1-auto-repay'
        ? state.grant.expiry === 0n || (Number(state.grant.opsMask) & V1_REPAY_BIT) === 0
        : state.grant.expiry === 0n || state.grant.maxPerCall === 0n;

    if (isRevoked) {
      store.updateJobState(job.jobId, 'revoked', nowMs);
      const decision = store.recordDecision({
        decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-revoked', `grant-${nowMs}`),
        jobId: job.jobId,
        chainId: job.chainId,
        account: job.account,
        operator: job.operator,
        evaluatedAt: nowMs,
        blockNumber,
        outcome: 'blocked-revoked',
        observed: {
          grant: state.grant,
          owner: state.owner,
          transitionedJobState: 'revoked'
        },
        errorCode: 'OperatorNotAuthorized'
      });
      return { outcome: 'blocked-revoked', decision, blockNumber };
    }

    if (BigInt(nowSec) >= BigInt(state.grant.expiry)) {
      store.updateJobState(job.jobId, 'expired', nowMs);
      const decision = store.recordDecision({
        decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-expired', `expiry-${nowMs}`),
        jobId: job.jobId,
        chainId: job.chainId,
        account: job.account,
        operator: job.operator,
        evaluatedAt: nowMs,
        blockNumber,
        outcome: 'blocked-expired',
        observed: {
          nowSec,
          grantExpiry: state.grant.expiry.toString(),
          grantRemaining: state.grant.remaining.toString(),
          transitionedJobState: 'expired'
        },
        errorCode: 'OperatorExpired'
      });
      return { outcome: 'blocked-expired', decision, blockNumber };
    }

    // 8. Oracle / quote freshness check (fail closed to blocked-stale when age >= maxAge).
    const maxAgeSec = config.oracleMaxAgeSec ?? ORACLE_MAX_AGE_SEC;
    if (job.kind === 'v1-auto-repay') {
      const colAge = nowSec - Number(state.collateralQuote.timestamp);
      const debtAge = nowSec - Number(state.debtQuote.timestamp);
      const stale =
        !state.collateralQuote.fresh ||
        !state.debtQuote.fresh ||
        state.collateralQuote.timestamp === 0n ||
        state.debtQuote.timestamp === 0n ||
        colAge >= maxAgeSec ||
        debtAge >= maxAgeSec;
      if (stale) {
        const decision = store.recordDecision({
          decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-stale', `oracle-${nowMs}`),
          jobId: job.jobId,
          chainId: job.chainId,
          account: job.account,
          operator: job.operator,
          evaluatedAt: nowMs,
          blockNumber,
          outcome: 'blocked-stale',
          observed: {
            collateralAgeSec: colAge,
            debtAgeSec: debtAge,
            collateralFresh: state.collateralQuote.fresh,
            debtFresh: state.debtQuote.fresh,
            maxAgeSec
          },
          errorCode: 'QuoteExpired'
        });
        store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
        return { outcome: 'blocked-stale', decision, blockNumber };
      }
    } else {
      const effectiveMaxAge = Math.min(Number(state.quote.maxAge || BigInt(maxAgeSec)), maxAgeSec);
      const quoteAge = nowSec - Number(state.quote.timestamp);
      if (state.quote.timestamp === 0n || quoteAge >= effectiveMaxAge || quoteAge < -300) {
        const decision = store.recordDecision({
          decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-stale', `quote-${nowMs}`),
          jobId: job.jobId,
          chainId: job.chainId,
          account: job.account,
          operator: job.operator,
          evaluatedAt: nowMs,
          blockNumber,
          outcome: 'blocked-stale',
          observed: {
            quoteTimestamp: state.quote.timestamp.toString(),
            quoteAgeSec: quoteAge,
            effectiveMaxAgeSec: effectiveMaxAge
          },
          errorCode: 'QuoteExpired'
        });
        store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
        return { outcome: 'blocked-stale', decision, blockNumber };
      }
    }

    // 9. Deterministic trigger, budget & policy checks + calldata construction.
    let actionKind;
    let actionArgs = null;
    let observedPre = {};

    if (job.kind === 'v1-auto-repay') {
      actionKind = 'autoRepay';
      observedPre = {
        autoRepayTriggerBps: state.autoRepayTriggerBps,
        currentLtvBps: state.currentLtvBps,
        grantRemaining: state.grant.remaining.toString()
      };
      if (state.grant.remaining === 0n) {
        const decision = store.recordDecision({
          decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-budget', `budget-${nowMs}`),
          jobId: job.jobId,
          chainId: job.chainId,
          account: job.account,
          operator: job.operator,
          evaluatedAt: nowMs,
          blockNumber,
          outcome: 'blocked-budget',
          observed: observedPre,
          errorCode: 'BudgetExceeded'
        });
        store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
        return { outcome: 'blocked-budget', decision, blockNumber };
      }
      const requiredLtv = Math.max(
        state.autoRepayTriggerBps,
        Number(job.triggerParams?.minLtvBps ?? 0)
      );
      if (state.autoRepayTriggerBps === 0 || state.currentLtvBps < requiredLtv) {
        const decision = store.recordDecision({
          decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'no-op', `ltv-${nowMs}`),
          jobId: job.jobId,
          chainId: job.chainId,
          account: job.account,
          operator: job.operator,
          evaluatedAt: nowMs,
          blockNumber,
          outcome: 'no-op',
          observed: { ...observedPre, requiredLtvBps: requiredLtv, reason: 'TriggerNotMet' },
          errorCode: null
        });
        store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
        return { outcome: 'no-op', decision, blockNumber };
      }
    } else {
      actionKind = 'swapExactIn';
      const params = job.triggerParams ?? {};
      const amountIn = BigInt(params.amountInRaw ?? state.amountIn);
      const requestedSlippageBps = Number(params.slippageBps ?? 50);
      const policyLimitBps = config.policyMaxSlippageBps ?? POLICY_MAX_SLIPPAGE_BPS;
      const minOut =
        params.minOutRaw !== undefined
          ? BigInt(params.minOutRaw)
          : (state.quote.expectedOut * BigInt(10_000 - requestedSlippageBps)) / 10_000n;
      const effectiveSlippageBps = computeSlippageBps(state.quote.expectedOut, minOut);
      const deadlineSec =
        params.deadlineSec !== undefined
          ? BigInt(params.deadlineSec)
          : BigInt(nowSec + Number(params.deadlineOffsetSec ?? 300));

      observedPre = {
        tokenIn: state.tokenIn,
        tokenOut: state.tokenOut,
        amountIn: amountIn.toString(),
        expectedOut: state.quote.expectedOut.toString(),
        floorOut: state.quote.floorOut.toString(),
        minOut: minOut.toString(),
        effectiveSlippageBps,
        policyLimitBps,
        balanceIn: state.balanceIn.toString(),
        grantRemaining: state.grant.remaining.toString(),
        grantMaxPerCall: state.grant.maxPerCall.toString()
      };

      // Check policy slippage & floor bounds before trigger/simulation.
      if (
        requestedSlippageBps > policyLimitBps ||
        effectiveSlippageBps > policyLimitBps ||
        minOut < state.quote.floorOut
      ) {
        const decision = store.recordDecision({
          decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-policy', `slippage-${nowMs}`),
          jobId: job.jobId,
          chainId: job.chainId,
          account: job.account,
          operator: job.operator,
          evaluatedAt: nowMs,
          blockNumber,
          outcome: 'blocked-policy',
          observed: observedPre,
          errorCode: 'ExecutionPolicyDenied'
        });
        store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
        return { outcome: 'blocked-policy', decision, blockNumber };
      }

      // Check budget bounds (grant remaining, maxPerCall, account balance).
      if (
        state.grant.remaining === 0n ||
        amountIn > state.grant.remaining ||
        amountIn > state.grant.maxPerCall ||
        amountIn > state.balanceIn
      ) {
        const decision = store.recordDecision({
          decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-budget', `budget-${nowMs}`),
          jobId: job.jobId,
          chainId: job.chainId,
          account: job.account,
          operator: job.operator,
          evaluatedAt: nowMs,
          blockNumber,
          outcome: 'blocked-budget',
          observed: observedPre,
          errorCode: amountIn > state.balanceIn ? 'InsufficientInput' : 'BudgetExceeded'
        });
        store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
        return { outcome: 'blocked-budget', decision, blockNumber };
      }

      // Check deterministic opportunity/drift trigger threshold.
      const minExpectedOut =
        params.minExpectedOutRaw !== undefined ? BigInt(params.minExpectedOutRaw) : null;
      const maxExpectedOut =
        params.maxExpectedOutRaw !== undefined ? BigInt(params.maxExpectedOutRaw) : null;
      if (
        (minExpectedOut !== null && state.quote.expectedOut < minExpectedOut) ||
        (maxExpectedOut !== null && state.quote.expectedOut > maxExpectedOut)
      ) {
        const decision = store.recordDecision({
          decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'no-op', `quote-${nowMs}`),
          jobId: job.jobId,
          chainId: job.chainId,
          account: job.account,
          operator: job.operator,
          evaluatedAt: nowMs,
          blockNumber,
          outcome: 'no-op',
          observed: {
            ...observedPre,
            minExpectedOut: minExpectedOut?.toString() ?? null,
            maxExpectedOut: maxExpectedOut?.toString() ?? null,
            reason: 'TriggerThresholdNotMet'
          },
          errorCode: null
        });
        store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
        return { outcome: 'no-op', decision, blockNumber };
      }

      actionArgs = { tokenIn: state.tokenIn, amountIn, minOut, deadline: deadlineSec };
    }

    // 10. Simulate via eth_call (never retry terminal contract denials!).
    let simResult;
    try {
      simResult = await withTransientRetry(
        () =>
          job.kind === 'v1-auto-repay'
            ? adapter.simulateV1AutoRepay(job.account, job.operator)
            : adapter.simulateV2Swap(job.account, job.operator, actionArgs),
        retryOpts
      );
    } catch (error) {
      const code = classifyRevertError(error);
      if (code === 'OperatorNotAuthorized') {
        store.updateJobState(job.jobId, 'revoked', nowMs);
        const decision = store.recordDecision({
          decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-revoked', `sim-${nowMs}`),
          jobId: job.jobId,
          chainId: job.chainId,
          account: job.account,
          operator: job.operator,
          evaluatedAt: nowMs,
          blockNumber,
          outcome: 'blocked-revoked',
          observed: { ...observedPre, stage: 'simulate', transitionedJobState: 'revoked' },
          errorCode: code
        });
        return { outcome: 'blocked-revoked', decision, blockNumber };
      }
      if (code === 'OperatorExpired') {
        store.updateJobState(job.jobId, 'expired', nowMs);
        const decision = store.recordDecision({
          decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-expired', `sim-${nowMs}`),
          jobId: job.jobId,
          chainId: job.chainId,
          account: job.account,
          operator: job.operator,
          evaluatedAt: nowMs,
          blockNumber,
          outcome: 'blocked-expired',
          observed: { ...observedPre, stage: 'simulate', transitionedJobState: 'expired' },
          errorCode: code
        });
        return { outcome: 'blocked-expired', decision, blockNumber };
      }
      if (code === 'ExecutionPolicyDenied' || code === 'SlippageExceeded' || code === 'SlippageLimit') {
        const decision = store.recordDecision({
          decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-policy', `sim-${nowMs}`),
          jobId: job.jobId,
          chainId: job.chainId,
          account: job.account,
          operator: job.operator,
          evaluatedAt: nowMs,
          blockNumber,
          outcome: 'blocked-policy',
          observed: { ...observedPre, stage: 'simulate' },
          errorCode: code
        });
        store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
        return { outcome: 'blocked-policy', decision, blockNumber };
      }
      if (code === 'QuoteExpired' || code === 'PriceUnavailable') {
        const decision = store.recordDecision({
          decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-stale', `sim-${nowMs}`),
          jobId: job.jobId,
          chainId: job.chainId,
          account: job.account,
          operator: job.operator,
          evaluatedAt: nowMs,
          blockNumber,
          outcome: 'blocked-stale',
          observed: { ...observedPre, stage: 'simulate' },
          errorCode: code
        });
        store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
        return { outcome: 'blocked-stale', decision, blockNumber };
      }
      if (code === 'BudgetExceeded' || code === 'ExceedsOperatorLimit' || code === 'InsufficientInput') {
        const decision = store.recordDecision({
          decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-budget', `sim-${nowMs}`),
          jobId: job.jobId,
          chainId: job.chainId,
          account: job.account,
          operator: job.operator,
          evaluatedAt: nowMs,
          blockNumber,
          outcome: 'blocked-budget',
          observed: { ...observedPre, stage: 'simulate' },
          errorCode: code
        });
        store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
        return { outcome: 'blocked-budget', decision, blockNumber };
      }
      if (code === 'TriggerNotMet') {
        const decision = store.recordDecision({
          decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'no-op', `sim-${nowMs}`),
          jobId: job.jobId,
          chainId: job.chainId,
          account: job.account,
          operator: job.operator,
          evaluatedAt: nowMs,
          blockNumber,
          outcome: 'no-op',
          observed: { ...observedPre, stage: 'simulate', reason: code },
          errorCode: null
        });
        store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
        return { outcome: 'no-op', decision, blockNumber };
      }

      const decision = store.recordDecision({
        decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'rpc-error', `sim-${nowMs}`),
        jobId: job.jobId,
        chainId: job.chainId,
        account: job.account,
        operator: job.operator,
        evaluatedAt: nowMs,
        blockNumber,
        outcome: 'rpc-error',
        observed: { ...observedPre, stage: 'simulate', message: String(error?.message ?? 'Simulation error') },
        errorCode: code ?? 'RpcUnavailable'
      });
      store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
      return { outcome: 'rpc-error', decision, blockNumber };
    }

    // 11. Deterministic decisionId idempotency check (prevents duplicate tx submission across ticks/restarts).
    const canonicalCalldata =
      job.kind === 'v2-bounded-swap'
        ? encodeFunctionData({
            abi: [
              {
                type: 'function',
                name: 'swapExactIn',
                inputs: [
                  { name: 'tokenIn', type: 'address' },
                  { name: 'amountIn', type: 'uint256' },
                  { name: 'minOut', type: 'uint256' },
                  { name: 'deadline', type: 'uint64' }
                ],
                outputs: [{ name: 'amountOut', type: 'uint256' }],
                stateMutability: 'nonpayable'
              }
            ],
            functionName: 'swapExactIn',
            // Normalize deadline to windowKey for idempotency so retries in the same window collide deterministically.
            args: [actionArgs.tokenIn, actionArgs.amountIn, actionArgs.minOut, BigInt(windowKey)]
          })
        : simResult.calldata;

    const decisionId = computeDecisionId(job.jobId, windowKey, actionKind, canonicalCalldata);
    if (store.hasDecision(decisionId)) {
      const dupDecision = store.recordDecision({
        decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-duplicate', `${decisionId}-${nowMs}`),
        jobId: job.jobId,
        chainId: job.chainId,
        account: job.account,
        operator: job.operator,
        evaluatedAt: nowMs,
        blockNumber,
        outcome: 'blocked-duplicate',
        observed: { ...observedPre, duplicateOf: decisionId, windowKey },
        errorCode: 'DuplicateDecision'
      });
      store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
      return { outcome: 'blocked-duplicate', duplicateOf: decisionId, decision: dupDecision, blockNumber };
    }

    // 12. Gas & fee ceiling check.
    const { gasLimit, gasPrice, operatorBalance } = await withTransientRetry(
      () => adapter.getGasAndBalance(job.operator, { to: job.account, data: simResult.calldata }),
      retryOpts
    );
    const estimatedFee = BigInt(gasLimit) * BigInt(gasPrice);
    if (
      BigInt(gasPrice) > BigInt(config.maxGasPriceWei) ||
      estimatedFee > BigInt(config.maxFeeWei) ||
      estimatedFee > BigInt(operatorBalance)
    ) {
      const decision = store.recordDecision({
        decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-budget', `gas-${nowMs}`),
        jobId: job.jobId,
        chainId: job.chainId,
        account: job.account,
        operator: job.operator,
        evaluatedAt: nowMs,
        blockNumber,
        outcome: 'blocked-budget',
        observed: {
          ...observedPre,
          gasLimit: gasLimit.toString(),
          gasPrice: gasPrice.toString(),
          estimatedFee: estimatedFee.toString(),
          operatorBalance: operatorBalance.toString()
        },
        errorCode: 'GasBudgetExceeded'
      });
      store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
      return { outcome: 'blocked-budget', decision, blockNumber };
    }

    // Dry-run mode exits cleanly here after full simulation & gas validation.
    if (!config.execute) {
      const decision = store.recordDecision({
        decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'simulated', `dryrun-${nowMs}`),
        jobId: job.jobId,
        chainId: job.chainId,
        account: job.account,
        operator: job.operator,
        evaluatedAt: nowMs,
        blockNumber,
        outcome: 'simulated',
        observed: {
          ...observedPre,
          simulatedOutput: (simResult.amount ?? simResult.amountOut ?? 0n).toString(),
          gasLimit: gasLimit.toString(),
          gasPrice: gasPrice.toString(),
          estimatedFee: estimatedFee.toString()
        },
        errorCode: null
      });
      store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
      return { outcome: 'simulated', decision, blockNumber };
    }

    // 13. Dual-RPC nonce parity check before reserving single-slot pending tx.
    const { pendingNonce, latestNonce, witnessLatestNonce } = await withTransientRetry(
      () => adapter.getDualNonces(job.operator),
      retryOpts
    );
    if (pendingNonce !== latestNonce || latestNonce !== witnessLatestNonce) {
      const decision = store.recordDecision({
        decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-overlap', `nonce-${nowMs}`),
        jobId: job.jobId,
        chainId: job.chainId,
        account: job.account,
        operator: job.operator,
        evaluatedAt: nowMs,
        blockNumber,
        outcome: 'blocked-overlap',
        observed: { pendingNonce, latestNonce, witnessLatestNonce },
        errorCode: 'NonceParityMismatch'
      });
      store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
      return { outcome: 'blocked-overlap', decision, blockNumber };
    }

    // 14. Final pre-sign chain guard, local sign, immediate SQLite reservation BEFORE broadcast.
    assertAllowedChainId(liveChainId, { allowLocalTest });
    const { rawTx, hash } = await adapter.signTransaction({
      to: job.account,
      data: simResult.calldata,
      nonce: pendingNonce,
      gasPrice,
      gasLimit,
      chainId: liveChainId
    });

    const reservation = store.reservePendingTx({
      operator: job.operator,
      jobId: job.jobId,
      decisionId,
      chainId: liveChainId,
      account: job.account,
      hash,
      nonce: pendingNonce,
      rawCalldataHash: keccak256(simResult.calldata),
      createdAt: nowMs
    });
    if (!reservation.reserved) {
      const decision = store.recordDecision({
        decisionId: makeNonActionDecisionId(job.jobId, windowKey, 'blocked-overlap', `slot-${nowMs}`),
        jobId: job.jobId,
        chainId: job.chainId,
        account: job.account,
        operator: job.operator,
        evaluatedAt: nowMs,
        blockNumber,
        outcome: 'blocked-overlap',
        observed: { existingPendingHash: reservation.existing.hash },
        errorCode: 'OperatorPendingTxLocked'
      });
      store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
      return { outcome: 'blocked-overlap', decision, blockNumber };
    }

    // 15. Broadcast signed tx & wait for confirmation.
    await adapter.sendRawTransaction(rawTx, hash, liveChainId);
    const receipt = await adapter.waitForTransactionReceipt(hash);

    // 16. Read post-execution balances/grant & clear pending slot.
    let afterState = null;
    try {
      afterState =
        job.kind === 'v1-auto-repay'
          ? await adapter.readV1State(job.account, job.operator, job.triggerParams)
          : await adapter.readV2State(job.account, job.operator, job.triggerParams);
    } catch {
      afterState = null;
    }

    store.clearPendingTx(job.operator, hash);

    const events = adapter.parseEvents ? adapter.parseEvents(job.kind, receipt) : [];
    const reverted = receipt.status === 'reverted';
    const outcome = reverted ? 'paused-after-revert' : 'executed';

    if (reverted) {
      store.updateJobState(job.jobId, 'paused-after-revert', nowMs);
    } else {
      store.scheduleNextRun(job.jobId, nowMs, job.intervalSec);
    }

    const decision = store.recordDecision({
      decisionId,
      jobId: job.jobId,
      chainId: job.chainId,
      account: job.account,
      operator: job.operator,
      evaluatedAt: nowMs,
      blockNumber: receipt.blockNumber ?? blockNumber,
      outcome,
      observed: {
        ...observedPre,
        nonce: pendingNonce,
        gasLimit: gasLimit.toString(),
        gasPrice: gasPrice.toString(),
        gasUsed: receipt.gasUsed?.toString?.() ?? null
      },
      txHash: hash,
      receiptStatus: receipt.status,
      beforeAfter: buildBeforeAfterSnapshot(job.kind, state, afterState, events),
      errorCode: reverted ? 'TransactionReverted' : null
    });

    return { outcome, decision, txHash: hash, receipt, blockNumber: receipt.blockNumber ?? blockNumber };
  } finally {
    store.releaseLease(job.account, job.jobId, leaseOwner);
  }
}
