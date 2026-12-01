On X Layer Mainnet (chain 196), the vault deposited **1 USDC** for **0.992993 spUSDC**, then redeemed **0.496496 spUSDC** for **0.499999 USDC**. Both receipts confirmed `VaultSettled` and zero leftover USDC-to-Spark and WOKB-to-adapter allowances. The account finished with **1.499999 idle USDC, 0.496497 spUSDC, and 0 WOKB**.

| Mined transaction | Block | Receipt result | Transaction hash |
|---|---:|---|---|
| Deposit | 77358866 | `VaultSettled`, operation 6 | `0x82ed25efb7261468053219021c5498a885fc9e667dde42115508e705f1f06c1f` |
| Partial redemption | 77359004 | `VaultSettled`, operation 7 | `0x7a79f3f96677fad4e7b110bd26b7faae02b19cb681e8ccbe5b2aaa9ca12ad3f5` |
| Deposit at 101 bps slippage | 77359100 | Reverted, matched `VaultPolicyDenied` | `0x8ff178c9424deb004aa6e80fc5075252f41cc3be73c6593b96b0926ac40b0d6e` |
| Deposit above per-call grant | 77359158 | Reverted, matched `BudgetExceeded` | `0x4de0f0b622a7bf9f0f1eaa1275980bb420bab99f279f7e9e2815906223ce477e` |

**TapeOut policy.** Sentinel verified the 66-gate runtime for CPU #410, `VAULT_POLICY_V1` circuit #5, at block 77358724. Both successful simulations reported 50 bps against the 100 bps limit. The deposit preview at block 77358799 quoted 0.992993 spUSDC against a minimum of 0.988029. The redeem preview at block 77358939 quoted 0.499999 USDC against a minimum of 0.497500. Both settled at the quoted amounts.

**Grant accounting.** At block 77358758, the deposit grant had a 1.5 USDC per-call cap and 2 USDC remaining. The deposit left 1 USDC idle and 1 USDC of deposit budget. The redeem grant retained its full 2.05 spUSDC budget until redemption, then fell to 1.553504 spUSDC. The deposit budget stayed at 1 USDC. The owner’s position cap was 2.5 USDC and `minVaultSharesPerAssetWad` was `950000000000000000`. Withdraw and both swap grants were inactive.

**Authorization checks.** The simulated cross-operation swap returned `OperatorNotAuthorized`. The simulated owner withdrawal returned `OwnerOnly`. Neither generated a transaction hash or mined block. Sentinel reported unchanged vault state for all four rejection tests.

**Account and vault identity.** At block 77358684, account `0x0B7A33dda3d94867d3cB91A51022Bf2116CF3d81` held 2 USDC, 0 WOKB and 0 spUSDC, with both allowances zero. Its owner was `0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937` and its operator epoch was 0. At block 77358724, Sentinel verified Spark Savings USDC at `0xf90E63079D97a0A1f479b2b168457F420CAFf6ba`, with UUPS implementation `0xdCe929A335C75a1676EF5957A4D7a3b928C48820`. Total assets were 88,626,748.928041 USDC at 1.007055 USDC per spUSDC. The account’s initial `maxDeposit` was 411,373,251.071959 USDC and `maxRedeem` was 0 spUSDC.