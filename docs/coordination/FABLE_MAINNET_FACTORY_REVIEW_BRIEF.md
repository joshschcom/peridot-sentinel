# Independent Security Review Brief — Hardened Mainnet Account Factory (`d9b7eac`)

**Target Commit for Review:** `d9b7eacc3b5132b7d517b438f238805b8aae675b`  
*(Verified `0` bytes changed under `contracts/` and `evidence/release-20261130/contracts/` between `d9b7eac` and feature-freeze checkpoint `91b82f7`.)*

**Deployment Status:** **NOT DEPLOYED** (`status: "unsigned-awaiting-founder-approval"`, `APPROVED_MAINNET_USER_FACTORY = null`, zero beta users admitted, zero mainnet spend authorized).

---

## 1. Files Under Review (Absolute Paths)
- **Clone Implementation:** `/Users/joshua/Peridot/OKX/peridot-xlayer/contracts/expansion/src/mainnet/UserMainnetPortfolioAccount.sol`
- **Factory Contract:** `/Users/joshua/Peridot/OKX/peridot-xlayer/contracts/expansion/src/mainnet/MainnetAccountFactory.sol`
- **Stateful Invariant Suite:** `/Users/joshua/Peridot/OKX/peridot-xlayer/contracts/expansion/test/mainnet/UserMainnetPortfolioInvariant.t.sol`
- **Mainnet Fork Integration Suite:** `/Users/joshua/Peridot/OKX/peridot-xlayer/contracts/expansion/test/mainnet/MainnetAccountFactory.t.sol`
- **Unsigned Deployment Packet:** `/Users/joshua/Peridot/OKX/peridot-xlayer/evidence/release-20261130/contracts/mainnet-factory-packet.json`
- **Deployment Script:** `/Users/joshua/Peridot/OKX/peridot-xlayer/contracts/expansion/script/deploy-mainnet-factory.mjs`
- **Frontend Read-Only Verification Client (closed):** `/Users/joshua/Peridot/OKX/peridot-xlayer/apps/web/src/services/chain/mainnet-portfolio-account.ts`

---

## 2. Security & Hardening Changes Since Prior Draft
1. **Defensive Token Approval Handling (`_approve`):** Resets non-zero residual allowance to `0` before setting exact spend allowance, asserts pre-use allowance readback equals exact amount, and resets allowance back to `0` post-call with readback assertion.
2. **Exact Sender + Recipient Balance-Delta Checks:** Owner `withdraw`, `exitSparkShares`, and `exitATokens` assert exact balance deltas on both the account and `owner` (preventing silent partial-transfer or fee-on-transfer accounting drift).
3. **Consistent Expiry Boundary:** Unified `block.timestamp >= grant.expiry` rejection across all delegated execution paths (Uniswap swap, Spark deposit/redeem, Aave supply/withdraw).
4. **EIP-1167 Implementation Lock & EIP-170 Compliance:**
   - `UserMainnetPortfolioAccount` implementation constructor locks `owner = 0x000000000000000000000000000000000000dEaD`; runtime size **`21,092 B`** (`3,484 B` headroom below `24,576 B` EIP-170 limit; runtime codehash `0xde8bc34adaac2cfb8859833466ac65e32fb508095c72ea60bba7fac78f27b1e6`).
   - `MainnetAccountFactory` runtime size **`1,895 B`** (runtime codehash `0x56c060b63bde11b692457e7c480b2730cba34f2780185537cf58cf2426d83749`).
5. **Admin Non-Custodial Guarantee:** Factory admin (`0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937`) has **zero** authority over any user clone's funds, grants, operator epoch, or owner outage recovery.
6. **Outage Recovery Independence:** Owner `revokeAllOperators()`, `withdraw()`, `exitSparkShares()`, and `exitATokens()` remain callable directly by `owner` even during a total TapeOut CPU `#410` or adapter outage.

---

## 3. Reused Live X Layer Mainnet `196` Infrastructure (`0` New NAND)
- **TapeOut CPU `#410`:** `0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5` (reusing native published circuits `#4` Execution V2, `#5` Spark Vault V1, `#6` Aave Lending V1 — `0` new NAND, `0 OKB` TapeOut fee).
- **Pinned Adapters & Policies:**
  - Uniswap V3 Swap: adapter `0xEccBcD919d9A229CFb69D0a06696A2FAc7D9fC66`, policy `0x5d27B559D483b56D674929958015c1A8D24eFb48`
  - Spark `spUSDC`: adapter `0x6d1ace638a5eEe3E2B473266CFe58ec8D49e94b5`, policy `0x64E7A8e38EfA5941a035b4595C589826495764Af`
  - Aave V3 USDC: adapter `0x756Ee54795Ac1A7D03c73a7B7Bf1AAdE2BAB3eaB`, policy `0x9706B667D05FCde7F92157e6A2957F8593013FD1`

---

## 4. Verification Already Recorded at `d9b7eac`
- **Foundry Stateful Invariant Suite:** `forge test --match-contract UserMainnetPortfolioInvariantTest` — **4/4 PASS** (`256` runs, `128,000` calls, `0` reverts per invariant).
- **Live Mainnet `196` Fork Suite:** `forge test --match-contract MainnetAccountFactoryTest --fork-url https://rpc.xlayer.tech` — **6/6 PASS** (including exact expiry boundary, beta cap enforcement, and TapeOut CPU `#410` outage recovery).
- **Deployer & Budget Ceiling:** Dedicated deployer `0x36664cC6D129181572C7EF1b9572828A048B3914` (`nonce=11`, balance `0.000760 OKB` at block `77,532,427`), total gas ceiling `6,300,000` gas (`0.000315 OKB` at `0.05 gwei`, `0 OKB` extra deployer funding required).

---

## 5. Requested Fable Review Focus & Rollout Gate
Please independently audit:
1. Clone initialization (`initialize`) front-running / re-initialization resistance and `owner = 0x...dEaD` lock on implementation.
2. Operator grant scoping, `operatorEpoch` O(1) revocation, `block.timestamp >= grant.expiry` edge cases, and reentrancy surface across Uniswap V3, Spark ERC-4626 (`spUSDC`), and Aave V3 (`USDC` / `aXlrUSDC`).
3. Trust assumptions for live upstream upgradeable proxies (Spark `spUSDC` ERC-1967 proxy and Aave V3 Pool proxy) and `SinglePoolSwapAdapter` (`0xEccB…fC66`).
4. Beta rollout controls (`betaAllowlistEnabled = true`, `founderOnlyCanaryFirst = true`, `initialMaxAccounts = 10`) before any founder-only canary deployment approval.
