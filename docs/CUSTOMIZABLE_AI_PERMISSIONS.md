# Peridot Sentinel — Customizable AI Permissions Architecture (P2)

**Status:** Architecture & Pre-Freeze Feasibility Assessment  
**Date:** November 30, 2026  
**Scope:** Non-custodial, typed-operation delegation for AI agents without arbitrary execution (`delegatecall` / untyped `call` are permanently excluded).

---

## 1. Executive Summary & Unified User-Facing Agent Configuration (P2)

**Core Product Principle — One User Interface, Independent On-Chain Custody:**
Users should configure and manage their AI agent through **one unified user-facing agent configuration screen**, even when swap execution (`MainnetSentinelAccount`) and ERC-4626 vault execution (`MainnetVaultAccount`) live in separate underlying smart accounts.

- **No Custody Consolidation Required:** Do **not** introduce a new custody or monolithic account architecture merely to unify the frontend experience. Each financial operation retains its own independent on-chain smart account, grant tuple `(operator, adapter, op, inputAsset)`, per-call/cumulative budget, expiry timestamp, native TapeOut CPU #410 circuit (`#4` for swaps; `#5` for Spark vault), and revocation path.
- **Unified Frontend Abstraction:** The UI aggregates active state across supported accounts into a single **Agent Configuration** panel where the user selects:
  1. **Autonomy Mode:** `Read-Only` | `Approval-Required (Owner Signs)` | `Independent Bounded Execution`
  2. **Allowed Financial Operations:** independent toggles for Swap (`WOKB↔USDC`), Spark Vault Deposit (`USDC→spUSDC`), Spark Vault Redeem (`spUSDC→USDC`), and planned/disabled future operations
  3. **Approved Protocols & Assets:** Uniswap V3 5bps (`WOKB`/`USDC`) and Spark Savings (`spUSDC`/`USDC`) enabled where deployed; unsupported protocols/chains explicitly disabled or marked **Planned**
  4. **Individual Execution Budgets:** independent `maxPerCall` and `cumulativeLimit` inputs per operation/asset
  5. **Permission Duration:** per-operation or synchronized `expiry` window (`1h`, `24h`, `7d`, custom)
  6. **Emergency Revocation:** single **Emergency Stop** flow that clearly lists every affected underlying account, submits explicit `revokeAllOperators()` per active account (bumping each account's `operatorEpoch` in O(1)), **reports revocation status for each account independently**, and **MUST NOT claim all agents are stopped until every necessary revocation is confirmed on-chain**
- **Transparent Multi-Account Signing:** When a unified configuration change spans two underlying smart accounts (e.g., updating a swap grant on `MainnetSentinelAccount` and a vault grant on `MainnetVaultAccount`), the UI presents a clean numbered signing checklist — one reviewed wallet signature per affected account — rather than hiding custody boundaries.

**Key Pre-Freeze Feasibility Finding (Before December 2, 2026):**
The already-deployed `MainnetSentinelAccount` (`0x3f78Fc245Bb93f0e669bD2EEd7eD2777e8bc80C2`) and additive `MainnetVaultAccount` **already implement every on-chain primitive required for this unified configuration** — with **zero contract redeployment** required for the live mainnet swap pilot:

```solidity
mapping(uint256 epoch =>
  mapping(address operator =>
    mapping(address adapter =>
      mapping(uint8 op =>
        mapping(address inputAsset => Grant(maxPerCall, remaining, expiry))
      )
    )
  )
)
```

| Capability | Supported Today (No Redeploy) | Next-Gen Account (Post-Dec 2 Roadmap) |
|---|---|---|
| **1. Read-only agents** | **Yes** — `MAINNET_MCP_EXECUTE=0` + zero signing key (`mainnet_read_account`, `mainnet_read_grant`, `mainnet_okx_quote`, `mainnet_simulate_swap`) | Unified read-only session tokens + multi-account portfolio view |
| **2. Approval-required execution** | **Yes** — MCP generates deterministic `proposalId` + verified calldata (`mainnet_simulate_swap`), owner signs manually in browser wallet (`owner` bypasses operator grant) | One-click wallet approval queue in web UI with pre-execution TapeOut simulation badge |
| **3. Independent bounded execution** | **Yes** — Owner calls `setGrant(operator, adapter, op, asset, maxPerCall, cumulativeLimit, expiry)` for bounded autonomous operator execution | Rolling-window budgets (per-24h / per-7d) + multi-operator role presets |
| **4. Per-operation selection** | **Yes** — Independent opcodes (`SWAP=5`, `VAULT_DEPOSIT=6`, `VAULT_REDEEM=7`, `VAULT_WITHDRAW=8`); granting one NEVER authorizes another | Extended typed adapter opcodes (e.g., lending repay, stablecoin rebalance) |
| **5. Approved protocols & assets** | **Fixed immutable pins** (Uniswap V3 5bps WOKB/USDC + Spark `spUSDC`); prevents runtime target spoofing | Owner-governed timelocked adapter allowlist registry (codehash-pinned per adapter) |
| **6. Independent budgets** | **Yes** — Separate `(maxPerCall, remaining)` tuple per `(operator, adapter, op, inputAsset)` | Optional USD-denominated aggregate daily cap across assets via Chainlink feeds |
| **7. Expiration & revocation** | **Yes** — Per-grant `expiry` timestamp, selective `revokeGrant(...)`, and O(1) instant `revokeAllOperators()` (`++operatorEpoch`) | Automatic dead-man switch + anomaly-triggered pause hooks |
| **8. Persistent autonomous execution** | **Out of scope for Dec 2** (local/session-scoped MCP operator only) | Managed or self-hosted durable worker with isolated HSM/KMS session keys + heartbeat caps |
| **9. Multichain permissions** | **Read-only multichain portfolio today** (X Layer, Ethereum, Solana via OKX Onchain OS) | Canonical signed permission manifests deployed to per-chain Sentinel accounts with cross-chain budget telemetry |

**Recommendation for December 2 Feature Freeze:**
- **Retain the live deployed mainnet contracts untouched** (do not redeploy `MainnetSentinelAccount` or weaken any immutable codehash/runtime pin).
- Deliver a **functional UI/MCP Permission Builder** on top of the existing `setGrant` / `revokeGrant` / `revokeAllOperators` + `MAINNET_MCP_EXECUTE` modes (Testnet live + Mainnet closed-pilot / read-only preview) allowing owners to choose:
  1. **Agent Autonomy Mode:** `Read-Only` | `Approval-Required (Owner Signs Proposal)` | `Independent Bounded Operator`
  2. **Operation Toggles:** `Swap (WOKB→USDC)`, `Swap (USDC→WOKB)`, `Vault Deposit (spUSDC)`, `Vault Redeem (spUSDC)`
  3. **Budget & Lifetime Controls:** `maxPerCall`, `cumulativeLimit`, and `expiry` (`1h`, `24h`, `7d`, custom)
  4. **One-Click Kill Switch:** `revokeAllOperators()` (bumps `operatorEpoch` immediately in O(1))

---

## 2. Three Execution Autonomy Modes

### Mode A — Read-Only Agent (Zero Execution Authority)
- **On-chain state:** Zero active grants (`remaining == 0`, `expiry == 0`).
- **MCP server config:** `MAINNET_MCP_EXECUTE=0`, no `MAINNET_OPERATOR_KEY` loaded in any process.
- **Capabilities:** Inspect account balances, OKX Onchain OS quotes/portfolios, Chainlink execution quotes, Spark ERC-4626 previews, and dry-run simulations via `eth_call`.
- **Failure mode:** Any attempt to call an execution tool fails closed (`EXECUTION_DISABLED`) before signing.

### Mode B — Approval-Required Execution (Human-in-the-Loop)
- **On-chain state:** Zero active operator grants required.
- **Flow:**
  1. External LLM or Sentinel Assistant calls `simulate_*` over MCP, which verifies live Chainlink/Spark quotes, TapeOut CPU #410 circuit pass, and exact token deltas, producing a content-addressed `proposalId` + exact calldata.
  2. Frontend displays plain-language summary (input amount, min output, slippage bps vs TapeOut limit, expiry deadline, exact target contract).
  3. Owner reviews and signs the transaction manually in their browser wallet (OKX Wallet / EIP-1193). Because `msg.sender == owner`, the contract skips operator grant deduction while still enforcing all adapter, Chainlink/Spark, and settlement invariants.

### Mode C — Independent Bounded Execution (Delegated Operator)
- **On-chain state:** Owner signs explicit `setGrant(operator, adapter, op, inputAsset, maxPerCall, cumulativeLimit, expiry)` for each permitted operation.
- **Triple-layer defense in depth:**
  1. **Typed Contract Entrypoints Only:** No arbitrary `call`, no `delegatecall`, no raw token transfers to non-owner addresses. Output tokens always settle directly back to the owner's Sentinel account; temporary approvals are reset to `0` in the same transaction.
  2. **On-Chain Grant Accounting:** Enforces `operatorEpoch`, `block.timestamp < expiry`, `amount <= maxPerCall`, and `amount <= remaining` before any external call.
  3. **Native TapeOut CPU #410 Gate:** Evaluates dedicated hardware-style NAND circuits on X Layer mainnet (`circuit #4` for swaps; dedicated `VAULT_POLICY_V1` circuit for Spark ERC-4626 operations) with zero fallback to any development processor.

---

## 3. Non-Negotiable Security Invariants (Permanent)

1. **No Arbitrary Execution:** Neither current nor next-generation Sentinel accounts may expose generic `execute(address target, bytes calldata data)` to operators. Every permitted action must map to an audited, typed adapter interface with exact post-execution balance delta checks.
2. **Owner-Only External Custody:** Only `owner` may withdraw ERC-20 tokens (`withdraw`) or vault shares (`exitVaultShares`) out of the account. Operators can never transfer funds to themselves or third parties.
3. **Outage-Resilient Recovery:** `withdraw`, `exitVaultShares`, `revokeGrant`, and `revokeAllOperators` MUST never depend on TapeOut CPU, Chainlink, Uniswap, or Spark availability.
4. **Operation Isolation:** A swap grant (`op = 5`) can never authorize a vault deposit (`op = 6`) or redemption (`op = 7`); a deposit grant can never authorize a redemption; and swap circuits (`#4`) can never authorize vault opcodes (enforced both in Solidity and inside the TapeOut NAND netlists).

---

## 4. Next-Generation Account Architecture (Post-Dec 2 Roadmap)

When expanding beyond the closed founder pilot into a multi-user production release (after independent external smart-contract security audit), the next-generation `SentinelAccountV3` introduces four additive modules without breaking the security invariants above:

1. **Timelocked Codehash-Pinned Adapter Registry:** Owners can enable/disable verified protocol adapters (additional Uniswap V3 pools, Spark/ERC-4626 vaults, audited lending markets) pinned by immutable `codehash` + implementation check, eliminating hardcoded constructor-only protocol sets while preserving spoofing immunity.
2. **Rolling-Window Budget Grants:** Extends `Grant` with `(windowSeconds, windowLimit, windowSpent, windowStart)` alongside `maxPerCall` and `cumulativeLimit`, enabling bounded recurring strategies (e.g., max `\$100/day`, `\$500/week`) without manual re-granting.
3. **Per-Account Policy Circuit Registry:** Allows owners to select from a curated catalog of verified TapeOut CPU #410 circuits (e.g., conservative `50 bps`, standard `100 bps`, vault-only, debt-protection LTV tiers) pinned by canonical `(cpu, circuitId, netlistHash)`.
4. **Persistent Autonomous & Multichain Execution:**
   - **Durable Execution Workers:** Event/schedule-driven operators using hardware-isolated session keys (KMS/TEE) that hold **zero user custody** and can only invoke owner-granted typed entrypoints.
   - **Multichain Permission Manifests:** A canonical signed JSON permission specification (mirroring `packages/sentinel-sdk` strategy templates) deployed independently to each chain's native Sentinel account (X Layer, Ethereum, and Solana program equivalents), with unified portfolio + remaining-budget visibility via OKX Onchain OS.
