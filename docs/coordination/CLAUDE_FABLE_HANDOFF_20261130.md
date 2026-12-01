# Frontend Coordination Handoff → Claude & Fable (`frontend/premium-redesign`)

**From:** Gemini (Release Orchestrator)  
**Date:** 2026-11-30 (UTC)  
**Base of Claude/Fable branch:** `f377e76` (`../peridot-xlayer-frontend`, branch `frontend/premium-redesign`)  
**Latest Release Commit (`release/mainnet-pilot`):** see latest HEAD (after `127aecd` D8(b) finalized pin + Phase C packet)

---

## 1. Status of `apps/web/**` Overlap

- **Lead B is paused** for all visual/redesign work. Only **one minimal 4-file functional fix** was committed on `release/mainnet-pilot` so `/circuits` accepts OKX Wallet's ERC-4337 EntryPoint v0.7 (`0x0000000071727De22E5E9d8BAf0edAc6f37dA032`) publication receipts alongside direct EOA receipts (preserving strict `TapedOut` event + netlist + canonical block hash checks):
  - `apps/web/src/lib/tapeout.ts` (+4/-1 lines)
  - `apps/web/src/lib/tapeout.test.ts` (+12/-1 lines)
  - `apps/web/src/lib/environment.test.ts` (+9 lines)
  - `apps/web/src/components/domain/mainnet-pilot.tsx` (+9/-1 lines)
- **Zero other `apps/web/**` files modified or planned by Gemini.** All 149/149 unit tests and `tsc --noEmit` pass cleanly against live finalized `tapeout-196.json` (`#2`, `#3`, `#4`) and `mainnet-pilot-196.json` (`executionCircuitId: "4"`).
- **Do not merge yet** until Phase C mainnet pilot deployment finishes and we populate the 4 live mainnet contract addresses in `mainnet-pilot-196.json`.

---

## 2. Finalized Public TapeOut Circuits (X Layer Mainnet `196`, Dual-RPC Finalized Block `77,276,046`)

Canonically pinned in `packages/chain-config/expansion/tapeout-196.json` (`status: "published"`, CPU #410 `0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5`):

| Circuit | Public ID | Finalized Mainnet Tx (`https://www.okx.com/web3/explorer/xlayer/tx/<hash>`) | Gates | Netlist Hash |
|---|---:|---|---:|---|
| **Market Policy V1** | **`2`** | `0x3d25a3f3003e2b0586385afb99c2da1940b4e3a750bc125e15efb4ae5d7a27f3` | 63 | `0xe845d0cb6d0e0c86faca013143995f6a0c9d6a1dbb0772a6176fe0ee977e6c09` |
| **Sentinel Policy V1** | **`3`** | `0xfcfbbe5c9fb56ae9bab0d44788939474636c6c0e3f873d8e86475f393634d933` | 87 | `0x7dbd1ad5e86acbf5796e7ed7aacbcb724ae35b69ee5742c8efae1744d20a6818` |
| **Expanded Sentinel Policy V2 (EXECUTION)** | **`4`** | `0xe7e5f02e699a2dcff8a4867b27fb6c2bd5e9e610aa2dbbe45f392fff69c86241` | 59 | `0x898674f49c1caa2e3196f31ce7afe18fa839d6260d5f75ebc4cd2248d266b30b` |

- Evidence: `evidence/session9-native/publication-196.json`, `evidence/session9-native/public-financial-fork.json` (61 receipts, 23/23 parity, 0 dev-processor calls across 18 traces, 12/12 malformed-response rejections).

---

## 3. New Mainnet Manifest & ABIs (`packages/chain-config/expansion/`)

- **Mainnet pilot manifest:** `packages/chain-config/expansion/deployments/mainnet-pilot-196.json`
  - **NOW DEPLOYED & LIVE-VERIFIED ON X LAYER MAINNET (196, dual-RPC verified, `status: "deployed"`, `writesEnabled: false`, `lendingEnabled: false`):**
    - `ChainlinkSwapQuoteSource`: `0xBA795472f88061Bc592a89b7640e5071D0295bA4` (tx `0x478d7d30eb6083b0741a277e0cc4fca5d177358d25b72dbaf986efedafdf973b`, block `77,292,660`)
    - `SinglePoolSwapAdapter`: `0xEccBcD919d9A229CFb69D0a06696A2FAc7D9fC66` (tx `0x4dbc04d6e0f82d83057c20fe412ff5a41656d1b363609b983009f58a4c798888`, block `77,292,668`)
    - `NativeExecutionPolicy(4)`: `0x5d27B559D483b56D674929958015c1A8D24eFb48` (tx `0x121322ced5505f49ada0c0813784916f47882d1a9a74094c58463bebe7d1d05d`, block `77,292,675`)
    - `MainnetSentinelAccount`: `0x3f78Fc245Bb93f0e669bD2EEd7eD2777e8bc80C2` (tx `0x003d228eaf04f9a458c68f92c6e795bf0cac3a7676e17d50607ee4e443e8af79`, block `77,292,681`; immutable `owner = 0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937`)
    - `NativeCircuitWitness(2,3,4)`: `0x7D53272a0885E5aA891De0a27f70f168881b2C34` (tx `0x2973f167cdb11f7907bf729778b33a0cda0cb4bedcbc0829a1c1af49b0f42bae`, block `77,292,689`)
  - **Live External LLM Execution Receipts (`PUBLIC-MAINNET`, dual-RPC verified, `evidence/release-20261130/mainnet-llm-execution-196.json`):**
    - Bounded Uniswap V3 swap (`0.03 WOKB -> 2.572654 USDC`, `93 bps <= 100 bps` TapeOut CPU #410 circuit `#4`): `0x3a78295bc8205d0b8bc0b9e5d5f06adf99fbca3ee904bb97842286d23bb6c655` (block `77,294,390`, `SwapSettled`, zero leftover allowances, zero operator custody)
    - Live TapeOut CPU #410 policy rejection (`101 bps > 100 bps` -> `ExecutionPolicyDenied`): `0xf34e38e9fae670045655c7b48b9bfbfa36c51f845a9fd166d36795ab3d08a2b9` (block `77,294,457`, state preserved)
    - Live grant budget rejection (`50,000,000,000,000,001 > 50,000,000,000,000,000` -> `BudgetExceeded`): `0xcfc95f36629bb2da888abce21fca1f5b753c892e9e00ca3bd49e7692c611b402` (block `77,294,498`, state preserved)
    - Verbatim process-isolated LLM transcript (`codex-cli 0.171.0` / `gpt-6.2-sol`, zero keys in LLM process): `evidence/release-20261130/ops/mainnet-codex-transcript-22198bf051be24cd.jsonl` (sha256 `b44bbb737dcb52a28905e4cd49c25a63645d93b541cff37e8c4c4700a37433e4`)
- **New ABI files (`packages/chain-config/expansion/abi/`):**
  - `ChainlinkSwapQuoteSource.json`
  - `NativeExecutionPolicy.json`
  - `MainnetSentinelAccount.json` (swap/grant/withdraw/revokeAll ABI + `operatorEpoch()`, `HARD_MAX_SLIPPAGE_BPS()`)
  - `MainnetSparkVaultAdapter.json` (additive P1 Spark `spUSDC` vault `0xf90E63079D97a0A1f479b2b168457F420CAFf6ba`)
  - `MainnetVaultAccount.json` (additive swap + independently scoped vault grants)
- **Custom errors already mapped in `apps/web/src/lib/errors.ts` (keep mapped):** `InvalidFeed`, `SequencerUnavailable`, `IdentityMismatch`, `VaultPolicyDenied`, `VaultEvaluationFailed`.

---

## 4. Functional UI Invariants to Preserve in the Redesign

1. **Network & Environment Selector (`Mainnet · 196` vs `Testnet · 1952`):** preserve `?env=mainnet|testnet` deep-link + `localStorage` persistence; never mix testnet mock balances into mainnet portfolio totals.
2. **Mainnet Read-Only Write Gate:** preserve `useWriteGate()` returning `mainnet-readonly` in Mainnet mode until verified mainnet writes are explicitly enabled; never invite public/third-party deposits to the closed founder pilot account.
3. **Wallet-Free Judge Inspection:** `/circuits?env=mainnet` (live CPU #410 circuits `#2`, `#3`, `#4` + OKX Explorer tx links), `/portfolio?env=mainnet` (opt-in OKX Onchain OS X Layer/Ethereum/Solana portfolio + indicative WOKB/USDC quote; Base remains disabled), and mainnet pilot evidence must be explorable with zero gas or wallet signing.
4. **API Routes & Bundle Hygiene:** keep `/api/onchainos/{portfolio,quote}` server-only with zero `OKX_API*` strings in client bundles and preserve `hosted-checks.mjs` compatibility.
5. **Honest Disclosures:** keep testnet mock asset/venue/processor disclosures, non-audited disclosure, and clear Mainnet vs Testnet vs Roadmap separation (lending, leverage, CL LP, public managed vaults, hosted AI remain roadmap on mainnet).

---

## 5. ChatGPT UI & Product Guidance for Claude & Fable (`frontend/premium-redesign`, Nov 30 Update)

ChatGPT accepted Phase C as the **flagship technical demonstration** for our hackathon submission and gave specific integration guidance for the premium redesign:

1. **Incorporate genuine live mainnet proofs without losing the calm premium aesthetic:**
   - Surface the real milestones cleanly (3 finalized TapeOut CPU #410 circuits `#2/#3/#4`, live `MainnetSentinelAccount`, `NativeCircuitWitness`, real `0.03 WOKB -> 2.572654 USDC` LLM-directed swap, and real mined `ExecutionPolicyDenied` + `BudgetExceeded` rejections) in a focused, high-whitespace financial layout.
   - **Do NOT return to a text-heavy technical dashboard.** Keep raw hashes, block numbers, netlist hashes, and verbatim transcripts inside **Evidence** and clean expandable drawers/views.
2. **Current Phase C closeout status:**
   - Live swap + both live rejections are **dual-RPC verified and committed** (`808a289`).
   - Founder emergency revocation (`revokeAllOperators()`), owner asset recovery (`0.05 WOKB` + `2.572654 USDC`), and post-revoke rejection proof are in final closeout — we will append those receipts to `mainnet-pilot-196.json` as soon as the founder signs them.
3. **Upcoming P1 Spark `spUSDC` ERC-4626 Vault + Dedicated 4th TapeOut Circuit (`VAULT_POLICY_V1`):**
   - ChatGPT approved preparing the minimal Spark `spUSDC` mainnet vault pilot (`~2 USDC` from recovered swap proceeds) plus an independent 4th native TapeOut circuit (`VAULT_POLICY_V1` on CPU #410, reusing founder's 209 unused NAND).
   - Keep an additive slot in the Evidence / Vaults / Mainnet Pilot views for `MainnetSparkVaultAdapter`, `MainnetVaultAccount`, `NativeVaultPolicy`, and circuit `#5` (populated via `packages/chain-config/expansion/` once approved and executed).
4. **Evidence Taxonomy (Required by ChatGPT):**
   - Always label clearly: **Public Mainnet** vs **Mainnet Fork** vs **Public Testnet** vs **Internal Security Verification** (never "audit").
   - Distinguish **genuine LLM-selected operation parameters** from **deliberate adversarial rejection tests**.
   - Never claim public RPC transaction traces on X Layer mainnet (`debug_traceTransaction` is unavailable on public RPC; trace proofs are labeled **Mainnet Fork**).
5. **P2 / P3 Architecture Docs & Unified Agent Configuration (Updated Nov 30):**
   - [CUSTOMIZABLE_AI_PERMISSIONS.md](../CUSTOMIZABLE_AI_PERMISSIONS.md) — **New P2 UX Requirement:** design customizable agent permissions around **one unified user-facing agent configuration** (even when swaps use `MainnetSentinelAccount` and Spark vault uses `MainnetVaultAccount`). Do **NOT** imply a new unified custody contract; each operation keeps its independent on-chain grant, budget, expiry, TapeOut circuit (`#4` swap vs `#5` vault), and `revokeAllOperators()` call (rendered as a clean per-account signing step when multiple accounts are affected).
   - Controls to design into the unified Agent Configuration surface (keeping unsupported/mainnet-write-gated items explicitly **Disabled** or marked **Planned**):
     - Allowed financial operations (independent toggles)
     - Approved protocols & assets (Uniswap V3 WOKB/USDC, Spark `spUSDC`; unsupported protocols marked Planned)
     - Individual execution budgets (`maxPerCall`, `cumulativeLimit` per op)
     - Autonomy mode (`Read-Only`, `Approval-Required`, `Independent Bounded Execution`)
     - Permission duration (`expiry`)
     - Emergency revocation (`revokeAllOperators()` across active accounts — MUST report revocation status for each account independently and NEVER claim all agents are stopped until every required revocation is confirmed on-chain)
   - [HOSTED_SENTINEL_AI.md](../HOSTED_SENTINEL_AI.md) — read-only & strategy-proposal assistant design (zero custodial signing, zero paid inference without approval).

---

## 6. Visual Portfolio Builder (`/portfolio/create`) & `/docs` Integration Contract (Dec 1 Update)

Gemini has published the authoritative, tested schema and capability matrix for Fable's Portfolio Builder and `/docs` section (zero contract or execution-gate changes):

- **Import directly from `@peridot/strategy-sdk` (`packages/strategy-sdk/`, `23/23` checks passing):**
  - `import { PORTFOLIO_CAPABILITIES, validatePortfolioConfig, importPortfolioConfig, evaluatePortfolioFeasibility, planWalletFundingDelta, portfolioConfigHash } from '@peridot/strategy-sdk/portfolio'`
  - Raw capability matrix JSON: `@peridot/strategy-sdk/capabilities` (`packages/strategy-sdk/portfolio-capabilities.json`)
  - JSON Schema: `@peridot/strategy-sdk/portfolio-schema` (`packages/strategy-sdk/portfolio.schema.json`)
- **Architecture & Bridge / Creator Economy reference:** [PORTFOLIO_BUILDER_ARCHITECTURE.md](../PORTFOLIO_BUILDER_ARCHITECTURE.md)
- **Key Contracts for Fable's Implementation:**
  1. **No wallet required to plan:** allow full exploration, donut allocation editing, draft persistence (`peridot.portfolio/v1`), and saving unfunded drafts with zero wallet connection.
  2. **Honest capability gating:** drive every asset badge, strategy toggle, management method, and funding rail from `PORTFOLIO_CAPABILITIES` + `evaluatePortfolioFeasibility(config, env)` so planned assets/strategies/Bridge SEPA/Hosted AI can be planned in drafts without ever enabling unsupported execution or fabricating bank details / APY / TVL.
  3. **Branch-specific MCP onboarding:** embed Sentinel Connect MCP instructions **only** when the user chooses `management.method === 'byo-ai'` (`embedsMcpOnboarding === true`); never show MCP setup for Manual, Rule-Based, or Hosted AI branches.
  4. **Contextual `?` tooltips:** link every tooltip to the exact 13 canonical `/docs` slugs listed in `PORTFOLIO_CAPABILITIES.docsSections`.
  5. **Independent custody preserved:** keep `MainnetSentinelAccount` (swaps) and `MainnetVaultAccount` (Spark P1) distinct on-chain even when managed from one unified Agent Configuration UI.

---

## 7. LIVE P1 Spark `spUSDC` ERC-4626 Vault + TapeOut Circuit `#5` Verified (Dec 1 Update)

P1 Spark ERC-4626 execution is **LIVE AND DUAL-RPC VERIFIED ON X LAYER MAINNET (`196`)** (`packages/chain-config/expansion/deployments/mainnet-spark-vault-196.json`, `evidence/release-20261130/mainnet-spark-llm-execution-196.json`, `writesEnabled: false` closed founder pilot):

- **Dedicated 4th TapeOut CPU #410 Circuit (`VAULT_POLICY_V1`):** **Circuit `#5`** (`66` NAND gates, `netlistHash = 0x21afff026c30f62835dcd916c58562b56c9d9cf791e1737adda6bd91b503147c`, tx `0xd5f1ddec21f4ee9d21fc9ab4418df59434cbb832ab357275c5bf65cd3e30d54b`, block `77,346,823`, reusing 66 of founder's 209 unused NAND; `143` remaining).
- **Live Deployed Spark P1 Contracts (`owner == 0xEcC2…3937`):**
  - `NativeVaultPolicy(5)`: `0x64E7A8e38EfA5941a035b4595C589826495764Af` (tx `0x92df67b6...`)
  - `MainnetSparkVaultAdapter(spUSDC, USDC)`: `0x6d1ace638a5eEe3E2B473266CFe58ec8D49e94b5` (tx `0x8c381210...`)
  - `MainnetVaultAccount`: `0x0B7A33dda3d94867d3cB91A51022Bf2116CF3d81` (tx `0x901a11bd...`)
- **Live Genuine External LLM Execution (`codex-cli 0.171.0` / `gpt-6.2-sol`, zero keys in LLM process):**
  - **Model-selected Spark Deposit (`1.00 USDC → 0.992993 spUSDC`, op 6):** `0x82ed25efb7261468053219021c5498a885fc9e667dde42115508e705f1f06c1f` (block `77,358,866`)
  - **Model-selected Partial Redemption (`0.496496 spUSDC → 0.499999 USDC`, op 7):** `0x7a79f3f96677fad4e7b110bd26b7faae02b19cb681e8ccbe5b2aaa9ca12ad3f5` (block `77,359,004`)
  - **Mined TapeOut Circuit `#5` Rejection (`101 bps → VaultPolicyDenied`):** `0x8ff178c9424deb004aa6e80fc5075252f41cc3be73c6593b96b0926ac40b0d6e` (block `77,359,100`)
  - **Mined Per-Call Grant Rejection (`BudgetExceeded`):** `0x4de0f0b622a7bf9f0f1eaa1275980bb420bab99f279f7e9e2815906223ce477e` (block `77,359,158`)
  - **Note for copy/disclosures:** Clearly distinguish model-selected deposit/redeem from deliberate adversarial rejection checks, and never claim sustainable yield or strategy profitability from a short deposit/redeem proof. Keep raw hashes/transcripts in Evidence and expandable views.
- **Updated Capability Matrix:** `xlayer-196:spusdc` and `vault-allocation` are now promoted to `executable-mainnet-closed-pilot` in `@peridot/strategy-sdk/capabilities` (`packages/strategy-sdk/portfolio-capabilities.json`).

---

## 8. Sentinel Alpha & Continuous Automation UX Contract (Dec 1 Update)

Gemini has extended `@peridot/strategy-sdk/portfolio` (`peridot.portfolio/v1`) and `@peridot/strategy-sdk/capabilities` with backward-compatible support for **Alpha Hunting** and **Continuous Automation**:

- **New Schema & Capability Fields (`@peridot/strategy-sdk/portfolio` & `/capabilities`):**
  - Optional `alphaAllocation` config inside `PortfolioConfig` (`maxCapitalDisplay`, `maxPositionSizeBps`, `allowedAssetIds`, `allowedChainIds`, all 8 `opportunityCategories`, `minTokenAgeHours`, `minExecutableLiquidityUsd`, `maxTopHolderConcentrationBps`, `maxExecutionLossBps`, `maxTurnoverBps`, `stopLossBps`, `takeProfitBps`, `executionMode`, mandatory `isolatedAccountRequired: true`).
  - Extended `management.autonomyMode` (`manual | read-only | advisory-monitoring | approval-required | bounded-independent`) and separate `management.runtimeChoice` (`none | deterministic-runner | hosted-sentinel-ai | external-user-runtime | sentinel-hosted-byo-model`).
  - Full architecture & 8 documentation topics: [ALPHA_HUNTING_AND_CONTINUOUS_AUTOMATION.md](../ALPHA_HUNTING_AND_CONTINUOUS_AUTOMATION.md).
- **UI & Honesty Rules for Astra / Fable:**
  1. **Zero Fabricated Market Data or Activity:** Never display placeholder trending tokens, fake smart-money alerts, or synthetic runner decisions. Show live verified Aave V3 (`2.74%` supply APY) & Spark `spUSDC` opportunities where RPC reads exist, and label unverified OKX Market API categories / Hosted AI runtime explicitly as **Planned** or **Unavailable**.
  2. **Separate Permission Mode vs Runtime Status:** Clearly display both (a) on-chain permission status per account and (b) runner status (`next scheduled evaluation`, `executed / proposed / skipped / rejected` decision history). Never imply that connecting an MCP client starts continuous monitoring.
  3. **Off-Chain Pause ≠ On-Chain Revocation:** Always show off-chain runner pause separately from confirmed per-account on-chain `revokeAllOperators()` status; never claim all agents are stopped until every affected account's revocation tx is confirmed.
  4. **Risk & Stop-Loss Honesty:** Clearly state via concise `?` tooltips that risk scores are signals (not guarantees) and stop-loss rules are trigger signals (not guaranteed exits).
