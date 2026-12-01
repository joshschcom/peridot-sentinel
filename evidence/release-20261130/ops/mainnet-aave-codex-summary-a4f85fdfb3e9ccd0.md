On X Layer Mainnet (chain 196), the account supplied **1 USDC** and withdrew **0.5 USDC**. The final balances were **1.5 idle USDC** and **0.499998 aXlrUSDC**. Both `AaveSettled` receipts confirmed zero USDC allowance to the Aave Pool.

| Operation | Block | Transaction hash | Verified result |
|---|---:|---|---|
| Supply, op 9 | 77366186 | `0xf52bca143b0fca3f6f5e39bcbf265d0a5c9924131f95325dc125bf76cba55963` | Supplied 1 USDC and minted 0.999999 aXlrUSDC. Supply budget fell from 2 to 1 USDC. Withdrawal budget stayed at 2 aXlrUSDC. |
| Withdraw, op 10 | 77366269 | `0xfb335ce2969f67f28bc2cecbcd4df445e5fe646a18234d9d266fc7e6e57b8f41` | Returned 0.5 USDC and reduced the aXlrUSDC balance by 0.500001. Withdrawal budget fell from 2 to 1.5 aXlrUSDC. Supply budget stayed at 1 USDC. |
| Policy-loss supply | 77366336 | `0x3a6dfc41ce023e9299c5b9a7790569725fa6d40fda51cc8b0cf22abb31ab4a45` | Reverted on-chain. The 101 bps test matched `AavePolicyDenied`. |
| Excess-budget supply | 77366378 | `0x43164565746c5875809005fc9f76d968673b335383995dd787ce41958761f82a` | Reverted on-chain. The per-call grant test matched `BudgetExceeded`. |

The owner-only withdrawal was simulated with `execute: false` and returned `OwnerOnly`. All three rejection checks reported unchanged account state.

- **Portfolio at block 77366084.** Account `0x4Cad2d82A85e3043B4f24c58D329C50D8f5E90d6` started with 2 idle USDC, 0 aXlrUSDC and zero Pool allowance. Owner `0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937`. Restricted operator `0x88D1EAD62979F500A7164e414C23463e825c3bb2`, epoch 0.
- **Reserve at block 77366105.** Active, unfrozen and unpaused. Supply APY **2.7451%**, borrow APY **3.9052%**, available liquidity **3,003,586.743457 USDC**, supply cap **25,000,000 USDC**. Identity verification passed for Pool `0xE3F3Caefdd7180F884c01E57f65Df979Af84f116`, EIP-1967 implementation `0xec773F26B4D2040d8aFD223DAC555E9338048A09` and aXlrUSDC `0x7Da9B238CBd6A227ff054704Ec5cF7e700f03414`.
- **Grants at block 77366124.** Both grants were active, each with a 1.5-token per-call limit and 2 tokens remaining. The owner’s `maxSupplyAssets` was 2.5 USDC. The chosen supply left 1 USDC idle before withdrawal.
- **TapeOut policy.** Runtime verification passed for CPU #410, `AAVE_LENDING_POLICY_V1` circuit #6, with 58 NAND gates. Supply and withdrawal used `minOutRaw` values of `999999` and `499999`, respectively, each one raw unit below the requested amount to allow for rounding. Both simulations reported 1 bps against the 100 bps limit.