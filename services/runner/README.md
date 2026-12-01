# Testnet proposal runner

This Node service monitors registered Sentinel v1 lending accounts on X Layer testnet (1952). It runs independently of the browser. At each scheduled check it reads the user's on-chain auto-repayment trigger and simulates the exact repay operator call. Advisory enrollment records a decision. Approval-required enrollment can also create a proposal for human review. Review runs the checks again and records the result locally.

## Run locally

Use Node 22.18+ or a later supported Node release, install the repository's pinned dependencies, and build the ABI package once.

```sh
npm ci
npm run build -w @peridot/chain-config
node services/runner/cli.mjs --help
node services/runner/cli.mjs demo
node services/runner/cli.mjs demo --recorded
node services/runner/cli.mjs demo --historical
node --test services/runner/*.test.mjs
```

The live demo reads the SDK's public test account. The two offline commands use ABI responses observed through both official testnet RPC endpoints. At block 47,671,558 the account had a 45% trigger and a depleted grant, so the runner took no action. At historical block 47,246,635 the stored LTV was 50.01%, both price feeds were fresh, and the operator's simulated repayment returned 2,000,000 raw mock-debt units. Historical replay creates its proposal in a temporary in-memory database with the original block's timestamp. The proposal belongs to that historical demonstration.

```sh
export SENTINEL_RUNNER_DB="$HOME/.local/state/peridot-runner/runner.sqlite"
node services/runner/cli.mjs enroll "$SENTINEL_ACCOUNT" "$ACCOUNT_OWNER" "$REPAY_OPERATOR" --plan portfolio.json
node services/runner/cli.mjs serve
```

Use a private state directory outside source control. An enrollment can take an interval in minutes in place of the validated plan. A plan provides the scheduling preferences and canonical plan hash. The current detector observes the enrolled testnet account's debt protection, independently of other allocations in that plan. It does not collect cross-chain holdings, detect allocation drift, trade discovered assets or provide model inference.

The service polls the journal every 15 seconds. Each account interval is 5–1,440 minutes. `watch` runs the scheduler without an HTTP listener. `tick` processes the current due set once. In another terminal using the same database:

```sh
node services/runner/cli.mjs status
node services/runner/cli.mjs snapshot "$SENTINEL_ACCOUNT"
node services/runner/cli.mjs proposal "$PROPOSAL_ID"
node services/runner/cli.mjs review "$PROPOSAL_ID"
node services/runner/cli.mjs pause "$SENTINEL_ACCOUNT"
node services/runner/cli.mjs resume "$SENTINEL_ACCOUNT"
node services/runner/cli.mjs stop "$SENTINEL_ACCOUNT"
```

The private snapshot includes the last 20 decisions, last poll and next due time. A review records the human's acknowledgment and the fresh observation block. It submits no transaction. A proposal expires after at most five minutes or at grant expiry, whichever comes first. If the identical opportunity remains eligible on a later check, the runner refreshes the same pending proposal. A change to the authorized budget, asset, policy identity or proposed amount requires another proposal.

## Account, policy and grant checks

The runner uses the SDK's confirmed testnet reader. It checks chain ID, head age, confirmation depth and block hash stability and pins all contract calls to the selected block. The account must match the manifest market, token identities, registered factory round trip and expected owner. A zero mask is treated as revoked or absent. A nonzero grant must have exactly the repay-only mask, positive remaining budget and a future expiry. Both oracle prices must be fresh. On `eth_call`, the contract accrues interest, checks the LTV trigger and computes the repayment from debt, idle debt tokens and the remaining cumulative raw-unit budget. An ordinary owner repayment remains available independently through the existing wallet flows.

The observation records both the account and market policy IDs. The v1 auto-repay entry point enforces the grant and LTV natively; repayment intentionally bypasses the risk-increase circuit hook. For risk-increasing operations, the applicable market and Sentinel account checks invoke their policy adapters. X Layer testnet uses a development reference processor. The separate founder mainnet swap and vault pilots use native TapeOut circuits. Their receipts grant no authority to this runner.

## Persistence and HTTP

SQLite WAL and a transactionally claimed per-account lease coordinate workers sharing a local durable volume. A 120-second expired lease can be reclaimed after a crash. A stale completion cannot publish after another worker claims the lease or the account is paused. The transaction that records the decision also updates its proposal, next evaluation and heartbeat. The service keeps the last 128 decisions per account plus proposal records. Failed RPC checks record an unavailable decision and invalidate pending proposals.

The server listens on 127.0.0.1:8789. `GET /v1/status` exposes aggregate counts and the last heartbeat. A heartbeat timestamp indicates a completed poll or a poll in progress at that instant. An old heartbeat should be shown as stale. Private scopes, proposal contents and owner decisions are available through the local CLI or the explicitly enabled signed owner interface.

For the Next.js server, set `SENTINEL_RUNNER_URL` to the operator-configured service origin (loopback HTTP or private HTTPS) and `SENTINEL_RUNNER_STATUS_ENABLED=true` to show aggregate health. Browser control requires the following two settings on both the Next.js server and runner.

To enable the signed control handler, configure `SENTINEL_RUNNER_WEB_CONTROL=1` and an exact `SENTINEL_RUNNER_APP_ORIGIN`. The app's same-origin server forwards the signed request. The runner binds enrollment and schedule changes to the wallet owner and a short-lived, origin-bound, single-use challenge. Local CLI commands are privileged through filesystem access. Pausing or stopping this service affects only its schedule. To revoke financial authority the owner must use the existing on-chain stop for the specific account and confirm its receipt.

## Deployment and operating limits

The repository's DigitalOcean price-refresher runbook describes a dedicated signer host. A runner deployment would use a separate unprivileged service identity, a private persistent SQLite volume and a service manager configured to restart on failure. Keep the loopback listener behind the app's authenticated control bridge. For a separate host, the operator must provision a private authenticated transport for that bridge before enabling it. Public read RPC access is sufficient; never mount the refresher key, owner key, keeper signer or a wallet into this process. The repository provides no evidence of deployed runner infrastructure. VM provisioning, networking, billing, backup policy, recovery exercises, deployment and release belong to the operator and Gemini.

A future execution worker requires a distinct authorization and release. Bind each reviewed action to the chain, account, operator, typed operation, input asset, exact limits and expiry. Recheck the latest on-chain grant, cumulative remaining amount and account balance immediately before execution. Track simultaneous grants per operation and underlying account. A fresh grant can change the budget; a previous draft or local counter cannot establish current authority.

Use a durable unique operation ID, serialized nonce allocation per signer and chain, and an atomic pending record with the signed transaction hash **before** broadcast. On a timeout or crash, reconcile the original hash, signer nonce, receipt, confirmation depth, possible replacement or reorg and settlement events before retrying. No automatic retry with a new nonce while the prior outcome is unknown. Refuse an increase in exposure or budget unless the owner explicitly authorized it. Independent accounts require their own confirmed revocations. Future execution must respect the real adapter's slippage, minimum output and policy checks even after successful simulation.

## Verification scope

Tests exercise the two recorded public read sets, restart, duplicate work, expired lease takeover, paused in-flight work, pending proposal refresh, stale policy reviews, expiry, revocation, unavailability and advisory mode. Positive proposals use simulation, and no new grant, transfer, account funding, transaction signing, submission or live revocation is part of these runs. Before any release claiming live execution, verify scoped funding, an independently funded operator, approval/rejection/receipt recovery, budget exhaustion and post-revocation denial end-to-end on an authorized network. Preserve separate evidence for the monitor, the underlying contracts and any future signer.
