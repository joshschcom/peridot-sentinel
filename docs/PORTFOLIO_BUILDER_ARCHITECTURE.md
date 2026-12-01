# Peridot Sentinel — Visual Portfolio Builder, Creator Economy & Bridge Architecture

**Date:** December 1, 2026  
**Owner:** Gemini (Release Orchestrator & Backend/Contracts Lead)  
**Frontend Implementation Partner:** Claude & Fable (`frontend/premium-redesign`, `/portfolio/create` & `/docs`)  
**Machine-Readable Contracts:**
- Versioned Schema & Validator: `packages/strategy-sdk/portfolio.ts` (`@peridot/strategy-sdk/portfolio`)
- JSON Schema: `packages/strategy-sdk/portfolio.schema.json` (`@peridot/strategy-sdk/portfolio-schema`)
- Authoritative Capability Matrix: `packages/strategy-sdk/portfolio-capabilities.json` (`@peridot/strategy-sdk/capabilities`)

---

## 1. Core Architectural Boundary: Configuration ≠ Financial Authorization

The Portfolio Builder strictly separates **declarative portfolio planning** (`peridot.portfolio/v1`) from **on-chain financial authority**:

1. **Zero Wallet Required to Explore or Plan:** Users can browse assets, build allocations, compose or import strategies, review disclosures, and save unfunded portfolio drafts (`localStorage` / exported JSON) without connecting a wallet.
2. **Imported Configs & Strategies Never Grant Authority:** `importPortfolioConfig()` and `importStrategy()` explicitly reject private keys, mnemonics, URLs, signatures, raw calldata, and `grant` fields (`grantsAuthority: false`). Creators never gain custody or operator rights when a user adopts their strategy.
3. **One Unified Interface Over Independent Accounts:** Users configure swaps (`MainnetSentinelAccount`) and ERC-4626 vaults (`MainnetVaultAccount`) from one Portfolio Builder UI, while each operation keeps its independent on-chain smart account, grant tuple `(operator, adapter, op, asset)`, budget, expiry, native TapeOut CPU #410 circuit (`#4` swap, dedicated vault policy circuit), and `revokeAllOperators()` path. No new monolithic custody contract is introduced merely to unify UI presentation. When an emergency stop spans multiple accounts, the UI MUST report each account's revocation status independently and MUST NOT claim all agents are stopped until every necessary revocation is confirmed on-chain.
4. **Wallet & Network Verification Gate:** Financial funding, allocation swaps, and `setGrant` authorizations require explicit wallet connection, chain ID verification (`196` or `1952`), transaction hash persistence before receipt polling, and closed-pilot gate enforcement.

---

## 2. Authoritative Execution Feasibility Matrix (As of Dec 1, 2026)

Consume `PORTFOLIO_CAPABILITIES` (`@peridot/strategy-sdk/capabilities`) and `evaluatePortfolioFeasibility(config, env)` directly so the UI never hardcodes outdated capability flags:

| Portfolio Builder Area | X Layer Mainnet (`196`) | X Layer Testnet (`1952`) | Notes & Honesty Constraints |
|---|---|---|---|
| **Assets — USDC / WOKB** | `executable-mainnet-closed-pilot` | `executable-testnet-demo` (`mUSDC`, `mWOKB`, `mCOL`) | Mainnet restricted to founder pilot (`0x3f78…80C2`); public users plan & inspect read-only. |
| **Assets — Spark `spUSDC`** | `planned` (`p1ProposalReady: true`) | `executable-testnet-demo` | P1 contracts + 66-NAND TapeOut circuit `#5` fork-verified; flips to `executable-mainnet-closed-pilot` only after founder approval & live deployment. |
| **Assets — ETH / SOL** | `read-only` (OKX Onchain OS) | `read-only` | Live balance visibility only; no cross-chain execution. |
| **Assets — EUR Fiat, BTC, Tokenized Stocks, ETFs, RWAs** | `planned` | `planned` | Planning drafts only. Distinguish fiat from stablecoins and tokenized securities from conventional shares. |
| **Strategies — Hold / Bounded Swap** | `executable-mainnet-closed-pilot` | `executable-testnet-demo` | Mainnet swap gated by TapeOut CPU #410 circuit `#4` (`<= 100 bps`). |
| **Strategies — Lending / Debt Protection / Studio Import** | `planned` | `executable-testnet-demo` | Live auto-repay keeper & `StrategyRegistry` proven on `1952`; mainnet lending out of pilot scope. |
| **Strategies — Yield Farming, Auto-Compounding, Lending Loops, CL LP, Leverage, Composition** | `planned` | `planned` | `lending-loops` & `leveraged-trading` require explicit `leverageRiskAcknowledged === true` even in planning drafts. |
| **Management — Bring Your Own AI (MCP)** | `executable-mainnet-closed-pilot` | `executable-testnet-demo` | Embeds Sentinel Connect MCP **only** on this branch; session-scoped (no continuous background monitoring). |
| **Management — Manual** | `executable-mainnet-closed-pilot` | `executable-testnet-demo` | Owner signs directly; zero operator grants needed. |
| **Management — Rule-Based** | `planned` | `executable-testnet-demo` | Testnet debt-protection keeper live; persistent mainnet automation planned. |
| **Management — Hosted Sentinel AI** | `planned` | `planned` | Read-only & proposal assistant designed in `HOSTED_SENTINEL_AI.md`; zero paid inference active. |
| **Funding — Wallet / Crypto Transfer** | `executable-mainnet-closed-pilot` | `executable-testnet-demo` | Delta-minimal planner (`planWalletFundingDelta`) preserves existing target assets without unnecessary sell-and-repurchase. |
| **Funding — Bank Transfer (Bridge SEPA EUR)** | `planned` | `planned` | Pending Bridge account capability verification; never fabricate IBAN details. |

---

## 3. Portfolio-Wide Allocation & Non-Atomic Activation Architecture

### Delta-Minimal Funding & Rebalancing
- **Funding Planner (`planWalletFundingDelta`):** Computes exact integer basis-point targets (`target = floor(total * weightBps / 10000)`) and subtracts existing holdings so target assets already in the wallet are retained (`action: "keep"`) instead of sold and repurchased.
- **Drift-Gated, Cost-Aware Rebalancing (Future Runtime):** Rebalancing never executes unconditional daily trades. Every scheduled check must evaluate:
  1. Actual weight drift `>= maxDriftBps`
  2. Live route cost + slippage + gas `<= maxTransactionCostBps` (and `<= 100 bps` TapeOut CPU #410 limit)
  3. Sufficient pool/vault liquidity and minimum liquid reserve (`minLiquidReserveBps`)
  4. Active, unexpired on-chain operator grant with remaining budget
- **Bound Funding Plans:** Before signing any funding transfer, the plan binds `(chainId, recipient, assets[], amountRaw[], expiryUnix)` into the review payload; any mismatch cancels submission.

### 9-State Non-Atomic Activation Lifecycle
Asynchronous funding, swap/vault allocation, and operator authorization are tracked as **independent states** — never presented as one atomic transaction:

`pending-funding` → `partially-funded` → `ready-to-allocate` → `allocation-in-progress` → `allocation-complete` → `authorization-pending` → `active` (plus `paused` and `recovery-required`).

Every submitted transaction hash MUST be persisted to local storage immediately upon wallet submission (before receipt polling) to prevent duplicate execution on RPC lag or page reload.

---

## 4. Future Architecture Pillars

### A. Multi-Operation Agents & Persistent Automation
- **Today (Pre-Freeze):** Unified Agent Configuration UI dispatches independent per-account transactions to `MainnetSentinelAccount` (`SWAP=5`) and `MainnetVaultAccount` (`VAULT_DEPOSIT=6`, `VAULT_REDEEM=7`, `VAULT_WITHDRAW=8`), paired with process-isolated MCP sessions (`services/mcp-mainnet/`, `services/mcp-mainnet-vault/`).
- **Next-Gen (`SentinelAccountV3`, Post-Audit Roadmap):** Codehash-pinned adapter allowlist registry, rolling-window budgets (per-24h / per-7d), curated TapeOut circuit catalog, and KMS/TEE-isolated persistent automation workers holding zero user custody with automatic dead-man switches.

### B. Community Strategies & Creator Economy (Commercial Proposal Only)
- **Immutable Publishing:** Builds directly on `StrategyRegistry` (`packages/strategy-sdk/registry.ts`) where published `(creator, series, version)` entries are immutable and content-hashed (`keccak256`).
- **Zero Adopter Custody:** Adopting a published strategy copies only its validated declarative parameters; creators never receive operator authority or fee-withdrawal rights over adopter accounts.
- **Truthful Performance Labeling:** Never fabricate APY, historical returns, TVL, or adopter counts. Always separate **Estimated APY** (current protocol rate), **Realized Performance** (verified on-chain cashflow history), and **Backtests** (simulated historical models).
- **Illustrative Commercial Fee Model (Proposal Only — Not Implemented / Not Authorized for Collection):**
  - Free strategies, subscription/licensing fees, or performance fees with creator/Peridot revenue sharing (e.g., illustrative `10%` fee on eligible net profit above high-water mark, split `70%` creator / `30%` Peridot).
  - **Prerequisites before any fee implementation:** reliable cashflow-adjusted accounting across deposits/withdrawals, per-adopter high-water mark tracking, smart-contract security audit, and legal/regulatory review.

---

## 5. Bridge.xyz EUR / SEPA Funding Investigation & Architecture

### Repository & Account Status Audit (Dec 1, 2026)
- **Codebase scan (`peridot-xlayer`):** Zero existing Bridge.xyz client code, webhook routes, or credentials exist in `peridot-xlayer`. Peridot's existing Bridge account credentials and enabled product permissions live outside this repository and must be verified via Bridge's dashboard/API before enabling sandbox or production flows.
- **Strict Non-Fabrication Rule:** Until verified server-side Bridge credentials and account permissions are configured and approved by the founder, the **Bank Transfer (SEPA EUR via Bridge)** rail remains strictly `status: "planned"` and MUST NEVER display fabricated IBANs, mock routing numbers, or active bank deposit instructions.

### Pre-Activation Verification Checklist (Required Before Sandbox or Live Enablement)
1. **Supported Settlement Networks:** Query Bridge's enabled rails — **do NOT assume direct X Layer (`196`) settlement is supported**. If Bridge settles USDC to Ethereum, Base, Arbitrum, Polygon, or Solana, any transfer into X Layer requires an explicit, separate, non-atomic cross-chain settlement step (never auto-bridged or disguised as atomic).
2. **Account Permissions & Currencies:** Verify enabled customer KYC/KYB tier, EUR SEPA virtual accounts (`virtual_accounts`), liquidation addresses, supported stablecoins (`USDC` / `EURC`), minimum/maximum transfer sizes, SEPA fee schedule, and eligible jurisdictions (EEA/EU vs restricted countries).
3. **Sandbox Availability:** If Bridge sandbox credentials are supplied in server-side env (`BRIDGE_API_KEY`, `BRIDGE_WEBHOOK_SECRET`, `BRIDGE_ENV=sandbox`), prepare an explicitly labeled **"Bridge Sandbox Demo"** flow before any real customer payment flow.

### Target Server-Side Architecture (Zero Client Secrets)
```
Browser (/portfolio/create Step 6)
  │  Authenticated user session + wallet ownership signature (EIP-4361 / SIWE)
  ▼
Vercel Server Routes (/api/bridge/*) — BRIDGE_API_KEY stays strictly server-side
  ├── POST /api/bridge/kyc-link         → Create/fetch Bridge customer + hosted KYC link
  ├── POST /api/bridge/virtual-account  → Provision personal EUR SEPA IBAN bound to verified customer & destination
  ├── GET  /api/bridge/deposits         → Read reconciled deposit status (pending → settled → ready-to-allocate)
  └── POST /api/bridge/webhook          → Verify Bridge webhook signature + idempotency key + customer ownership
                                           → Update portfolio activationState cleanly without duplicate credits
```

- **Security Controls:** Server-only API keys, cryptographic webhook signature verification, idempotency keys on every mutation, strict binding between authenticated user / verified wallet / Bridge `customer_id`, reconciliation ledger against on-chain USDC receipts, and explicit founder approval before activating any real customer payment, recurring SEPA funding, or off-ramp flow.
