# Peridot Sentinel — Cross-Protocol Net Yield Evaluation (Aave V3 vs Spark `spUSDC`)

**Status:** Architecture & Strategy Feasibility Evaluation (Pre-Freeze Design)  
**Date:** December 1, 2026  
**Scope:** Comparing live X Layer Mainnet (`196`) Aave V3 USDC net supply yield against Spark Savings `spUSDC` ERC-4626 yield under strict non-custodial, independent-account boundaries.

---

## 1. Objective & Hard Custody Boundary

A common user goal on X Layer Mainnet (`196`) is allocating idle Circle native `USDC` (`0xB6CEceAB302E2E4948951eE7843FC24E92933061`) to the higher risk-adjusted net yield between:
1. **Spark Savings `spUSDC`** (`0xf90E63079D97a0A1f479b2b168457F420CAFf6ba`, ERC-4626 vault — `\$88.6M+` TVL, `\$10.0M` immediate cash liquidity, `0%` deposit/redemption fees, live P1 account `MainnetVaultAccount 0x0B7A…3d81` gated by TapeOut CPU #410 circuit `#5`).
2. **Aave V3 X Layer `USDC` Reserve** (`Pool 0xE3F3Caefdd7180F884c01E57f65Df979Af84f116`, `PoolAddressesProvider 0xdFf4…e092` — variable supply APY driven by utilization, instant withdrawal up to available reserve cash liquidity, additive `MainnetAaveAccount` gated by dedicated TapeOut `AAVE_LENDING_POLICY_V1` circuit).

**Non-Negotiable Current Architecture Rule:**
- Today, `MainnetVaultAccount` (Spark) and `MainnetAaveAccount` (Aave V3) are **separate owner-custodied smart accounts**.
- **Operators MUST NEVER silently transfer assets between separate Sentinel accounts.** Neither account permits operators to withdraw tokens to any address other than `address(this)` (the account itself); only the `owner` can withdraw funds externally.
- Therefore, in the current release:
  - **Supported Today (Advisory + Per-Account Bounded Execution):** An AI agent reads live Spark `spUSDC` yield/liquidity and live Aave V3 USDC supply APY/liquidity, ranks the net yield, and either (a) executes within the user's pre-funded balance and independent grant on the chosen account, or (b) drafts a plain-language **Owner Reallocation Proposal** (Owner withdraws from Account A → funds Account B) for explicit manual wallet signing.
  - **Deferred to Next-Gen Account Architecture (`SentinelAccountV3`):** Automated cross-protocol reallocation inside a single smart account requires a unified, externally audited multi-adapter account holding both `MainnetSparkVaultAdapter` and `MainnetAaveV3Adapter` with per-adapter TapeOut policies and a dedicated cross-protocol rebalance grant.

---

## 2. Net Yield & Switching Decision Model (No Naive APY Chasing)

An agent evaluating whether to allocate or switch `Δ` USDC from Venue A to Venue B for expected horizon `H` (days) MUST compute **net annualized advantage after costs and risk constraints**, never raw headline APY:

$$\text{NetGain}_{\text{bps}}(H) = \left(\text{APY}_B - \text{APY}_A\right) \cdot \frac{H}{365} - \text{ExitCost}_A - \text{EntryCost}_B - \text{GasCost}_{\text{bps}}(\Delta) - \text{RiskSpread}_{A\to B}$$

### Mandatory Pre-Allocation Checks (Fail Closed)
1. **Available Withdrawal & Deposit Liquidity:**
   - Spark `spUSDC`: verify `maxDeposit(account) >= Δ` (for entry) and `maxRedeem(account) >= shares` + immediate on-chain USDC cash buffer (for exit).
   - Aave V3: verify `isActive && !isFrozen && !isPaused`, supply cap headroom `>= Δ`, and `availableLiquidity >= exitAssets` (high utilization can temporarily constrain instant withdrawals on Aave V3!).
2. **Execution & Rounding Costs:**
   - Include exact ERC-4626 share rounding (`previewDeposit` / `previewRedeem`), gas fee expressed in bps of `Δ` (on X Layer at `0.02 gwei`, a `~350k` gas tx costs `~0.000007 OKB ≈ \$0.0006`, which is `6 bps` on `\$10` and `0.06 bps` on `\$1,000` — small positions should NOT churn frequently!).
3. **Minimum Switching Hurdle (`minNetSpreadBps`):**
   - Require a positive net yield spread strictly above a configurable hurdle (e.g., `>= 50 bps` annualized after amortized costs) plus a cooldown window to prevent oscillation when Aave's utilization rate fluctuates.
4. **Protocol & Governance Risk Caps:**
   - Enforce per-protocol maximum exposure caps (`maxVaultPositionAssets` on Spark, `maxSupplyAssets` on Aave) and codehash/implementation identity pins (`checkIdentity()`) so an unexpected proxy upgrade immediately halts automated entry while keeping owner emergency exits open.
5. **Independent On-Chain Permissions & TapeOut Gates:**
   - Every deposit/supply and redeem/withdraw executes strictly under its own independent grant `(operator, adapter, op, asset)` and dedicated native TapeOut CPU #410 circuit (`#5` for Spark; dedicated `AAVE_LENDING_POLICY_V1` for Aave).

---

## 3. Honest Disclosure Requirement

- Short mainnet pilot demonstrations (depositing and redeeming `~1–2 USDC` over minutes) prove **bounded non-custodial execution, accounting accuracy, and native policy enforcement** — they **NEVER** establish sustainable yield, long-term APY stability, or strategy profitability.
- Live UI views must clearly label protocol rates as **Current Variable Protocol Rate (Observed at Block N)** and distinguish them from realized historical returns.

---

## 4. Next-Milestone Unified Multi-Protocol Account (`SentinelAccountV3`)

Once externally audited post-freeze, a single `SentinelAccountV3` can support bounded cross-protocol USDC allocation between Spark and Aave **without ever exposing arbitrary execution**:
- Holds both `MainnetSparkVaultAdapter` and `MainnetAaveV3Adapter` behind a codehash-pinned adapter allowlist.
- Keeps idle `USDC`, `spUSDC`, and `aUSDC` inside the **same owner-custodied account** — eliminating inter-account transfers entirely.
- Adds a dedicated typed `REBALANCE_YIELD` policy gate (or chains `VAULT_REDEEM` → `AAVE_SUPPLY` within independent per-operation grants and aggregate per-protocol caps) while retaining 100% owner-only external withdrawals (`withdraw`, `exitVaultShares`, `exitATokens`) independent of TapeOut CPU availability.
