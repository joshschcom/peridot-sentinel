# Peridot Sentinel — Final Recording & Submission Package

**Prepared:** December 5, 2026 (Feature-Freeze Pre-Demo Release)  
**Hackathon:** X Layer × TapeOut Accelerate  
**Submission Deadline:** **December 7, 2026 at 23:59 UTC** *(confirm on official OKX Build X portal for any late changes)*

---

## 1. Live Hosted Environments & Provenance

| Environment | Live URL | Chain ID | Lock / Write Posture | Provenance Endpoint |
|---|---|---|---|---|
| **Mainnet (`196`)** | https://peridot-sentinel.vercel.app | `196` | Env-locked `mainnet` · `writesEnabled: false` (read-only UI; runner disabled) | `GET /api/build`, `x-peridot-commit` |
| **Testnet (`1952`)** | https://peridot-sentinel-testnet.vercel.app | `1952` | Env-locked `testnet` · interactive wallet-signed writes enabled via `useWriteGate` *(note: `/api/build` hardcodes `writesEnabled: false` as the mainnet build guard)* | `GET /api/build`, `x-peridot-commit` |
| **Hosted Testnet Runner** | `https://167-99-242-24.sslip.io` (`sentinel-testnet-runner-01`, `fra1`) | `1952` ONLY | Hard-refuses `196`; `peridot-control` (`127.0.0.1:8789`, zero keys, owner-scoped `jobHistory` bridge) + `peridot-runner` (`127.0.0.1:8788`) + `peridot-refresher.timer` behind Let's Encrypt Caddy HTTPS | `GET /v1/status`, `GET /v1/health`, `POST /v1/control` |
| **Signed Android TWA APK** | `/Users/joshua/Peridot/OKX/Sentinel_Android_Release/Sentinel-mainnet-release.apk` | `196` | `finance.peridot.sentinel`, SHA-256 `3fbc6d54a2dfccb260fb714a496e430200ae97cc21d29458cd062ebc1b3b8cba`, live DAL at `https://peridot-sentinel.vercel.app/.well-known/assetlinks.json` | Physical device check pending |

---

## 2. Dedicated Recording Account (`demo-video-01`) & Rehearsal Reset

Separate from `judge-02` (`0x8B6B7bd503B9e4A735EC0020A9A6CFc3Fc2D610f`). Verified `0.000000 OKB` and `nonce=0` on Mainnet `196`.

- **Owner EOA (Testnet `1952` ONLY):** `0xBAE105b3680391E43cF22576DCE70625b2c6B01b` *(private key outside Git at `/Users/joshua/Peridot/OKX/.testnet-keys/demo-video-01.key`, mode `0600` — import ONLY into a dedicated testnet recording browser profile; never reuse on Mainnet)*
- **v1 Sentinel Account (Canonical Market `#0`):** `0x5385267A2AbBd59716c2DD1fE5dE5AeB6B506BbF` (`controller` `0xEB9FCDe8C3502BcBb9dfF2A031AC9402baE7a951`)
- **Bounded Operator:** `0x2c7E78e47deBC84eFac28D336f98d54b4c1FCE88` (`REPAY` only, `25 mUSD` budget, 7-day grant valid through `2026-12-12`, `autoRepayTriggerBps = 5000`)
- **Runner Enrollment & Job:** Enrolled on `peridot-control` (`Origin: https://peridot-sentinel-testnet.vercel.app`) + active job `demo-video-01-auto-repay` on `peridot-runner` with matching `portfolioHash` so authenticated owner status returns live `jobHistory` in `<JobDecisions />`.
- **Pristine Starting State:** `100 mCOL` collateral (`$160` mock), `~45 mUSD` debt (`~28%` healthy LTV → genuine `no-op` ticks), `40 mUSD` idle inside the Sentinel account, `0.025 test-OKB` gas, fresh mock oracles (auto-refreshed every 6h by `peridot-refresher.timer`).
- **One-Command Rehearsal Reset** *(run between rehearsals to restore clean balances, fresh 7-day grant, active job, and verified `no-op` without touching `judge-02`)*:
  ```sh
  cd /Users/joshua/Peridot/OKX/peridot-xlayer
  node ops/demo-recording/setup-and-reset-demo.mjs --reset
  ```
- **Separate Judge Campaign (`judge-02`):** Owner `0x8B6B7bd503B9e4A735EC0020A9A6CFc3Fc2D610f`, grants valid through **`2026-12-09T10:25:54Z`** (past the Dec 7, 23:59 UTC deadline), mock oracles auto-refreshed by `peridot-refresher.timer`.

---

## 3. Actual Supported Financial Operations

| Surface | Supported Live Today | Explicitly Disabled / Planned |
|---|---|---|
| **Mainnet `196` Web UI** | Read-only OKX Onchain OS multi-chain balances & live WOKB/USDC quotes, live TapeOut CPU `#410` circuit `#2`–`#6` read-only evaluations, live Aave V3 & Spark `spUSDC` yield rate observations, planning-only Portfolio Builder & Asset Price Rules | Public browser writes (`writesEnabled: false`), public mainnet funding, `MainnetAccountFactory` (`APPROVED_MAINNET_USER_FACTORY = null`, unsigned/undeployed), mainnet persistent automation |
| **Mainnet `196` Recorded Founder Pilots** | Three closed & 0-wei reconciled single-owner founder pilots enforced natively on TapeOut CPU `#410` via zero-key isolated `codex-cli` MCP: Uniswap V3 bounded swap (`#4`), Spark `spUSDC` deposit/redeem (`#5`), Aave V3 USDC supply/withdraw (`#6`, zero borrowing) | Third-party deposits into founder pilot accounts |
| **Testnet `1952` Interactive & Hosted Automation** | Wallet-signed Sentinel account creation, mock token minting, supply/borrow/repay/withdraw, Studio isolated market creation with Merkle-verified circuits, v2 bounded swaps, Emergency Stop revocation, owner-signed browser monitoring controls (`peridot-control` + owner-scoped `jobHistory`), and operator-provisioned continuous deterministic `1952` automation (`peridot-runner`) | Self-service browser execution job creation (CLI-provisioned on droplet; owner can halt on-chain via Emergency Stop), price-triggered TP/SL execution (planning-only), margin/LP lifecycle |

---

## 4. Verified Mainnet (`196`) OKX Explorer Evidence Links

### A. TapeOut CPU `#410` (`0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5`) — Five Published Native Circuits
- **#2 Market Policy V1 (63 NAND, blk `77,276,024`):** https://www.okx.com/web3/explorer/xlayer/tx/0x3d25a3f3003e2b0586385afb99c2da1940b4e3a750bc125e15efb4ae5d7a27f3
- **#3 Sentinel Policy V1 (87 NAND, blk `77,276,035`):** https://www.okx.com/web3/explorer/xlayer/tx/0xfcfbbe5c9fb56ae9bab0d44788939474636c6c0e3f873d8e86475f393634d933
- **#4 Execution Policy V2 (59 NAND, blk `77,276,046`):** https://www.okx.com/web3/explorer/xlayer/tx/0xe7e5f02e699a2dcff8a4867b27fb6c2bd5e9e610aa2dbbe45f392fff69c86241
- **#5 Spark Vault Policy V1 (66 NAND, blk `77,346,823`):** https://www.okx.com/web3/explorer/xlayer/tx/0xd5f1ddec21f4ee9d21fc9ab4418df59434cbb832ab357275c5bf65cd3e30d54b
- **#6 Aave Lending Policy V1 (58 NAND, blk `77,363,998`):** https://www.okx.com/web3/explorer/xlayer/tx/0xa29454f1a4f60e7d6e2733d0d38b019aa3855fec49a357787946be821499ca94

### B. Mainnet Executions, Native Policy Rejections & Complete 0-Wei Closeouts
- **Phase C — Uniswap V3 (`#4`, CLOSED & 0-wei reconciled):**
  - Bounded swap `0.03 WOKB → 2.572654 USDC` (93 bps): https://www.okx.com/web3/explorer/xlayer/tx/0x3a78295bc8205d0b8bc0b9e5d5f06adf99fbca3ee904bb97842286d23bb6c655
  - Native `#4` policy rejection (`ExecutionPolicyDenied` at 101 bps): https://www.okx.com/web3/explorer/xlayer/tx/0xf34e38e9fae670045655c7b48b9bfbfa36c51f845a9fd166d36795ab3d08a2b9
  - Budget rejection (`BudgetExceeded`): https://www.okx.com/web3/explorer/xlayer/tx/0xcfc95f36629bb2da888abce21fca1f5b753c892e9e00ca3bd49e7692c611b402
  - Owner `revokeAllOperators` / post-revoke `OperatorNotAuthorized` / 0-wei recovery: [`0x4bf6…54ea`](https://www.okx.com/web3/explorer/xlayer/tx/0x4bf6c1c343e57a319f9669ba19a8b25d98b574509b4bab036935ef0eb4b454ea), [`0x6320…b310`](https://www.okx.com/web3/explorer/xlayer/tx/0x6320f04233dff3f47f37a37daee72b3a291778ca370b1d10bf00576a41b7b310), [`0x6f3b…2373`](https://www.okx.com/web3/explorer/xlayer/tx/0x6f3b247b3e4419b6e4a65b89b34eb1aa1bd80fcae5f2e7531e96457fea262373), [`0x3603…1895`](https://www.okx.com/web3/explorer/xlayer/tx/0x3603c4fa9fcfde946724382331cf935f7ffe9016ca0bc319e081a88b747f1895)
- **P1 — Spark Savings `spUSDC` (`#5`, CLOSED & 0-wei reconciled):**
  - Bounded deposit `1.00 USDC → 0.992993 spUSDC`: https://www.okx.com/web3/explorer/xlayer/tx/0x82ed25efb7261468053219021c5498a885fc9e667dde42115508e705f1f06c1f
  - Bounded partial redeem: https://www.okx.com/web3/explorer/xlayer/tx/0x7a79f3f96677fad4e7b110bd26b7faae02b19cb681e8ccbe5b2aaa9ca12ad3f5
  - Native `#5` policy rejection (`VaultPolicyDenied` at 101 bps): https://www.okx.com/web3/explorer/xlayer/tx/0x8ff178c9424deb004aa6e80fc5075252f41cc3be73c6593b96b0926ac40b0d6e
  - Post-revoke `OperatorNotAuthorized` (after full recovery): https://www.okx.com/web3/explorer/xlayer/tx/0x9e7d8ffc611b7fe8246dc28e88934e6cb89166ca051fc0dad30f7c39642e99eb
- **P2 — Aave V3 USDC (`#6`, zero borrowing, CLOSED & 0-wei reconciled):**
  - Model-selected supply `1.00 USDC → 0.999999 aXlrUSDC`: https://www.okx.com/web3/explorer/xlayer/tx/0xf52bca143b0fca3f6f5e39bcbf265d0a5c9924131f95325dc125bf76cba55963
  - Model-selected partial withdraw `0.50 USDC`: https://www.okx.com/web3/explorer/xlayer/tx/0xfb335ce2969f67f28bc2cecbcd4df445e5fe646a18234d9d266fc7e6e57b8f41
  - Native `#6` policy rejection (`AavePolicyDenied` at 101 bps): https://www.okx.com/web3/explorer/xlayer/tx/0x3a6dfc41ce023e9299c5b9a7790569725fa6d40fda51cc8b0cf22abb31ab4a45
  - Budget rejection (`BudgetExceeded`): https://www.okx.com/web3/explorer/xlayer/tx/0x43164565746c5875809005fc9f76d968673b335383995dd787ce41958761f82a
  - Owner `revokeAllOperators` / `exitATokens(all)` / `withdraw(USDC, all)` (0-wei reconciled, `operatorEpoch=2`, post-revoke simulations revert): [`0x32ee…fc32d`](https://www.okx.com/web3/explorer/xlayer/tx/0x32eea3e226d61c63b177c7e5d8a38d8a36ed3df47d3e4093a74016c254efc32d), [`0x3f28…1f653`](https://www.okx.com/web3/explorer/xlayer/tx/0x3f2824b5f1072f6a39080b1218b39c7876291f6f1d8317912240ed5b10b1f653), [`0x82ce…f9c8e`](https://www.okx.com/web3/explorer/xlayer/tx/0x82ceaf24df4969c442b9eb8dd5f42ba189d8a2dcb4ced55c9642b8d6244f9c8e) (`evidence/release-20261130/mainnet-aave-closeout-196.json`)

---

## 5. Hosted Testnet (`1952`) Automation, Restart Recovery & Revocation Evidence

- **Hosted v2 Swap Acceptance + Systemd Restart Recovery (`evidence/release-20261130/ops/hosted-droplet-acceptance-1952.json`):**
  - Headless bounded swap tx: `0x4cef27ec7a51bac582098275f36a63162cb12a5bf39915064c64559da8ba9831` (blk `47,850,406`, dual-RPC matched)
  - Systemd restart recovery: `peridot-runner` + `peridot-control` restarted cleanly, persisted SQLite jobs/enrollments/decisions, and advanced `heartbeatAt` (25.7h+ continuous uptime verified)
  - Owner `revokeGrant`: `0x023c51e90e9df4d940676cf6cc54855b0ca8a47bac8e1a8ca6cf1c39492d5394` (blk `47,850,411`) → monotonic runner halt `blocked-revoked` at blk `47,850,412` (`state: "revoked"`, zero post-revoke broadcasts)
- **Dedicated Recording Account v1 `autoRepay` + Owner-Scoped `jobHistory` Bridge (`evidence/release-20261130/ops/demo-video-01-readiness-1952.json`):**
  - Genuine `no-op` returned through EIP-191 authenticated `POST /v1/control` → `jobHistory` (blk `48,025,122`)
  - Headless `autoRepay` execution returned in `jobHistory`: `0xaf12c058e53a1f6f2c569c49abb4b45a68f88c91ad80773126e2d06e4716e973` (blk `48,025,135`, dual-RPC matched)
  - Owner `revokeOperator`: `0x4251198c04a277aaac083b9fefdee09e1d2baab3e83db31ba00decb1baca9ddc` → runner halt `revoked` → owner `withdraw(5 mUSD)` recovery `0x3a0a0b59f5d00473428f87b9f940083de7d990712124f4a20b2aeb37345c534c`
- **Prior Local Runner Demo Erratum (original preserved untouched):** `evidence/release-20261130/ops/continuous-automation-demo-1952-erratum.json`

---

## 6. Official Hackathon Submission Requirements & Permitted Claims

### Mandatory Submission Checklist (X Layer × TapeOut Accelerate — Dec 7, 2026 23:59 UTC)
1. **TapeOut Processor & Published Circuit IDs:** CPU `#410` (`0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5`), Circuits `#2`, `#3`, `#4`, `#5`, `#6`.
2. **Functional Hosted Links:** `https://peridot-sentinel.vercel.app` (Mainnet `196`, read-only) and `https://peridot-sentinel-testnet.vercel.app` (Testnet `1952`, interactive).
3. **Product, User, Business & Sustainability Overview:** Covered in `docs/DEMO_RUNBOOK.md` and `docs/MAINNET_PRODUCT_RELEASE_AND_SEPARATION.md`.
4. **Prior-Work vs Hackathon-Diff Disclosure:** `docs/PRIOR_WORK_AND_DIFF.md` (`pre-xlayer-hackathon` / `fae7cdad` baseline).
5. **Three Judging Pillars:** (1) User Value & Commercial Potential, (2) Innovation (5 deterministic NAND circuits, zero-key LLM execution, two-plane hosted automation), (3) Ecosystem Integration (native TapeOut on X Layer `196` + OKX Onchain OS + Testnet `1952` Studio/judge campaign).

### Permitted Claims vs Known Limitations
- **Permitted:** Five native Peridot circuits (`#2`–`#6`) live on X Layer Mainnet `196` TapeOut CPU `#410`; three real Mainnet `196` founder pilots (Uniswap V3, Spark `spUSDC`, Aave V3) executed by a zero-key isolated LLM with mined 101 bps policy rejections and 100% 0-wei closeout; dedicated hosted Testnet `1952` automation runner with unattended oracle refresher, restart recovery, owner-scoped decision history, and automatic halt on revocation; live OKX Onchain OS server-side quotes and multi-chain reads; signed Android TWA APK with live Digital Asset Links.
- **Known Limitations (Never Overclaim):**
  - Public mainnet browser writes, public mainnet funding, and `MainnetAccountFactory` (`d9b7eac`) remain closed/undeployed pending independent Fable security review and founder approval.
  - Testnet `1952` uses `DevelopmentReferenceProcessor` and labelled mock tokens/oracles (TapeOut has no official testnet deployment).
  - Continuous execution jobs (`peridot-runner`) are operator-provisioned on the testnet droplet (not self-service execution enrollment from the browser; owners control monitoring via EIP-191 and can halt execution immediately via on-chain Emergency Stop).
  - Price-triggered TP/SL rules and unknown-token execution remain planning-only/disabled; physical-wallet browser signing and physical Android device testing remain hardware-gated; internal test/invariant suites are not an independent third-party audit.
