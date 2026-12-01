# Peridot Sentinel Continuous Automation Runner (X Layer Testnet 1952 Only)

Deterministic, browser-independent automation daemon for Peridot Sentinel accounts on **X Layer Testnet (`chainId: 1952`)**.

> **Honest Scope & Security Boundary**
> - **Pure deterministic execution loop:** This runner executes owner-configured deterministic rules (`v1-auto-repay` and `v2-bounded-swap`) against on-chain state and on-chain policy circuits. It holds **zero LLM API keys** and does **not** perform continuous autonomous LLM reasoning.
> - **Testnet `1952` ONLY — Mainnet `196` is hard-refused:** `chainId === 196` is rejected at startup/config load, job registration, live RPC verification, and immediately before every local sign and broadcast call.
> - **Restricted revocable operator key only:** Refuses the deployer/owner address (`0x8C17…5D67`) and any Sentinel account `owner()`. Requires a dedicated revocable testnet operator key loaded from `RUNNER_OPERATOR_KEY_FILE` (mode `0600`/`0400`) or `KEEPER_TESTNET_OPERATOR_KEY` (testnet-only). Never prints or logs private keys.
> - **Never extends grants:** When an operator grant is revoked or expired on-chain, the runner immediately transitions the job to `revoked` or `expired`, records the decision with on-chain proof, and halts further execution.

## Architecture

- **Persistent SQLite State (`node:sqlite`, dir `0700`, db `0600`, WAL mode):**
  - `jobs`: persisted strategy definitions (`jobId`, `chainId`, `kind`, `account`, `operator`, `portfolioHash`, `triggerParamsJson`, `intervalSec`, `state`, `nextRunAt`, `lastEvaluatedAt`).
  - `leases`: atomic per-`(account, jobId)` TTL lease lock (`BEGIN IMMEDIATE`) preventing overlapping ticks.
  - `decisions`: structured audit log with `UNIQUE` deterministic `decisionId = keccak256(jobId, windowKey, actionKind, calldata)` for idempotency across retries and restarts, plus append-only `decisions.ndjson` (mode `0600`).
  - `pending_txs`: single-slot per-operator transaction reservation persisted **before** `eth_sendRawTransaction` after checking dual-RPC nonce parity (`testrpc.xlayer.tech` & `xlayertestrpc.okx.com`). Reconciled on restart before issuing any new transaction.
- **Pre-Sign Validation Pipeline:**
  1. Re-verify `chainId === 1952` (or explicit local test `31337`) on live RPC.
  2. Reconcile any existing `pending_txs` entry before evaluating new actions.
  3. Verify `operator !== account.owner()` and factory registration.
  4. Verify on-chain grant status (revoked -> `revoked`, expired -> `expired`, exhausted -> `blocked-budget`).
  5. Verify oracle/quote freshness (`< 86400s`; stale -> fail closed to `blocked-stale`).
  6. Evaluate deterministic trigger + policy bounds (`slippageBps <= 100`, `minOut >= floorOut`).
  7. Run `eth_call` simulation (never retries terminal contract denials; bounded max 3 retries with `1s/2s/4s` backoff ONLY for transient RPC errors).
  8. Check deterministic `decisionId` idempotency, gas price (`<= 1 gwei`), fee ceiling (`<= 0.001 OKB`), and dual-RPC nonce parity.
  9. Sign legacy tx (`value: 0`), persist `pending_txs`, broadcast, wait for confirmation, and record before/after state. Mined reverts transition the job to `paused-after-revert`.

## Read-Only Loopback HTTP API (`127.0.0.1:8788`)

All endpoints accept `GET` only (`405` otherwise) and return `Cache-Control: no-store`:

- `GET /v1/health` — `heartbeatAt`, `uptimeSec`, `chainId`, `activeJobs`, `pausedJobs`, `revokedJobs`, `expiredJobs`, `pausedAfterRevertJobs`, `lastEvaluatedAt`, `nextRunAt`, `rpcHeadBlock`
- `GET /v1/jobs` — persisted jobs (`?state=active|paused|revoked|expired|paused-after-revert`)
- `GET /v1/decisions?jobId=<id>&limit=1..100` — structured evaluation and execution audit records
- `GET /v1/status` & `GET /v1/activity?limit=1..100` — backwards-compatible `services/keeper` routes

## CLI Usage

```sh
# 1. Register a testnet 1952 job (v1 auto-repay or v2 bounded swap)
RUNNER_CHAIN_ID=1952 node services/automation-runner/src/cli.mjs register-job \
  --id=testnet-v2-swap-01 \
  --kind=v2-bounded-swap \
  --account=0x7dC8DD13f3C73DaeecAa37cB1f321A08AF741b5f \
  --operator=0x<REVOCABLE_TESTNET_OPERATOR> \
  --interval=30 \
  --params='{"amountInRaw":"100000000000000000","slippageBps":50,"minExpectedOutRaw":"7500000"}'

# 2. Dry-run single evaluation (default, zero txs sent)
RUNNER_CHAIN_ID=1952 node services/automation-runner/src/cli.mjs once

# 3. Continuous daemon (dry-run by default; add --execute with mode-600 key file to broadcast on 1952)
RUNNER_CHAIN_ID=1952 \
RUNNER_OPERATOR_KEY_FILE=/etc/peridot/d9-operator.key \
node services/automation-runner/src/cli.mjs serve --execute

# 4. Inspect status or pause/resume a job
node services/automation-runner/src/cli.mjs status
node services/automation-runner/src/cli.mjs pause-job --id=testnet-v2-swap-01
node services/automation-runner/src/cli.mjs resume-job --id=testnet-v2-swap-01
```

## DigitalOcean Systemd Deployment (Testnet 1952)

Designed to run alongside `ops/price-refresher/` on Ubuntu 24.04 with Node 22+:

```sh
mkdir -p /opt/peridot-runner /var/lib/peridot-runner /etc/peridot
chown -R peridot:peridot /opt/peridot-runner /var/lib/peridot-runner
chmod 700 /var/lib/peridot-runner /etc/peridot
# Place dedicated revocable testnet operator key in /etc/peridot/d9-operator.key (chmod 600, owned by peridot)
cp services/automation-runner/systemd/peridot-runner.service /etc/systemd/system/peridot-runner.service
systemctl daemon-reload
systemctl enable --now peridot-runner.service
curl -s http://127.0.0.1:8788/v1/health | jq
```

## Testing

```sh
npm --prefix services/automation-runner test
```
