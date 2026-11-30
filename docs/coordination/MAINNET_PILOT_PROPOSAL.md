# Peridot Sentinel — Founder-Funded Mainnet Pilot Proposal (UNSIGNED)

**Status:** UNSIGNED PROPOSAL — AWAITING FOUNDER APPROVAL (no mainnet contracts deployed; no mainnet funds spent)  
**Date:** 2026-11-30 (UTC)  
**Target Chain:** X Layer Mainnet (Chain ID `196`, RPC `https://rpc.xlayer.tech`)  
**Prerequisite:** D8(b) public TapeOut circuit fabrication complete and verified on CPU #410 (gives canonical `EXECUTION_CIRCUIT_ID`).  
**Fork Rehearsal Evidence:** [mainnet-pilot-fork.json](../../evidence/release-20261130/contracts/mainnet-pilot-fork.json) (X Layer 196 fork @ block `77,272,343`)

---

## 1. Scope & Risk Envelope

A restricted, founder-owned standalone Sentinel account executing bounded single-hop swaps on Uniswap V3, gated by the native TapeOut CPU #410 EXECUTION circuit.

- **Approved trading pair:** WOKB (`0xe538905cf8410324e03A5A23C1c177a474D59b2b`) ↔ Circle native USDC (`0xB6CEceAB302E2E4948951eE7843FC24E92933061`)
- **Approved venue:** Uniswap V3 SwapRouter02 (`0x4f0C28f5926AFDA16bf2506D5D9e57Ea190f9bcA`), Factory (`0x4B2ab38DBF28D31D467aA8993f6c2585981D6804`), 5-bps Pool (`0x9f73888Fb725A3409548BC8d2e42365AC063E148`)
- **Authoritative price source:** Chainlink X Layer OKB/USD (`0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE`), USDC/USD (`0xB8a08c178D96C315FbFB5661ABD208477391BC40`), Sequencer Uptime Feed (`0x45c2b8C204568A03Dc7A2E32B71D67Fe97F908A9`, 1-hour recovery grace)
- **Policy processor:** Native TapeOut CPU #410 (`0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5`), pinned codehashes + live beacon implementation (`0x977f…29B2`), exact 59-gate EXECUTION netlist (`0x898674f4…6b30b`), **zero dev-processor fallback**
- **Lending / third-party deposits / leverage:** **NONE** (`lendingEnabled: false`, closed founder-only pilot, no public factory, no arbitrary calls or delegatecalls)

---

## 2. Capital & Gas Economics (Observed @ Block `77,272,343`, OKB = \$84.56)

| Item | Amount (Native / Token) | Indicative USD | Recoverable? |
|---|---:|---:|---|
| **D8(b) TapeOut 3-circuit publication (separate approval)** | ≤ `0.004647 OKB` ceiling | ~\$0.39 | No (protocol/gas fees) |
| **4-Contract Pilot Deployment Gas** (`3,440,427` gas @ `0.02 gwei`) | `0.000069 OKB` (5× buffer: `0.000344 OKB`) | ~\$0.006 (5×: ~\$0.03) | No (gas) |
| **Lifecycle Gas** (grant + swap + revokeAll + 2 withdrawals: `812,997` gas) | `0.000016 OKB` (5× buffer: `0.000081 OKB`) | ~\$0.001 (5×: ~\$0.007) | No (gas) |
| **Founder Owner Gas Buffer** | `0.03 OKB` | ~\$2.54 | Yes (unused OKB stays in founder EOA) |
| **Restricted Operator Gas Funding** (separate fresh EOA, zero owner rights) | `0.01 OKB` | ~\$0.85 | Yes (operator can sweep remainder) |
| **Pilot Swap Capital** (deposited into `MainnetSentinelAccount`) | **`0.20 WOKB`** (suggested) | **~\$16.91** | **Yes** (`onlyOwner withdraw()`) |
| **Total Recommended Pilot Funding** | **`0.24 OKB` total** (`0.20` wrapped to WOKB + `0.04` gas) | **~\$20.30** | **~\$19.90+ recoverable** |

### Bounded Operator Parameters (Suggested)
- **Max single swap (`maxPerCall`):** `0.05 WOKB` (~\$4.23)
- **Cumulative budget (`cumulativeLimit`):** `0.10 WOKB` (~\$8.46, enough for 2 swaps)
- **Grant expiry:** `block.timestamp + 24 hours` (short-lived)
- **Hard slippage floor:** `500 bps` (adapter) / **TapeOut EXECUTION policy cap:** `100 bps` (1.00%)

### Maximum Capital at Risk
- **Direct economic exposure from operator actions:** At most `0.10 WOKB` (~\$8.46) swapped into native USDC at no worse than 1.00% below Chainlink oracle price (realized swap fee + slippage ~\$0.02–\$0.08 per \$4.23 swap; proceeds return directly to `MainnetSentinelAccount`).
- **Residual smart-contract / external dependency risk:** Bounded to the `0.20 WOKB` (~\$16.91) deposited in `MainnetSentinelAccount`. Internal security checks (15/15 release checks + 128,000-call invariant suite) passed; **this is NOT an independent third-party audit**.

---

## 3. Exact Funding & Transaction Sequence (Executed Only After Founder Approval)

### Step A — Token Acquisition / Wrapping (Founder EOA on Chain 196)
1. Hold at least `0.25 OKB` on founder mainnet EOA (covers D8(b) + pilot deployment + `0.20 WOKB` wrap + operator gas).
2. Wrap `0.20 OKB` → `0.20 WOKB` by calling `deposit()` on WOKB (`0xe538905cf8410324e03A5A23C1c177a474D59b2b`) with `value = 0.20 OKB`.
3. Fund dedicated fresh operator EOA (distinct from founder owner EOA) with `0.01 OKB` for gas only.

### Step B — Contract Deployment Sequence (Founder Owner EOA, 4 Transactions)
| # | Contract | Constructor Arguments | Measured Fork Gas |
|---|---|---|---:|
| 1 | `ChainlinkSwapQuoteSource` | `(WOKB, USDC, OKB/USD feed, USDC/USD feed, Sequencer uptime feed)` | `386,918` |
| 2 | `SinglePoolSwapAdapter` | `(UniV3Router, UniV3Factory, WOKB, USDC, quoteSource, 86400, 500)` | `1,021,761` |
| 3 | `NativeExecutionPolicy` | `(PUBLISHED_EXECUTION_CIRCUIT_ID)` | `524,496` |
| 4 | `MainnetSentinelAccount` | `(FOUNDER_OWNER_EOA, swapAdapter, nativeExecutionPolicy)` | `1,507,252` |

### Step C — Pilot Funding, Grant & Live Demonstration
1. **Fund account (Founder EOA):** `WOKB.transfer(MainnetSentinelAccount, 0.20e18)`
2. **Grant operator (Founder EOA):** `account.setGrant(OPERATOR_EOA, swapAdapter, 5, WOKB, 0.05e18, 0.10e18, now + 86400)`
3. **Genuine LLM / MCP Mainnet Session (Restricted Operator EOA only — NEVER holds owner key):**
   - Reads account balances, active grant, remaining budget, and OKX Onchain OS quote.
   - Simulates and executes 1 bounded swap (e.g. `0.05 WOKB → native USDC`, `minOut` within 100 bps).
   - Demonstrates mined/simulated rejection of an unauthorized operation (e.g. >100 bps loss or unapproved asset/budget).
4. **Emergency Revocation Proof (Founder EOA):** `account.revokeAllOperators()` (constant-time epoch bump; post-revoke operator call reverts `OperatorNotAuthorized()`).

---

## 4. Withdrawal & Asset Recovery Instructions

The founder owner EOA can recover 100% of WOKB and USDC at any time — **even during a TapeOut CPU outage, Chainlink feed stall, or adapter failure** (`withdraw()` has zero oracle or processor dependencies):

1. Check balances: `WOKB.balanceOf(MainnetSentinelAccount)` and `USDC.balanceOf(MainnetSentinelAccount)`.
2. Withdraw WOKB (Founder EOA): `MainnetSentinelAccount.withdraw(0xe538905cf8410324e03A5A23C1c177a474D59b2b, wokbBalance)`
3. Withdraw USDC (Founder EOA): `MainnetSentinelAccount.withdraw(0xB6CEceAB302E2E4948951eE7843FC24E92933061, usdcBalance)`
4. Optional: unwrap WOKB back to native OKB via `WOKB.withdraw(wokbBalance)`.
5. Confirm `WOKB.balanceOf(account) == 0` and `USDC.balanceOf(account) == 0`.
