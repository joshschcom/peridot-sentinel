# Peridot Sentinel — Authoritative Automation Runner Architecture & Reconciliation

**Status:** Authoritative Engineering Decision (`2026-12-01`)  
**Scope:** X Layer Testnet (`1952`) ONLY — mainnet (`196`) execution is hard-refused at startup, registration, and pre-sign.

---

## 1. Reconciliation of `services/runner/` vs `services/automation-runner/`

Two runner packages were developed in parallel during Sprint 2 and are **complementary by privilege boundary**, not duplicate execution engines:

| Package | Role & Privilege Plane | Signing Keys Held | Modes Supported | Live Verification |
|---|---|---|---|---|
| `services/runner/` | **Zero-Key Control & Advisory Plane** (`127.0.0.1:8789`) | **ZERO** (explicitly no transaction client) | `advisory`, `approval-required` | Unit + recorded/historical Testnet `1952` simulations (`web-control.mjs` origin-bound EIP-191 wallet challenge/confirm, wired to `/api/runner/status` & `/api/runner/control`) |
| `services/automation-runner/` | **Bounded Execution Plane** (`127.0.0.1:8788`) | Dedicated revocable **Testnet `1952` operator key** (`0x2c7E…CE88`, mode `0600`, rejects owner/deployer) | `bounded-independent` (`v1-auto-repay`, `v2-bounded-swap`) | `11/11` unit tests + **live 10-step `PUBLIC-TESTNET` demo** (`evidence/release-20261130/ops/continuous-automation-demo-1952.json`) |

---

## 2. Authoritative Single-Owner Invariants (Zero Duplicate Execution / Zero Nonce Collisions)

1. **Single Execution & Nonce Authority:** `services/automation-runner/` is the **sole** authorized Testnet `1952` transaction signer and nonce manager (superseding `services/keeper/` for multi-job execution; never run `services/keeper/` and `services/automation-runner/` concurrently against the same operator EOA).
2. **Strict Key Isolation:** `services/runner/` MUST NEVER be mounted with any operator, owner, or refresher private key. It serves strictly read-only aggregate status (`GET /v1/status`) and wallet-signed monitoring enrollment/pause/resume (`POST /v1/control`).
3. **Non-Overlapping Execution Modes:**
   - `advisory` and `approval-required` schedules run exclusively in `services/runner/` (producing proposals for human wallet review, zero broadcasts).
   - `bounded-independent` schedules run exclusively in `services/automation-runner/`, using atomic SQLite `BEGIN IMMEDIATE` per-`(account, jobId)` lease locks, deterministic `decisionId` idempotency (`keccak256(jobId|windowKey|actionKind|calldata)`), dual-RPC nonce parity (`pendingNonce === latestNonce`), and pre-broadcast `pending_txs` reservation.
4. **Honest Runtime Status & Revocation:**
   - Saved drafts, exported JSON files, or historical simulations (`demo --recorded` / `demo --historical`) NEVER establish live monitoring.
   - Pausing a runner schedule affects only local polling; stopping financial authority always requires the owner's confirmed on-chain revocation (`revokeGrant` / `revokeAllOperators`), upon which `services/automation-runner/` transitions `job.state = "revoked"` and ceases scheduling permanently.

---

## 3. Separate Hosted Testnet Deployment Plan (DigitalOcean)

1. Provision `services/runner/` (`peridot-control.service`, port `127.0.0.1:8789`, zero keys) behind an authenticated HTTPS reverse proxy for Vercel `/api/runner/status` and `/api/runner/control` (`SENTINEL_RUNNER_URL`, `SENTINEL_RUNNER_STATUS_ENABLED=true`, `SENTINEL_RUNNER_WEB_CONTROL=1`, `SENTINEL_RUNNER_APP_ORIGIN=<exact preview/prod origin>`).
2. Provision `services/automation-runner/` (`systemd/peridot-runner.service`, port `127.0.0.1:8788`, `RUNNER_CHAIN_ID=1952`, dedicated mode-`0600` testnet operator key in `/etc/peridot/`) on an isolated systemd service user (`peridot`) with `ReadWritePaths=/var/lib/peridot-runner`.
3. Keep all internal runner URLs and operator credentials strictly in server-side deployment environments — never in `NEXT_PUBLIC_*` or client bundles.
