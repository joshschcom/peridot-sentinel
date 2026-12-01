import { setTimeout as sleep } from 'node:timers/promises';
import { assertAllowedChainId } from './config.mjs';
import { evaluateJob } from './evaluator.mjs';
import { createRunnerHttpServer } from './http.mjs';

export function createRunnerService({
  config,
  store,
  adapter,
  sleepFn = sleep,
  nowFn = () => Date.now()
}) {
  assertAllowedChainId(config.chainId, { allowLocalTest: config.allowLocalTest });

  const startedAtMs = nowFn();
  const runtime = {
    startedAtMs,
    heartbeatAt: new Date(startedAtMs).toISOString(),
    phase: 'starting',
    cycles: 0,
    lastEvaluatedAt: null,
    lastOutcome: null,
    nextRunAt: null,
    rpcHeadBlock: null
  };

  const stopController = new AbortController();
  const httpServer = createRunnerHttpServer({
    store,
    getRuntimeState: () => ({ ...runtime }),
    config
  });

  let loopPromise = null;

  async function tickOnce() {
    const tickNow = nowFn();
    runtime.cycles += 1;
    runtime.phase = 'evaluating';
    runtime.heartbeatAt = new Date(tickNow).toISOString();

    try {
      const head = await adapter.getBlockNumber();
      if (head !== null && head !== undefined) {
        runtime.rpcHeadBlock = head;
      }
    } catch {
      // Keep last known block if head read transiently fails; evaluator handles retries.
    }

    const dueJobs = store.listDueJobs(tickNow);
    const results = [];

    for (const job of dueJobs) {
      if (stopController.signal.aborted) break;
      const result = await evaluateJob({
        job,
        store,
        adapter,
        config,
        nowMs: nowFn(),
        leaseOwner: `service-${process.pid}`,
        sleepFn
      });
      results.push({ jobId: job.jobId, ...result });
      runtime.lastEvaluatedAt = new Date(nowFn()).toISOString();
      runtime.lastOutcome = result.outcome;
      if (result.blockNumber !== null && result.blockNumber !== undefined) {
        runtime.rpcHeadBlock = result.blockNumber;
      }
    }

    runtime.heartbeatAt = new Date(nowFn()).toISOString();
    runtime.phase = 'waiting';
    runtime.nextRunAt = new Date(nowFn() + config.tickMs).toISOString();
    return results;
  }

  async function start() {
    const bound = await httpServer.listen();
    loopPromise = (async () => {
      while (!stopController.signal.aborted) {
        try {
          await tickOnce();
        } catch (error) {
          runtime.phase = 'degraded';
          runtime.lastOutcome = 'tick-error';
          runtime.heartbeatAt = new Date(nowFn()).toISOString();
          if (String(error?.message ?? '').startsWith('MAINNET_FORBIDDEN')) {
            stopController.abort();
            throw error;
          }
        }
        if (stopController.signal.aborted) break;
        await sleep(config.tickMs, undefined, { signal: stopController.signal }).catch((err) => {
          if (!stopController.signal.aborted) throw err;
        });
      }
    })();
    return bound;
  }

  async function stop() {
    stopController.abort();
    if (loopPromise) {
      await loopPromise.catch(() => undefined);
    }
    await httpServer.close();
  }

  return {
    tickOnce,
    start,
    stop,
    getRuntimeState: () => ({ ...runtime })
  };
}
