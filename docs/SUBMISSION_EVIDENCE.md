# Peridot Sentinel: submission evidence

_Maintained by the Submission Documentation & Evidence Consistency Lead. Last updated 2026-12-03._
_Mainnet state dual-RPC verified on 2026-12-02 (block `77,437,547`) and 2026-12-03 (Aave P2 closeout reconciliation at block `77,539,797`, hash `0xe3fd92b5bd7adf58754d9ffd0e910d7f127d9ca2b440b079517f12b9d029a800`, `https://rpc.xlayer.tech === https://xlayerrpc.okx.com`)._

## Hackathon submission summary & judging alignment (X Layer × TapeOut Accelerate)

- **Submission deadline:** **December 7, 2026 at 23:59 UTC** (shortlisted teams advance to offline Demo Day; confirm on the official OKX Build X portal for any late changes). Internal repo freeze and judging-readiness window: Dec 2–7+.
- **Mandatory submission items:**
  1. **TapeOut processor & published circuit IDs:** X Layer Mainnet (`196`) CPU `#410` at `0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5`, published Peridot circuit IDs **`#2`, `#3`, `#4`, `#5`, `#6`** (details and OKX Explorer receipts below).
  2. **Functional hosted links:**
     - **Mainnet (`196`, env-locked, `writesEnabled: false`):** https://peridot-sentinel.vercel.app
     - **Testnet (`1952`, env-locked, interactive demos):** https://peridot-sentinel-testnet.vercel.app _(alias of `peridot-sentinel-ubhj.vercel.app`, live and verified)_
  3. **Product / user / business / sustainability overview:** Non-custodial smart portfolio accounts with deterministic TapeOut circuit guardrails, optional bounded AI/automation operator grants, and instant owner revocation; planned revenue candidates (none live yet) in [`docs/DEMO_RUNBOOK.md`](DEMO_RUNBOOK.md) and [`docs/MAINNET_PRODUCT_RELEASE_AND_SEPARATION.md`](MAINNET_PRODUCT_RELEASE_AND_SEPARATION.md).
  4. **Prior-work vs hackathon-diff disclosure:** [`docs/PRIOR_WORK_AND_DIFF.md`](PRIOR_WORK_AND_DIFF.md) (baseline tag `pre-xlayer-hackathon` / `fae7cdad` vs 259+ hackathon commits).
- **Judging criteria mapping (3 pillars):**
  1. **User Value & Commercial Potential:** Unified portfolio and strategy UX across lending, bounded swaps, ERC-4626 savings vaults, and Aave V3 supply/withdraw; consumer-strategy PWA + signed Android TWA (`finance.peridot.sentinel`); zero-custody architecture with outage-resilient owner recovery.
  2. **Innovation (circuit design, product architecture, UX):** Five deterministic NAND policy circuits (`#2`–`#6`, 58–87 NAND each) compiled from `PolicySpec` and enforced natively on TapeOut CPU `#410`; isolated external LLMs (`codex-cli` on `196`, `claude -p` on `1952`) holding zero keys; two-plane continuous `1952` automation architecture (`services/runner/` + `services/automation-runner/`).
  3. **Ecosystem Integration (native TapeOut + X Layer / OKX Onchain OS):** Live X Layer Mainnet (`196`) TapeOut circuit enforcement across Uniswap V3, Spark `spUSDC`, and Aave V3; live server-side OKX Onchain OS quotes and multi-chain portfolio reads; dedicated X Layer Testnet (`1952`) judge campaign (`judge-02`) and Studio market launcher.

---

## Evidence labels

Every entry records where it happened, using one of these labels:

| Label | Meaning |
|---|---|
| **PUBLIC-MAINNET** | A real X Layer mainnet (`196`) transaction or read |
| **PUBLIC-TESTNET** | A real X Layer testnet (`1952`) transaction |
| **FORK** | A local fork of X Layer mainnet (`196`) or testnet (`1952`). Not a public transaction, so there is no explorer link. |
| **LOCAL** | Unforked Anvil |

Mock components are always named as mocks. A hash is never presented as public unless it is.

## X Layer chains & hosted environments (verified 2026-12-02)

| Chain | Chain ID | Primary RPC | Witness RPC | Hosted Web App |
|---|---|---|---|---|
| Mainnet | `196` | `https://rpc.xlayer.tech` | `https://xlayerrpc.okx.com` | https://peridot-sentinel.vercel.app *(locked `196`, `writesEnabled: false`)* |
| Testnet | `1952` | `https://testrpc.xlayer.tech` | `https://xlayertestrpc.okx.com` | https://peridot-sentinel-testnet.vercel.app *(locked `1952`, live vanity domain)* |

- Dual-RPC parity on Mainnet `196` verified on 2026-12-02 at block `77,437,547` (`0x708da30f22e17b97d520a8240bb3d84cadae67379fd39194561c79abd98c4dab`).
- Testnet `1952` RPC backends can intermittently serve stale state or omit block 0; verification scripts and runners enforce dual-RPC checks and bounded retries.
- **Native TapeOut vs Testnet processor disclosure:** On **Testnet `1952`**, policy circuits run on `DevelopmentReferenceProcessor` because TapeOut has no official testnet deployment. On **Mainnet `196`**, all 3 financial pilots are enforced natively on **TapeOut CPU `#410`** (`0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5`, `TapeOutBeacon.owner() == 0x0` renounced; `checkRuntime()` pins CPU, Beacon, and Implementation codehashes on every call).

---

## TapeOut integration

### Five published native Peridot circuits on X Layer Mainnet (196) — CPU `#410`

Processor address: **`0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5`** (TapeOut CPU `#410`). All five circuits are dual-RPC verified on X Layer Mainnet (`196`).

| Circuit ID | Policy Circuit | NAND Gates | Label | Block | Fabrication Tx (OKX Explorer) |
|---|---|---|---|---|---|
| **`#2`** | Market Policy V1 | 63 NAND | **PUBLIC-MAINNET** | `77,276,024` | [`0x3d25a3f3003e2b0586385afb99c2da1940b4e3a750bc125e15efb4ae5d7a27f3`](https://www.okx.com/web3/explorer/xlayer/tx/0x3d25a3f3003e2b0586385afb99c2da1940b4e3a750bc125e15efb4ae5d7a27f3) |
| **`#3`** | Sentinel Policy V1 | 87 NAND | **PUBLIC-MAINNET** | `77,276,035` | [`0xfcfbbe5c9fb56ae9bab0d44788939474636c6c0e3f873d8e86475f393634d933`](https://www.okx.com/web3/explorer/xlayer/tx/0xfcfbbe5c9fb56ae9bab0d44788939474636c6c0e3f873d8e86475f393634d933) |
| **`#4`** | Execution Policy V2 | 59 NAND | **PUBLIC-MAINNET** | `77,276,046` | [`0xe7e5f02e699a2dcff8a4867b27fb6c2bd5e9e610aa2dbbe45f392fff69c86241`](https://www.okx.com/web3/explorer/xlayer/tx/0xe7e5f02e699a2dcff8a4867b27fb6c2bd5e9e610aa2dbbe45f392fff69c86241) |
| **`#5`** | Spark Vault Policy V1 | 66 NAND | **PUBLIC-MAINNET** | `77,346,823` | [`0xd5f1ddec21f4ee9d21fc9ab4418df59434cbb832ab357275c5bf65cd3e30d54b`](https://www.okx.com/web3/explorer/xlayer/tx/0xd5f1ddec21f4ee9d21fc9ab4418df59434cbb832ab357275c5bf65cd3e30d54b) |
| **`#6`** | Aave Lending Policy V1 | 58 NAND | **PUBLIC-MAINNET** | `77,363,998` | [`0xa29454f1a4f60e7d6e2733d0d38b019aa3855fec49a357787946be821499ca94`](https://www.okx.com/web3/explorer/xlayer/tx/0xa29454f1a4f60e7d6e2733d0d38b019aa3855fec49a357787946be821499ca94) |

### Earlier TapeOut spike & rehearsal records (historical)

| # | Evidence | Label | Chain | Processor / circuit | Details | Source |
|---|---|---|---|---|---|---|
| T1 | Peridot read and evaluation of an existing third-party TapeOut circuit | PUBLIC-MAINNET (read-only) | 196 @ 76,844,958 | CPU 275 `0xB04EB79D1A5EECaabAAfF7B77d7c27578EE693FF`, circuit 1 | `eval` output matched the TAP reference model on all inputs (~51k gas). 451 processor-creation records verified. Third-party circuit. | `evidence/a1/mainnet-reads.json` |
| T2 | Peridot MARKET (63 NAND) and ACCOUNT (87 NAND) policy circuits fabricated on the real TapeOut processor | FORK | Fork of 196 @ 76,844,958 | CPU `0x4234…00b5`, fork-only circuit IDs #2 and #3 | 12/12 vectors matched. Solidity eval gas ~176k (market) and ~230k (account). Simulated fees 0.00326 OKB. | `evidence/a1/fork-policy-evaluations.json` |
| T3 | Sentinel borrow evaluated by both real TapeOut circuits with an identical context | FORK | Fork of 196 | #2 and #3 | Allowed borrow `0x83c774cc…c563` (771,264 gas). Account-policy revert `0xe59dd279…fa92`. Direct pToken market-policy revert `0x7a766e64…3dd4`. | `evidence/a5/settlement-ea66a81d55e7.json` |
| T4 | Unsigned proposal to fabricate Peridot circuits publicly on CPU 410 | Superseded by `#2`–`#6` above | 196 | CPU 410 (`0x4234…00B5`) | Rehearsed 3/3 on a fresh fork; subsequently signed by the founder and published live on 196 as `#2`, `#3`, `#4`, followed by `#5` and `#6`. | `docs/coordination/D8b-mainnet-fabrication-proposal.md` |

---

## Live X Layer Mainnet (196) founder-pilot financial verticals

All three verticals below are **single-owner founder pilots** (`owner = 0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937`), enforced natively on **TapeOut CPU `#410`** (`0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5`), executed by an **isolated external LLM (`codex-cli`) holding zero private keys** through restricted MCP servers, and **dual-RPC verified** on `rpc.xlayer.tech` and `xlayerrpc.okx.com`. Public browser writes on Mainnet (`196`) remain disabled (`writesEnabled: false`).

### 1. Phase C — Uniswap V3 Bounded Swap (Circuit `#4` — CLOSED & 0-wei reconciled)
- **Account:** `MainnetSentinelAccount` `0x3f78Fc245Bb93f0e669bD2EEd7eD2777e8bc80C2` (`NativeExecutionPolicy` `0x5d27B559D483b56D674929958015c1A8D24eFb48`, `SinglePoolSwapAdapter` `0xEccBcD919d9A229CFb69D0a06696A2FAc7D9fC66`, `ChainlinkSwapQuoteSource` `0xBA795472f88061Bc592a89b7640e5071D0295bA4`, `NativeCircuitWitness` `0x7D53272a0885E5aA891De0a27f70f168881b2C34`).
- **Evidence:** `evidence/release-20261130/contracts/mainnet-deployment-196.json`, `evidence/release-20261130/ops/mainnet-codex-summary-22198bf051be24cd.md`.

| Step | Label | Block | Result / Details | OKX Explorer Receipt |
|---|---|---|---|---|
| Bounded swap (`codex-cli`) | **PUBLIC-MAINNET** | `77,294,390` | `0.03 WOKB → 2.572654 USDC` (93 bps ≤ 100 bps, Circuit `#4` allowed) | [`0x3a78295bc8205d0b8bc0b9e5d5f06adf99fbca3ee904bb97842286d23bb6c655`](https://www.okx.com/web3/explorer/xlayer/tx/0x3a78295bc8205d0b8bc0b9e5d5f06adf99fbca3ee904bb97842286d23bb6c655) |
| Mined Circuit `#4` denial | **PUBLIC-MAINNET** | `77,294,457` | Reverted `ExecutionPolicyDenied` at 101 bps | [`0xf34e38e9fae670045655c7b48b9bfbfa36c51f845a9fd166d36795ab3d08a2b9`](https://www.okx.com/web3/explorer/xlayer/tx/0xf34e38e9fae670045655c7b48b9bfbfa36c51f845a9fd166d36795ab3d08a2b9) |
| Mined budget denial | **PUBLIC-MAINNET** | `77,294,498` | Reverted `BudgetExceeded` | [`0xcfc95f36629bb2da888abce21fca1f5b753c892e9e00ca3bd49e7692c611b402`](https://www.okx.com/web3/explorer/xlayer/tx/0xcfc95f36629bb2da888abce21fca1f5b753c892e9e00ca3bd49e7692c611b402) |
| Founder `revokeAllOperators` | **PUBLIC-MAINNET** | `77,342,518` | `operatorEpoch = 1` (all operator grants invalidated) | [`0x4bf6c1c343e57a319f9669ba19a8b25d98b574509b4bab036935ef0eb4b454ea`](https://www.okx.com/web3/explorer/xlayer/tx/0x4bf6c1c343e57a319f9669ba19a8b25d98b574509b4bab036935ef0eb4b454ea) |
| Mined post-revoke denial | **PUBLIC-MAINNET** | `77,343,235` | Reverted `OperatorNotAuthorized` | [`0x6320f04233dff3f47f37a37daee72b3a291778ca370b1d10bf00576a41b7b310`](https://www.okx.com/web3/explorer/xlayer/tx/0x6320f04233dff3f47f37a37daee72b3a291778ca370b1d10bf00576a41b7b310) |
| Owner 0-wei WOKB withdrawal | **PUBLIC-MAINNET** | `77,346,781` | Full remaining WOKB recovered to owner (`0` balance) | [`0x6f3b247b3e4419b6e4a65b89b34eb1aa1bd80fcae5f2e7531e96457fea262373`](https://www.okx.com/web3/explorer/xlayer/tx/0x6f3b247b3e4419b6e4a65b89b34eb1aa1bd80fcae5f2e7531e96457fea262373) |
| Owner 0-wei USDC withdrawal | **PUBLIC-MAINNET** | `77,346,786` | Full remaining USDC recovered to owner (`0` balance) | [`0x3603c4fa9fcfde946724382331cf935f7ffe9016ca0bc319e081a88b747f1895`](https://www.okx.com/web3/explorer/xlayer/tx/0x3603c4fa9fcfde946724382331cf935f7ffe9016ca0bc319e081a88b747f1895) |

### 2. P1 — Spark Savings `spUSDC` ERC-4626 Vault (Circuit `#5` — CLOSED & post-revoke verified)
- **Account:** `MainnetVaultAccount` `0x0B7A33dda3d94867d3cB91A51022Bf2116CF3d81` (`NativeVaultPolicy` `0x64E7A8e38EfA5941a035b4595C589826495764Af`, `MainnetSparkVaultAdapter` `0x6d1ace638a5eEe3E2B473266CFe58ec8D49e94b5`).
- **Evidence:** `evidence/release-20261130/contracts/mainnet-spark-p1-deployment-196.json`, `evidence/release-20261130/ops/mainnet-vault-codex-summary-94027583880b6213.md`.

| Step | Label | Block | Result / Details | OKX Explorer Receipt |
|---|---|---|---|---|
| Bounded deposit (`codex-cli`) | **PUBLIC-MAINNET** | `77,358,866` | `1.00 USDC → 0.992993 spUSDC` (Circuit `#5` allowed) | [`0x82ed25efb7261468053219021c5498a885fc9e667dde42115508e705f1f06c1f`](https://www.okx.com/web3/explorer/xlayer/tx/0x82ed25efb7261468053219021c5498a885fc9e667dde42115508e705f1f06c1f) |
| Bounded partial redeem (`codex-cli`) | **PUBLIC-MAINNET** | `77,359,004` | `0.496496 spUSDC → 0.499999 USDC` (Circuit `#5` allowed) | [`0x7a79f3f96677fad4e7b110bd26b7faae02b19cb681e8ccbe5b2aaa9ca12ad3f5`](https://www.okx.com/web3/explorer/xlayer/tx/0x7a79f3f96677fad4e7b110bd26b7faae02b19cb681e8ccbe5b2aaa9ca12ad3f5) |
| Mined Circuit `#5` denial | **PUBLIC-MAINNET** | `77,359,100` | Reverted `VaultPolicyDenied` at 101 bps | [`0x8ff178c9424deb004aa6e80fc5075252f41cc3be73c6593b96b0926ac40b0d6e`](https://www.okx.com/web3/explorer/xlayer/tx/0x8ff178c9424deb004aa6e80fc5075252f41cc3be73c6593b96b0926ac40b0d6e) |
| Mined budget denial | **PUBLIC-MAINNET** | `77,359,158` | Reverted `BudgetExceeded` | [`0x4de0f0b622a7bf9f0f1eaa1275980bb420bab99f279f7e9e2815906223ce477e`](https://www.okx.com/web3/explorer/xlayer/tx/0x4de0f0b622a7bf9f0f1eaa1275980bb420bab99f279f7e9e2815906223ce477e) |
| Post-revoke denial after full recovery | **PUBLIC-MAINNET** | `77,365,728` | Founder revoked (`operatorEpoch = 1`) and recovered all balances (`0` balances, `0/3` allowances); mined post-revoke `OperatorNotAuthorized` | [`0x9e7d8ffc611b7fe8246dc28e88934e6cb89166ca051fc0dad30f7c39642e99eb`](https://www.okx.com/web3/explorer/xlayer/tx/0x9e7d8ffc611b7fe8246dc28e88934e6cb89166ca051fc0dad30f7c39642e99eb) |

### 3. P2 — Aave V3 USDC Supply & Withdraw (Circuit `#6`, zero borrowing — CLOSED & 0-wei reconciled)
- **Account:** `MainnetAaveAccount` `0x4Cad2d82A85e3043B4f24c58D329C50D8f5E90d6` (`NativeAavePolicy` `0x9706B667D05FCde7F92157e6A2957F8593013FD1`, `MainnetAaveV3Adapter` `0x756Ee54795Ac1A7D03c73a7B7Bf1AAdE2BAB3eaB`). Borrowing is strictly absent and disabled.
- **Evidence:** `evidence/release-20261130/contracts/mainnet-aave-deployment-196.json`, `evidence/release-20261130/ops/mainnet-aave-codex-summary-a4f85fdfb3e9ccd0.md`, `evidence/release-20261130/mainnet-aave-closeout-196.json`.

| Step | Label | Block | Result / Details | OKX Explorer Receipt |
|---|---|---|---|---|
| Model-selected supply (`codex-cli`) | **PUBLIC-MAINNET** | `77,366,186` | `1.00 USDC → 0.999999 aXlrUSDC` (Circuit `#6` allowed) | [`0xf52bca143b0fca3f6f5e39bcbf265d0a5c9924131f95325dc125bf76cba55963`](https://www.okx.com/web3/explorer/xlayer/tx/0xf52bca143b0fca3f6f5e39bcbf265d0a5c9924131f95325dc125bf76cba55963) |
| Model-selected partial withdraw (`codex-cli`) | **PUBLIC-MAINNET** | `77,366,269` | `0.50 USDC` withdrawn (Circuit `#6` allowed) | [`0xfb335ce2969f67f28bc2cecbcd4df445e5fe646a18234d9d266fc7e6e57b8f41`](https://www.okx.com/web3/explorer/xlayer/tx/0xfb335ce2969f67f28bc2cecbcd4df445e5fe646a18234d9d266fc7e6e57b8f41) |
| Mined Circuit `#6` denial | **PUBLIC-MAINNET** | `77,366,336` | Reverted `AavePolicyDenied` at 101 bps | [`0x3a6dfc41ce023e9299c5b9a7790569725fa6d40fda51cc8b0cf22abb31ab4a45`](https://www.okx.com/web3/explorer/xlayer/tx/0x3a6dfc41ce023e9299c5b9a7790569725fa6d40fda51cc8b0cf22abb31ab4a45) |
| Mined budget denial | **PUBLIC-MAINNET** | `77,366,378` | Reverted `BudgetExceeded` | [`0x43164565746c5875809005fc9f76d968673b335383995dd787ce41958761f82a`](https://www.okx.com/web3/explorer/xlayer/tx/0x43164565746c5875809005fc9f76d968673b335383995dd787ce41958761f82a) |
| Founder `revokeAllOperators` (epoch `1`) | **PUBLIC-MAINNET** | `77,436,861` | O(1) revocation of all operator grants (`operatorEpoch` incremented to `1`; later `2` at `77,462,042`) | [`0x32eea3e226d61c63b177c7e5d8a38d8a36ed3df47d3e4093a74016c254efc32d`](https://www.okx.com/web3/explorer/xlayer/tx/0x32eea3e226d61c63b177c7e5d8a38d8a36ed3df47d3e4093a74016c254efc32d) |
| Owner `exitATokens(all)` | **PUBLIC-MAINNET** | `77,436,867` | Full remaining `aXlrUSDC` recovered to `0` | [`0x3f2824b5f1072f6a39080b1218b39c7876291f6f1d8317912240ed5b10b1f653`](https://www.okx.com/web3/explorer/xlayer/tx/0x3f2824b5f1072f6a39080b1218b39c7876291f6f1d8317912240ed5b10b1f653) |
| Owner `withdraw(USDC, all)` & 0-wei reconciliation | **PUBLIC-MAINNET** | `77,436,872` | Full USDC recovered (`0` USDC, `0` aXlrUSDC, `operatorEpoch = 2` dual-RPC verified at block `77,539,797`; post-revoke `supplyAave` & `withdrawAave` simulations revert) | [`0x82ceaf24df4969c442b9eb8dd5f42ba189d8a2dcb4ced55c9642b8d6244f9c8e`](https://www.okx.com/web3/explorer/xlayer/tx/0x82ceaf24df4969c442b9eb8dd5f42ba189d8a2dcb4ced55c9642b8d6244f9c8e) |

---

## Peridot Sentinel deployment & continuous automation on X Layer Testnet (1952)

| # | Evidence | Label | Details | Tx / address |
|---|---|---|---|---|
| D1 | Full deployment from source pin `39c0a54`, after a keyless preflight that matched 36 source hashes and 11 artifacts | PUBLIC-TESTNET | 30 deployer txs (~0.00045 OKB). Mock tokens, owner-set mock price feed, and **`DevelopmentReferenceProcessor` (not TapeOut)**. | Manifest `packages/chain-config/deployments/1952.json` (block 47,161,508). MarketFactory `0xEB32e6bA03D8B92d6bB0d5283A59263a50674BC0`, SentinelAccountFactory `0x37157221a5fA97d3f3EC1AA2375032d578Db182f`, PolicyRegistry `0x681A4aEA609E9c85a88EC07Eb3B2cD5FcA5De9aC` |
| D2 | Automated repayment by a restricted, repay-only operator after a labelled mock price move | PUBLIC-TESTNET | 20 mock USD repaid from account's own funds. LTV 5001 → 3751 bps; operator budget consumed. | `0x38cb05f18271aae2cc7cb6e40e783f039ff267d72478a64cc92d792de76f5a77`, block 47,161,960 · `evidence/testnet/keeper-auto-repay-1952.json` |
| D3 | **Sentinel Connect (MCP) flagship (v1):** external MCP client in a separate process runs 7-step agent-directed flow | PUBLIC-TESTNET | Zero-value `autoRepay()` only; no owner key, no arbitrary calldata. 2 mUSD repaid, LTV 5001 → 4876 bps, grant 2 → 0. `verify-demo.mjs` replay passed. | `0xc5daaf3401cde7a7b1e8f93c97290f8d9711825ba871097af074304340569b0f`, block 47,246,674 · `evidence/session5-mcp/flagship-1952.json` |
| D4 | Re-arm for Connect: owner borrow, then fresh 2 mUSD repay-only grant | PUBLIC-TESTNET | Owner = testnet deployer | `0xa63a27ff…3985`, `0x6d58d23a…460d` |
| D5 | **Genuine LLM session over Sentinel Connect v2:** `claude-opus-5-5` (headless `claude -p`) with only 7 restricted MCP tools and zero keys in the model process | PUBLIC-TESTNET (mock venue, tokens and feed) | Model chose 0.5 mWOKB input and 39.90 mUSDC min output: +39.98 mUSDC to account, grant 1.0 → 0.5. Borrow attempt reverted on-chain (`OperatorNotAuthorized`) with state unchanged. Single agent-directed session. | Swap `0x54d49999e12e1dd0eb6247c54cf76cfec0ec3945e7f2b6c96e994768d5dcb79f` · revert `0xb50d45edea461c9f6d50e45e28f2faa9ffde4971f02f31909e591b5b1922f7f7` · `evidence/session6-mcp-v2/` |
| D6 | **Mined independent policy rejections (v1):** A (account policy rejects at 5800 bps while market allows) and B (Studio 50% market rejects at 5200 bps while account allows) | PUBLIC-TESTNET | Both reverted with decoded errors replayed and debts unchanged. | `0x4d9730244f37960058310b2ec2d173546634aed58436fa70966e5c2d6a6d4c0b` · `0xb0981049d5c21deb724ac471709e459da14c81c634b12352925f7829023f4feb` |
| D7 | **Sentinel v2 deployed (additive):** owner lending supply via adapter, bounded operator swap grant, mined 101 bps EXECUTION-policy denial, and operator swap on mock venue | PUBLIC-TESTNET | Manifest `packages/chain-config/expansion/deployments/1952.json` | Supply `0x4c26a8c3…138b` · denial `0x2f813549…fa12` · operator swap `0x623c753b…672d` |
| D8 | **ERC-4626 vault sibling (mock vault):** deposit 10, withdraw 2, redeem 4 shares, approvals cleared | PUBLIC-TESTNET (mock vault; real Spark `spUSDC` is now also live on Mainnet `196` in P1 above) | Manifest `vault-1952.json` | `0xf56ac33c…ef45` · `0xa0fa9c65…e62a` · `0x00b9a256…cda` |
| D9 | **Hosted continuous deterministic Testnet `1952` automation runner** (`sentinel-testnet-runner-01`, `fra1`, `https://167-99-242-24.sslip.io`, `services/runner/` zero-key control plane + `services/automation-runner/` sole bounded `1952` execution plane + `peridot-refresher.timer`) | PUBLIC-TESTNET | Hard-refuses chain `196`; private ports `8788`/`8789` strictly loopback-only behind Let's Encrypt Caddy HTTPS + Bearer auth. Live hosted droplet acceptance passed all 6 stages: EIP-191 enrollment, bounded grant (blk `47,850,378`), genuine no-op (blk `47,850,384`), `systemctl restart` SQLite recovery, headless swap (`0x4cef…9831`, blk `47,850,406`, dual-RPC matched), owner revoke (`0x023c…5394`, blk `47,850,411`), and single-block monotonic halt (blk `47,850,412`, `revoked`, zero post-revoke broadcasts). Prior local demo (`continuous-automation-demo-1952.json`) preserved untouched with append-only erratum (`continuous-automation-demo-1952-erratum.json`). | Live droplet acceptance: `evidence/release-20261130/ops/hosted-droplet-acceptance-1952.json` · Prior demo + erratum: `evidence/release-20261130/ops/continuous-automation-demo-1952.json`, `continuous-automation-demo-1952-erratum.json` |
| D10 | **Judge campaign `judge-02` & rolling renewal runbook** | PUBLIC-TESTNET | Provisioned `2026-12-02` with fresh EOA `0x8B6B7bd503B9e4A735EC0020A9A6CFc3Fc2D610f` and 7-day bounded grants through `2026-12-09`. Backed by rolling renewal runbook and `ops/price-refresher/refresh.mjs` (expiry guard preserved). | `deployments/session7/1952/judge-02/` · `evidence/release-20261130/ops/judge-renewal-runbook.md` |

---

## Product behaviour, factory readiness, mobile TWA & fork evidence

| # | Evidence | Label | Source |
|---|---|---|---|
| P1 | Browser-wallet E2E: Studio market creation, then supply, activate and Sentinel borrow | LOCAL | `evidence/fable/local-e2e-run-*.json`, `evidence/screenshots/local-e2e/` |
| P2 | **Independent rejections:** Market A (65% cap, 55% account policy) → `AccountPolicyRejected`; Market B (50% cap) → `MarketPolicyRejected` | LOCAL (simulation of real entry point) | `evidence/fable/local-e2e-run-20261126-133424.json` |
| P3 | Market isolation: a liquidation in market A leaves market B unchanged | LOCAL and FORK | `evidence/session2-ops/` |
| P4 | Operator cannot withdraw (`OwnerOnly`); revocation works; rejected borrow does not consume operator budget | Foundry tests | `contracts/test/` |
| P5 | Interest-rate cadence matches X Layer at 1 block/second (`blocksPerYear = 31,536,000`), so displayed APR equals real accrual | Test + on-chain check | Commit `586af97` |
| P6 | Sentinel v2 Uniswap V3 swap adapter on real `196` router (`1 WOKB → 82.164632 USDC`, 101 bps reverted without spending grant) | FORK (of `196`; subsequently proven live in Phase C above) | `evidence/session5-swap/fork.json` |
| P7 | Three versioned policy circuits (Market V1, Sentinel V1, Execution V2) rehearsed for CPU `#410` (23/23 vectors) | FORK (of `196`; subsequently published live as `#2`–`#4` above) | `docs/coordination/D8b-v2-three-circuits.md` |
| P8 | **`MainnetAccountFactory` + `UserMainnetPortfolioAccount` (EIP-1167, locked impl `owner=0x…dEaD`, capped beta `maxAccounts=10`):** 2-wallet live `196` fork-verified (`4/4` tests; zero cross-user access, native `#4`/`#5`/`#6` enforcement, outage-resilient owner recovery). **Unsigned and NOT yet deployed** pending founder approval and independent review. | FORK (of `196`, unsigned proposal) | `evidence/release-20261130/contracts/mainnet-factory-packet.json`, `docs/MAINNET_PRODUCT_RELEASE_AND_SEPARATION.md` |
| P9 | **OKX Onchain OS live verification & signed Android TWA APK:** live server-side OKX quotes + multi-chain balances (X Layer, Ethereum, Solana agree with independent RPCs); signed production Android TWA APK (`finance.peridot.sentinel`), Digital Asset Links verified live at `https://peridot-sentinel.vercel.app/.well-known/assetlinks.json`, Scheme v2/v3 verified (**physical Android device acceptance still pending**). | PUBLIC-MAINNET (read-only) + Build Verification | `evidence/release-20261130/ops/okx-live-20261130.json`, `apps/android-twa/` |

---

## Security verification summary

- **Live adapter bytecode verification:** Exact byte-for-byte masked bytecode match verified between live `SinglePoolSwapAdapter` (`0xEccBcD919d9A229CFb69D0a06696A2FAc7D9fC66`) and `src/swap/SinglePoolSwapAdapter.sol`. The Low-severity pre-use readback hardening remains in undeployed `CheckedSinglePoolSwapAdapter.sol`.
- **Outage-resilient owner recovery:** Verified across all 4 mainnet account contracts (`MainnetSentinelAccount`, `MainnetVaultAccount`, `MainnetAaveAccount`, `UserMainnetPortfolioAccount`) — owner withdrawal and direct underlying/share/aToken exit paths have zero dependency on TapeOut CPU or adapters.
- **TapeOut runtime & trust posture:** `TapeOutBeacon.owner() == 0x0` (renounced) and every Peridot mainnet policy call executes `checkRuntime()` pinning CPU `#410`, Beacon, and Implementation codehashes (failing closed on mismatch). By contrast, the official TapeOut Factory (`0x1f09…0761`) reports itself unsealed with a UUPS owner and unverified Sourcify implementation; see `docs/TAPEOUT_INTEGRATION.md`.
- **Spark `spUSDC` proxy trust assumption:** Spark's `spUSDC` vault on X Layer `196` is an ERC-1967 upgradeable proxy; `MainnetSparkVaultAdapter` pins its expected implementation and fails closed if upgraded, while owners retain direct `exitSparkShares` recovery.
- **Audit posture:** Internal Foundry, fuzz, invariant, and fork suites have been executed and independently re-verified, **never** presented as an independent third-party security audit. An independent review is required before deploying `MainnetAccountFactory` for third-party mainnet users.

---

## Do-not-claim list (honest boundaries as of 2026-12-03)

- **No public multi-user mainnet launch or TVL:** All three live X Layer Mainnet (`196`) accounts (Phase C Uniswap V3 `#4`, P1 Spark `spUSDC` `#5`, P2 Aave V3 `#6`) are small-notional, single-owner founder pilots that are now **100% closed, revoked, and 0-wei reconciled**. Public browser writes on Mainnet (`196`) remain disabled (`writesEnabled: false`), and `MainnetAccountFactory` (`d9b7eac`) is unsigned and undeployed pending independent review by Fable and explicit founder approval.
- **No independent third-party audit, partnership, or endorsement:** Internal tests and security reviews are not an independent audit. No partnership with or endorsement from OKX, X Layer, TapeOut, Uniswap, Spark, or Aave is claimed.
- **Testnet `1952` uses mocks and `DevelopmentReferenceProcessor`:** Testnet policy circuits do not run on TapeOut (no official testnet deployment exists); tokens, price feeds, swap venues, and mock vaults on `1952` are labelled mocks. Native TapeOut enforcement is on Mainnet `196` CPU `#410`.
- **Automation boundaries:** Hosted continuous scheduled execution (`sentinel-testnet-runner-01` at `https://167-99-242-24.sslip.io`) is deterministic and **strictly Testnet `1952`-only** (hard-refuses `196`). It is not continuous autonomous LLM trading or mainnet automation. The LLM runs (`codex-cli` on `196`, `claude -p` on `1952`) are discrete, bounded agent-directed sessions where the model holds zero keys.
- **Unimplemented / pending items:** Physical Android device acceptance for the signed TWA APK (`finance.peridot.sentinel`), price-triggered execution (planning-only), margin trading, and the LP lifecycle remain pending/disabled. No guaranteed yields or liquidation prevention are claimed.
