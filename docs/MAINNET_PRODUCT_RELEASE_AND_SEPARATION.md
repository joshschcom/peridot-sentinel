# Peridot Sentinel — Mainnet Product Release, Testnet Separation & Public Release Gates

**Date:** `2026-12-01`  
**Status:** Architecture Verified, 2-Wallet X Layer `196` Fork Rehearsed, Unsigned Factory Packet Ready (**ZERO unapproved mainnet spend**)

---

## 1. Two Independently Configured Hosted Vercel Applications

Both deployments build from the same repository (`joshschcom/peridot-sentinel`, root `apps/web`) using identical premium UI code, strictly isolated by environment lock, storage prefix, API configuration, and capability manifests:

| Property | Mainnet Application (`196`) | Testnet Application (`1952`) |
|---|---|---|
| **Domain** | `https://peridot-sentinel.vercel.app` *(LIVE at `4e49185`)* | `https://peridot-sentinel-testnet.vercel.app` *(Verified AVAILABLE: `404 DEPLOYMENT_NOT_FOUND`)* |
| **Chain ID** | `196` (X Layer Mainnet) | `1952` (X Layer Testnet) |
| **Env Lock** | `NEXT_PUBLIC_PERIDOT_ENV_LOCK=mainnet` + `SENTINEL_DEPLOYMENT_ENV=mainnet` | `NEXT_PUBLIC_PERIDOT_ENV_LOCK=testnet` + `SENTINEL_DEPLOYMENT_ENV=testnet` |
| **Browser Storage Namespace** | `peridot-196:*` (`envStorageKey("mainnet", ...)`) | `peridot-1952:*` (`envStorageKey("testnet", ...)`) |
| **OKX Onchain OS Credentials** | Present (server-only Production env; live quote & multi-chain portfolio reads verified) | Optional / read-only only; never required for testnet mocks |
| **Testnet Runner / Keeper APIs** | **HARD-DISABLED** at route level (`/api/runner/status` -> `disabled`, `/api/runner/control` -> `503`) | Connected to DigitalOcean `peridot-control.service` (`services/runner/`) & `peridot-runner.service` (`services/automation-runner/`) |
| **Primary Audience** | Real-asset financial product users (capped canary beta once factory approved) | Hackathon judges, test assets, experimental strategies & live continuous automation demo |

---

## 2. User-Facing Mainnet Execution Architecture (`UserMainnetPortfolioAccount` + `MainnetAccountFactory`)

Existing live founder pilot accounts (`MainnetSentinelAccount` `0x3f78…80C2`, `MainnetVaultAccount` `0x0B7A…3d81`, `MainnetAaveAccount` `0x4Cad…90d6`) are single-owner (`owner == 0xEcC2…3937`) and **MUST NEVER accept third-party customer deposits**.

### Additive Architecture (ZERO New TapeOut NAND, ZERO Modifications to Live Pilot Contracts)
- **Reuses all 6 already-live, immutable, dual-RPC verified X Layer `196` adapters & TapeOut CPU `#410` policies:**
  - Uniswap V3 Swap: `SinglePoolSwapAdapter` (`0xEccBcD919d9A229CFb69D0a06696A2FAc7D9fC66`) + `NativeExecutionPolicy(4)` (`0x5d27B559D483b56D674929958015c1A8D24eFb48`, 59 NAND)
  - Spark `spUSDC`: `MainnetSparkVaultAdapter` (`0x6d1ace638a5eEe3E2B473266CFe58ec8D49e94b5`) + `NativeVaultPolicy(5)` (`0x64E7A8e38EfA5941a035b4595C589826495764Af`, 66 NAND)
  - Aave V3 `USDC`: `MainnetAaveV3Adapter` (`0x756Ee54795Ac1A7D03c73a7B7Bf1AAdE2BAB3eaB`) + `NativeAavePolicy(6)` (`0x9706B667D05FCde7F92157e6A2957F8593013FD1`, 58 NAND)
- **`UserMainnetPortfolioAccount` (`19,039 B` runtime, immutable EIP-1167 implementation locked with `owner = 0x…dEaD`):**
  - Every user deploys an isolated `45 B` EIP-1167 deterministic CREATE2 clone (`~100k gas`, `< $0.0002` on X Layer) owned exclusively by `msg.sender`.
  - **Owner-Signed Manual Execution First (Policy-Protected by Native TapeOut `#4`, `#5`, `#6`):** `ownerSwapExactIn`, `ownerDepositToSpark`, `ownerRedeemFromSpark`, `ownerSupplyToAave`, `ownerWithdrawFromAave` require NO operator grant while still enforcing native TapeOut circuits (`<= 100 bps`), adapter/policy `extcodehash` pins, and `approve(0)` cleanup.
  - **Optional Independent Delegated Grants (OFF by default):** Per-operation grants (`SWAP=5`, `VAULT_DEPOSIT=6`, `VAULT_REDEEM=7`, `AAVE_SUPPLY=9`, `AAVE_WITHDRAW=10`), `revokeGrant`, `revokeAllOperators` epoch bump.
  - **Outage-Resilient Owner Recovery:** `withdraw`, `exitSparkShares`, `exitAaveATokens` have ZERO dependency on TapeOut CPU or adapters.
  - **Borrowing / Leverage:** Strictly absent and disabled.
- **`MainnetAccountFactory` (`1,895 B` runtime, `admin = 0xEcC2…3937`):**
  - Starts in **capped-beta mode** (`betaAllowlistEnabled = true`, `maxAccounts = 10`) so the founder controls initial canary participants before opening public creation (`openPublicCreation()`).
  - Admin has **ZERO** custody, freeze, grant, or withdrawal authority over any created user account.

---

## 3. Four-Axis Capability Matrix (Authoritative in `packages/strategy-sdk/portfolio-capabilities.json`)

Each product separates:
1. `publicReads` — Live wallet-free RPC/OKX reads
2. `ownerSignedOps` — User wallet signs directly through their own `UserMainnetPortfolioAccount` (TapeOut enforced)
3. `delegatedAgentExecution` — Optional user-granted bounded operator execution
4. `persistentHostedAutomation` — Headless scheduled runner (`true` ONLY on Testnet `1952`; `false` on Mainnet `196`)

If a direct external protocol transaction outside Sentinel accounts were ever surfaced, it must carry an explicit disclosure that it is **not** Sentinel-policy-protected.

---

## 4. Public Mainnet Release Security Gates (13 Mandatory Checks)

Before enabling third-party beta funding or writes on `https://peridot-sentinel.vercel.app`:
1. User-specific account ownership verification (`accountOf[user] == acct && acct.owner() == user`) — **Verified on 2-wallet live `196` fork (`Alice` & `Bob`)**
2. Complete deposit & withdrawal paths (Swap, Spark deposit/redeem, Aave supply/withdraw) — **Verified on live `196` fork**
3. Zero cross-user account, grant, or admin access — **Verified on live `196` fork**
4. Native TapeOut `#4`/`#5`/`#6` enforcement on both owner-signed and operator-signed calls (`101 bps` reverts) — **Verified on live `196` fork**
5. Current protocol (`extcodehash` + EIP-1967 impl) and Chainlink oracle freshness verification (`PriceUnavailable`) — **Verified on live `196` fork**
6. Zero residual ERC-20 allowances after every swap/deposit/supply — **Verified on live `196` fork**
7. Funding and withdrawal 0-balance reconciliation — **Verified on live `196` fork**
8. Delegated operator revocation (`revokeAllOperators`) & post-revoke `OperatorNotAuthorized` + outage-resilient owner recovery — **Verified on live `196` fork**
9. Stale data & wrong-chain (`UnsupportedChain(1952)`) rejection — **Verified on live `196` fork**
10. Exact transaction simulation & pre-sign review UI (`eth_call` + decoded bounds before wallet prompt) — **Required in frontend beta PR**
11. Clear fees, slippage, and unaudited-beta financial disclosures — **Required in frontend beta PR**
12. Narrowly capped canary rollout (`betaAllowlistEnabled = true`, `maxAccounts = 10` founder-approved participants) — **Enforced on-chain in `MainnetAccountFactory`**
13. Independent security review appropriate to release scope — **Required BEFORE opening beyond founder-approved canary beta** (internal Foundry fork tests are NOT an external audit)

---

## 5. Hosted Testnet (`1952`) Automation Deployment (DigitalOcean)

1. Provision `services/runner/` (`peridot-control.service`, port `127.0.0.1:8789`, ZERO private keys) behind an authenticated HTTPS reverse proxy (e.g. Caddy/Nginx TLS) and configure `SENTINEL_RUNNER_URL`, `SENTINEL_RUNNER_STATUS_ENABLED=true`, `SENTINEL_RUNNER_WEB_CONTROL=1`, `SENTINEL_RUNNER_APP_ORIGIN=https://peridot-sentinel-testnet.vercel.app` **ONLY** in the Testnet Vercel project.
2. Provision `services/automation-runner/` (`systemd/peridot-runner.service`, port `127.0.0.1:8788`, `RUNNER_CHAIN_ID=1952`, mode-`0600` testnet operator key in `/etc/peridot/`) on isolated user `peridot`.
3. Mainnet Vercel project keeps `NEXT_PUBLIC_PERIDOT_ENV_LOCK=mainnet` and `SENTINEL_DEPLOYMENT_ENV=mainnet`, which hard-disables `/api/runner/*` at the route handler level.
