import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { openRunner, INTERVAL_SECONDS } from './runner.mjs';

const HELP = `node services/runner/cli.mjs <command>
  demo                         Read and simulate the SDK's public X Layer testnet demo scope
  demo --recorded              Replay the observed public testnet no-action decision offline
  demo --historical            Replay a verified historical testnet trigger into an in-memory proposal
  enroll ACCOUNT OWNER OPERATOR [MINUTES | --plan FILE]
                               Verify an existing testnet lending account and schedule checks
  tick                         Evaluate due accounts once
  watch                        Run the scheduler without an HTTP listener
  serve                        Monitor on schedule, serve GET /v1/status on 127.0.0.1:8789
  status                       Show aggregate local service status
  snapshot ACCOUNT             Export the last twenty decisions for one registered account
  proposal ID                  Inspect exact observed grant, asset, raw amount and block
  review ID                    Revalidate a proposal and record human review; sends no transaction
  pause|resume|stop ACCOUNT     Change the local monitoring schedule

SENTINEL_RUNNER_DB selects the SQLite file. The default is ~/.local/state/peridot-runner/runner.sqlite.
SENTINEL_RUNNER_PORT overrides 8789; SENTINEL_RUNNER_WEB_CONTROL=1 enables signed control.
`;
function print(value) { console.log(JSON.stringify(value,null,2)); }

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (!cmd || cmd === '--help') { console.log(HELP); return; }
  process.umask(0o077);
  const observe = async (...args) => (await import('./chain.mjs')).observe(...args);
  if (cmd === 'demo') {
    if (['--recorded','--historical'].includes(args[0])) {
      print(await (await import('./recorded.mjs')).recordedDemo(args[0] === '--historical'));
      return;
    }
    const {demoScope} = await import('./chain.mjs');
    print({ chainId:1952, mode:'proposal-only', scope:demoScope, observation:await observe(demoScope) });
    return;
  }
  const store = openRunner(process.env.SENTINEL_RUNNER_DB || join(homedir(),'.local/state/peridot-runner/runner.sqlite'));
  try {
    if (cmd === 'status') print(store.health());
    else if (cmd === 'snapshot') {
      const row = store.snapshot(args[0]);
      if (!row) throw Error('Account has no local enrollment');
      print(row);
    } else if (cmd === 'proposal') {
      const row = store.proposal(args[0]);
      if (!row) throw Error('Unknown proposal');
      print(row);
    } else if (cmd === 'review') print(await store.review(args[0],observe));
    else if (['pause','resume','stop'].includes(cmd)) {
      print(await store.setStatus(args[0],{pause:'paused',resume:'monitoring',stop:'stopped'}[cmd],observe));
    } else if (cmd === 'enroll') {
      const [account,owner,operator,schedule,file] = args;
      const config = { account,owner,operator };
      if (schedule === '--plan') {
        const { validatePortfolioConfig,portfolioConfigHash } = await import('../../packages/strategy-sdk/portfolio.ts');
        const plan = validatePortfolioConfig(JSON.parse(await readFile(file,'utf8')));
        const { runtimeChoice, autonomyMode, monitoringSchedule } = plan.management;
        const mode = monitoringSchedule?.mode ?? (autonomyMode === 'advisory-monitoring' ? 'advisory' : autonomyMode);
        if (runtimeChoice !== 'deterministic-runner' || !['advisory','approval-required'].includes(mode)) {
          throw Error('This runner accepts deterministic advisory or approval-required monitoring plans only');
        }
        Object.assign(config, {intervalMinutes: monitoringSchedule?.intervalMinutes, mode, portfolioHash: portfolioConfigHash(plan)});
      } else if (schedule !== undefined) config.intervalMinutes = Number(schedule);
      print(await store.enroll(config,observe));
    } else if (cmd === 'tick') {
      await store.tick(observe);
      print(store.health());
    } else if (cmd === 'serve' || cmd === 'watch') {
      let server;
      if (cmd === 'serve') {
        const {createConfiguredRunnerServer} = await import('./server.mjs');
        const port = Number(process.env.SENTINEL_RUNNER_PORT || '8789');
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid runner port');
        server = await createConfiguredRunnerServer(store);
        await new Promise((resolve,reject) => {
          server.once('error',reject);
          server.listen(port,'127.0.0.1',resolve);
        });
        console.log(`Read-only monitoring status at http://127.0.0.1:${port}/v1/status`);
      }
      let stopping = false, wake;
      function stop() { stopping = true; wake?.(); server?.close(); }
      process.once('SIGTERM',stop);
      process.once('SIGINT',stop);
      try {
        while (!stopping) {
          await store.tick(observe);
          if (!stopping) await new Promise(resolve => {
            const timer = setTimeout(resolve,INTERVAL_SECONDS*1000);
            wake = () => {clearTimeout(timer); resolve();};
          });
        }
      } finally { server?.close(); }
    } else throw Error('Unknown command. Run with --help');
  } finally { store.close(); }
}
main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Runner failed');
  process.exitCode = 1;
});
