import {
  assertAllowedChainId,
  loadRunnerConfig,
  loadTestnetManifests
} from './config.mjs';
import { createViemChainAdapter } from './evaluator.mjs';
import { createRunnerService } from './service.mjs';
import { RunnerStore } from './store.mjs';

function parseFlag(argv, name) {
  const prefix = `--${name}=`;
  const found = argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

function printJson(value) {
  console.log(JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
}

async function main() {
  const argv = process.argv.slice(2);
  const command = argv[0] ?? 'serve';
  const config = loadRunnerConfig(process.env, argv);
  assertAllowedChainId(config.chainId, { allowLocalTest: config.allowLocalTest });

  const store = new RunnerStore(config.stateDir, { allowLocalTest: config.allowLocalTest });

  try {
    if (command === 'register-job') {
      const jobId = parseFlag(argv, 'id');
      const kind = parseFlag(argv, 'kind');
      const account = parseFlag(argv, 'account');
      const operator = parseFlag(argv, 'operator') ?? config.operatorAddress;
      const intervalSec = Number(parseFlag(argv, 'interval') ?? '30');
      const portfolioHash = parseFlag(argv, 'portfolio-hash');
      const paramsRaw = parseFlag(argv, 'params') ?? '{}';
      const jobChainId = Number(parseFlag(argv, 'chain-id') ?? config.chainId);

      const job = store.registerJob({
        jobId,
        chainId: jobChainId,
        kind,
        account,
        operator,
        portfolioHash,
        triggerParams: JSON.parse(paramsRaw),
        intervalSec,
        state: 'active'
      });
      printJson({ registered: true, job });
      return;
    }

    if (command === 'pause-job' || command === 'resume-job') {
      const jobId = parseFlag(argv, 'id');
      if (!jobId) throw new Error('Missing --id=<jobId>');
      const targetState = command === 'pause-job' ? 'paused' : 'active';
      const existing = store.getJob(jobId);
      if (!existing) throw new Error(`Job not found: ${jobId}`);
      const updated = store.updateJobState(jobId, targetState);
      printJson({ updated: true, job: updated });
      return;
    }

    if (command === 'status') {
      printJson({
        chainId: config.chainId,
        execute: config.execute,
        stateDir: config.stateDir,
        counts: store.getJobCounts(),
        jobs: store.listJobs(),
        recentDecisions: store.listDecisions({ limit: 20 })
      });
      return;
    }

    const manifests = loadTestnetManifests();
    const adapter = createViemChainAdapter({
      primaryRpcUrl: config.primaryRpcUrl,
      witnessRpcUrl: config.witnessRpcUrl,
      chainId: config.chainId,
      allowLocalTest: config.allowLocalTest,
      manifests,
      signer: config.signer
    });

    const service = createRunnerService({ config, store, adapter });

    if (command === 'once') {
      const results = await service.tickOnce();
      printJson({
        chainId: config.chainId,
        execute: config.execute,
        evaluated: results.length,
        results: results.map((r) => ({
          jobId: r.jobId,
          outcome: r.outcome,
          txHash: r.txHash ?? r.decision?.txHash ?? null,
          errorCode: r.decision?.errorCode ?? null,
          blockNumber: r.blockNumber ?? null
        }))
      });
      return;
    }

    if (command === 'serve') {
      const bound = await service.start();
      printJson({
        started: true,
        service: 'peridot-automation-runner',
        executionModel: 'deterministic-onchain-bounded',
        chainId: config.chainId,
        execute: config.execute,
        http: `http://${bound.host}:${bound.port}`
      });

      await new Promise((resolve) => {
        const shutdown = async () => {
          process.off('SIGINT', shutdown);
          process.off('SIGTERM', shutdown);
          await service.stop();
          resolve();
        };
        process.once('SIGINT', shutdown);
        process.once('SIGTERM', shutdown);
      });
      return;
    }

    throw new Error(`Unknown command: ${command}`);
  } finally {
    store.close();
  }
}

main().catch((error) => {
  console.error(error?.message ?? 'Peridot automation runner failed');
  process.exitCode = 1;
});
