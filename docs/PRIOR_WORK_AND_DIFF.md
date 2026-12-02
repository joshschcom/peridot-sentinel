# Peridot Sentinel: prior work and hackathon work

_Maintained by the Submission Documentation & Evidence Consistency Lead. Last updated 2026-12-02._

The X Layer × TapeOut Accelerate organizers allow reuse of existing code, provided the prior baseline is clearly disclosed. This document draws the exact boundary between pre-hackathon code and work built during the hackathon.

## The prior baseline (pre-hackathon)

The prior baseline is **exclusively** the tree at tag `pre-xlayer-hackathon`, commit `fae7cdad`. None of it was developed during the hackathon.

| | |
|---|---|
| Source | `PeridotFinance/peridot-contracts-2-5` (public) |
| Source commit | `e08e53632fbc3a5f08f7f4d14f45b1ea90e4b2e3`, on origin (linear descendant of `main@603e26f3`) |
| Imported path | `contracts/contracts/` → `contracts/src/core/` |
| Import method | `git archive`, committed tree only, pruned (see `contracts/src/core/BASELINE.md`) |
| What it contains | Compound-V2-derived lending controller (`Peridottroller`) and `PToken` accounting, interest-rate models, oracles, debt accounting, legacy isolated margin engine, interfaces, proxy, Lens, and mocks |
| Licenses | BSD-3-Clause (Compound-derived files) and MIT (Peridot files). Rights belong to PeridotFinance, which the founder should confirm. |

**Changes to the imported baseline during the hackathon:**
One file, `contracts/src/core/PToken.sol`, was patched (+4/−1 lines) to close known Compound-fork rounding issues:
- An exact-underlying redeem rounds burned shares **up** (previously rounded down).
- A mint that would round to zero shares reverts.

**Explicitly not reused:**
- The Soroban/Stellar **Peridot Markets** launchpad (separate product and brand).
- `PeridotV2-Frontend` (last push fell in the 2026-11-02 security-incident window; treated as untrusted).
- The legacy margin engine (assessed and deferred; see `docs/P1_MARGIN_FEASIBILITY.md`).

---

## Hackathon work (2026-11-25 onwards — X Layer × TapeOut Accelerate)

Everything after tag `pre-xlayer-hackathon` (`fae7cdad`) — **259+ commits** as of `2026-12-02` — was conceived, architected, implemented, tested, and verified during the hackathon.

| Area | Paths / Artifacts | What was built during the hackathon |
|---|---|---|
| **Native TapeOut Circuits (`#2`–`#6`) & Policy Engine** | `contracts/src/policies/`, `contracts/expansion/src/mainnet/`, `packages/circuit-sdk/` | Deterministic `PolicySpec` → TapeOut NAND netlist compiler, TAP-02 reference evaluator, context encoder, Studio Merkle templates, `PolicyRegistry`, `TapeOutPolicyAdapter`, `DevelopmentReferenceProcessor` (Testnet `1952` fallback), `NativeCircuitWitness`, and native mainnet policy adapters (`NativeExecutionPolicy`, `NativeVaultPolicy`, `NativeAavePolicy`) with on-chain `checkRuntime()` codehash pinning. **Five Peridot circuits fabricated and dual-RPC verified on X Layer Mainnet (`196`) TapeOut CPU `#410` (`0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5`):** `#2` Market V1 (63 NAND), `#3` Sentinel V1 (87 NAND), `#4` Execution V2 (59 NAND), `#5` Spark Vault V1 (66 NAND), `#6` Aave Lending V1 (58 NAND). |
| **Sentinel Studio Markets** | `contracts/src/markets/` | `MarketFactory`, `IsolatedController`, `MarketPToken`, `TestProfile` — permissionless isolated two-book lending markets with Merkle-proven policy registration and X Layer 1-block/s rate cadence (`blocksPerYear = 31,536,000`). Repay, liquidation, and seize are never gated by a circuit. |
| **Sentinel V1/V2, Mainnet Pilot & Factory Accounts** | `contracts/src/sentinel/`, `contracts/expansion/src/` | **V1 & V2 (Testnet `1952`):** `SentinelAccountFactory`, `SentinelAccount`, additive v2 typed adapters, operator enumeration, constant-time `revokeAllOperators` epoch.<br>**Live Mainnet `196` Founder Pilots:** `MainnetSentinelAccount` + `SinglePoolSwapAdapter` + `ChainlinkSwapQuoteSource` (Uniswap V3, Circuit `#4`, closed & 0-wei reconciled); `MainnetVaultAccount` + `MainnetSparkVaultAdapter` (Spark `spUSDC` ERC-4626, Circuit `#5`, closed & post-revoke verified); `MainnetAaveAccount` + `MainnetAaveV3Adapter` (Aave V3 USDC supply/withdraw, zero borrowing, Circuit `#6`, LLM execution verified, founder Step 6 closeout pending).<br>**Multi-user Mainnet Factory (unsigned, undeployed):** `MainnetAccountFactory` + EIP-1167 `UserMainnetPortfolioAccount` (locked impl `owner=0x…dEaD`, capped beta `maxAccounts=10`), 2-wallet live `196` fork-verified (`4/4` tests). Outage-resilient owner recovery verified across all 4 mainnet account contracts. |
| **OKX Onchain OS Integration** | `services/onchainos/`, `apps/web/src/app/api/` | Server-side OKX Onchain OS launcher (`with-okx-env.sh`), live swap quote proxy, and multi-chain portfolio balance aggregation (X Layer, Ethereum, Solana verified against independent RPCs; credentials strictly server-side, never bundled). |
| **Strategy SDK & Chain Config** | `packages/strategy-sdk/`, `packages/chain-config/` | `peridot.strategy/v1` portable strategy schema and export/import validation, four-axis capability manifest (`portfolio-capabilities.json`), generated ABIs, dual-RPC `1952` & `196` deployment manifests, and bytecode/manifest verifiers. |
| **Isolated External LLM MCP Agents** | `services/mcp/`, `services/mcp-v2/`, `services/judge-connect/` | Restricted tool-only MCP servers where external LLM processes (`claude -p` on `1952`; `codex-cli` on `196` across Phase C, P1, and P2) hold **zero private keys**, simulate before executing bounded actions, and hit real on-chain TapeOut circuit denials, `BudgetExceeded`, and post-revoke `OperatorNotAuthorized` reverts. |
| **Continuous Testnet `1952` Automation & Operations** | `services/runner/`, `services/automation-runner/`, `services/keeper/`, `services/indexer/`, `services/judge-demo/`, `ops/price-refresher/` | Reconciled two-plane runner (`docs/RUNNER_ARCHITECTURE_RECONCILIATION.md`): `services/runner/` (zero-key advisory & wallet-signed control plane) + `services/automation-runner/` (sole bounded `1952` execution & nonce plane, SQLite leases/idempotency, hard-refuses `196`, live 4-tx `PUBLIC-TESTNET` demo verified; cloud droplet hosting awaiting founder provisioning). Activity snapshot indexer, judge campaign automation (`judge-01`, `judge-02`), and recurring mock-oracle price refresher with expiry guard. |
| **Consumer-Strategy PWA, Verified Brand Marks & Android TWA** | `apps/web/`, `apps/android-twa/` | Next.js 16 strategy-first PWA (`/`, `/portfolio`, `/strategies`, `/discover`, `/studio`, `/connect`, `/circuits`, `/activity`), environment-locked separate hosted Vercel apps for Mainnet `196` (`https://peridot-sentinel.vercel.app`, `writesEnabled: false`) and Testnet `1952` (`https://peridot-sentinel-ubhj.vercel.app`), locally sourced verified token/network/protocol brand marks with provenance checks, and signed production Android TWA APK (`finance.peridot.sentinel`, DAL verified live on `assetlinks.json`, Scheme v2/v3 verified; physical Android device acceptance pending). |
| **Deploy Tooling, Verification & Evidence** | `contracts/script/`, `evidence/**`, `docs/**` | Pinned-commit keyless preflights, unsigned founder deployment packets, masked bytecode verification (`SinglePoolSwapAdapter` exact match), dual-RPC verification receipts, LLM transcripts, fork rehearsals, and security documentation. |

---

## Agents and attribution

Commits carry an `Agent:` attribution line:
- **Claude** (`claude-opus-5-5`): M0–M7 orchestration, integration, milestone acceptance, and testnet `claude -p` MCP verification.
- **Astra 6.2** (`gpt-6.2-astra` via Codex CLI + sub-agents A1–A6): M0–M7 contracts, TapeOut circuit SDK, adapters, MCP servers, and verified brand-mark asset pipeline.
- **Fable 5.2** (`claude-fable-5-2`): M0–M7 Next.js consumer-strategy frontend, browser E2E, and UI acceptance.
- **Gemini 4 Neon & Release Leads** (from 2026-11-30): Mainnet pilot contracts (`MainnetSentinelAccount`, `MainnetVaultAccount`, `MainnetAaveAccount`, `MainnetAccountFactory`), dual-RPC verification, continuous `1952` automation runner reconciliation, separate Mainnet/Testnet Vercel apps, Android TWA packaging, `judge-02` operations, and isolated external `codex-cli` mainnet pilot execution (zero keys in model process).
