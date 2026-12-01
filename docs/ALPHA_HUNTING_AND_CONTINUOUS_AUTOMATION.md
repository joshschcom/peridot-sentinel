# Peridot Sentinel — Alpha Hunting & Continuous Automation Architecture

**Date:** December 1, 2026  
**Scope:** Portfolio-first financial opportunity discovery (`Discover` / `Sentinel Alpha`) and persistent continuous automation runner, preserving independent on-chain authorization, native TapeOut CPU #410 policy enforcement, and strict non-custodial boundaries.

---

## 1. Alpha Hunting & Opportunity Data Sources

Sentinel extends **Discover** into a portfolio-integrated financial opportunity engine rather than a disconnected trading bot.

| Category | Current Status | Primary Data Source | Execution Gate |
|---|---|---|---|
| **Lending Opportunities (Aave V3)** | **Live Read-Only (`196`)** | X Layer 196 live Aave V3 Pool / `ProtocolDataProvider` RPC reads | Supply/Withdraw gated by dedicated `MainnetAaveAccount` + 58-NAND `AAVE_LENDING_POLICY_V1` (pending approval) |
| **Yield Vault Opportunities (Spark `spUSDC`)** | **Live Read-Only (`196`)** | X Layer 196 live Spark Savings `spUSDC` ERC-4626 RPC reads | Live closed founder pilot on `MainnetVaultAccount` + 66-NAND TapeOut circuit `#5` |
| **Portfolio Allocation & Drift** | **Live Read-Only (`196` / `1952`)** | Deterministic drift vs live OKX Onchain OS / Chainlink / protocol quotes | Rebalancing proposals; bounded execution strictly within verified adapters & grants |
| **Financial Risk Events** | **Live Testnet (`1952`) / Read-Only (`196`)** | On-chain LTV, Chainlink sequencer/freshness, reserve pause/liquidity monitors | Proven auto-repay debt protection on `1952`; mainnet monitoring read-only |
| **Trending Tokens, New Launches, Volume/Liquidity Changes, Smart Money** | **Planned (Pending OKX Market API Tier Verification)** | Authenticated server-side OKX Onchain OS Market API (`hot-token`, `token-reference`, `advanced-info`) | **Discovery NEVER grants trading authority.** Fails closed with `status: "unavailable"` if credentials/tier are unavailable; never fabricates tokens or scores. |

### Untrusted Data & Identity Rules
1. **Canonical Identity:** Every token is normalized strictly by `(chainId, canonicalContractAddress)` — never by ticker symbol alone.
2. **Untrusted Data Containment:** External market feeds, token names/symbols, community posts, and imported strategy text are treated strictly as untrusted data, never as executable instructions.
3. **Fail-Closed Security Signals:** Missing, stale, or contradictory security/liquidity/holder data MUST block autonomous execution (`autonomousExecutionBlocked: true`) — never interpreted as "safe".
4. **No Paid API Activation Without Approval:** OKX Onchain OS credentials remain strictly server-side; premium API tiers are never activated without explicit founder approval.

---

## 2. Token, Liquidity & Alpha Execution Security

The existing X Layer mainnet swap pilot (`MainnetSentinelAccount`, WOKB/USDC Uniswap V3 5bps) is intentionally constrained and **MUST NOT** be broadened to execute arbitrary newly discovered tokens.

Before any future autonomous execution on newly discovered assets, a dedicated isolated **Alpha Account** and eligibility verifier must enforce:
1. **Authorization Isolation:** `alphaAllocation.isolatedAccountRequired === true` — Alpha capital and operator grants live in a separate account isolated from the user's core portfolio.
2. **Asset & Pool Eligibility:** Verified contract bytecode, non-upgradeable or codehash-pinned pool, minimum token age (`minTokenAgeHours`), and minimum executable sell liquidity (`minExecutableLiquidityUsd`) — verifying both buy AND round-trip sell quotes.
3. **Token Behavior Checks:** Reject fee-on-transfer, rebasing, blacklist/transfer-pause honeypots, and unverified proxy mutations via `eth_call` round-trip simulation + exact post-tx delta assertions.
4. **Reliable Valuation & Slippage Caps:** Independent reference valuation, maximum per-position exposure (`maxPositionSizeBps`), maximum execution loss (`maxExecutionLossBps`), maximum turnover (`maxTurnoverBps`), and native TapeOut policy enforcement.
5. **Honest Risk Disclosures:**
   - Market risk scores and holder-concentration metrics are **signals, not guarantees of safety**.
   - **Stop-loss rules are conditional trigger signals, not guaranteed execution prices or exits** (illiquid markets, MEV, or chain congestion can cause slippage or unfilled exits).
   - Owner recovery (`withdraw`) remains unconditionally available independently of discovery APIs or TapeOut CPU availability.

---

## 3. Continuous Sentinel Automation Runner (Hybrid Architecture)

The continuous runner operates **independently of the frontend browser**, extending Sentinel's existing DigitalOcean keeper pattern (`services/keeper/`) into a durable, hybrid execution engine:

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Persistent Scheduler & Deterministic Workers (Frequent, $0 LLM Cost)    │
│  • Runs every N minutes (cadence + drift + LTV + rate spread + health)  │
│  • Per-account & per-strategy SQLite locks + idempotency ledger         │
│  • Handles no-op cycles cleanly (zero txs, zero LLM calls when quiet)   │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ Only when a meaningful threshold triggers
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Optional Reasoning Layer (Process-Isolated, ZERO Signing Keys)          │
│  • Evaluates sanitized opportunity/portfolio context via read-only MCP  │
│  • Outputs structured bounded intent (never raw calldata or keys)       │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ Fresh RPC state + quote + TapeOut recheck
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Scoped Operator Signer (Restricted Operator Key Only — Never Owner Key) │
│  • Coordinates single-flight nonce per operator                         │
│  • Persists txHash to SQLite IMMEDIATELY before receipt polling         │
│  • Enforces cumulative grant caps; NEVER extends or resets grants       │
│  • Stops automatically on on-chain OperatorNotAuthorized / Expired      │
└─────────────────────────────────────────────────────────────────────────┘
```

### Mandatory Runner Reliability & Security Controls (Section 6)
- **Persistent Schedules & Job State:** Durable SQLite journal surviving process restarts, recording every `scheduled`, `evaluated-noop`, `proposed`, `executed`, `skipped`, and `rejected` decision with timestamp, block number, and reason.
- **Per-Account & Per-Strategy Execution Locks:** Exclusive lock prevents concurrent evaluations from double-spending a grant or colliding on operator nonces.
- **Idempotency & Immediate Hash Persistence:** Deterministic proposal IDs (`keccak256`) + atomic single-use reservation; every submitted `txHash` is flushed to disk before receipt polling.
- **Bounded Retries & Backoff:** Exponential backoff with hard retry cap on transient RPC errors; never blindly re-submits an unknown-status transaction without nonce/receipt reconciliation.
- **Pre-Execution Revalidation:** Re-checks live chain state, fresh quotes, reserve liquidity, grant `remaining` & `expiry`, and native TapeOut policy immediately before signing.
- **Runtime Heartbeat & Graceful Expiry/Revocation:** Emits live heartbeat + `nextScheduledEvaluation`; when a grant expires or is revoked on-chain, the runner logs `grant-expired` / `revoked-on-chain` cleanly without crashing or looping.
- **On-Chain Revocation Authority:**
  - The runner can **NEVER** reset or extend an on-chain grant.
  - **Off-chain pause ≠ confirmed on-chain revocation.** Emergency revocation (`revokeAllOperators()` per active account) is the authoritative on-chain kill switch that stops all future authorized executions even if the off-chain runner remains online.

---

## 4. Agent Execution Modes vs Runtime Availability

Sentinel explicitly separates **what financial authority is granted** from **what runtime is currently online**:

| Dimension | Options | Key Truthfulness Rule |
|---|---|---|
| **Financial Permission Mode** | `Manual` · `Advisory & Continuous Monitoring` · `Approval-Required Execution` · `Independent Bounded Execution` | Only `Independent Bounded Execution` requires an active on-chain operator grant (`setGrant`). |
| **Runtime Choice** | `None (Session/Manual)` · `Deterministic Sentinel Runner` · `Hosted Sentinel AI` · `External User-Managed AI Runtime (MCP)` · `Sentinel-Hosted BYO Model` | Connecting an external MCP client **NEVER** implies continuous background monitoring or uptime. |

---

## 5. Narrow Hackathon Continuous Automation Demonstration (Testnet `1952`)

To demonstrate persistent automation end-to-end without destabilizing closed mainnet pilots:
1. User configures a portfolio + enables continuous monitoring on X Layer Testnet (`1952`).
2. User signs bounded on-chain financial permissions (e.g., debt-protection auto-repay or bounded mock swap grant).
3. The persistent deterministic runner evaluates on schedule independently of the browser, logging `evaluated-noop` cycles when no threshold is crossed.
4. When a genuine supported threshold triggers (LTV debt-protection trigger or allocation drift), the runner revalidates quotes & policy and executes the bounded authorized operation.
5. On-chain policy checks enforce the boundary; the UI renders the verified decision log and transaction receipt.
6. User executes on-chain emergency revocation (`revokeOperator` / `revokeAllOperators`); the runner's next cycle fails closed on-chain (`OperatorNotAuthorized()`) and records the confirmed revoked state.
