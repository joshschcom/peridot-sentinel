On X Layer mainnet (chain 196), `SwapSettled` confirmed **0.03 WOKB spent and 2.572654 USDC received**. Both rejection tests reverted on-chain.

| Transaction | Block | Result | Transaction hash |
|---|---:|---|---|
| Bounded swap | 77294390 | `SwapSettled` | `0x3a78295bc8205d0b8bc0b9e5d5f06adf99fbca3ee904bb97842286d23bb6c655` |
| Policy slippage | 77294457 | `ExecutionPolicyDenied` at 101 bps against a 100 bps limit | `0xf34e38e9fae670045655c7b48b9bfbfa36c51f845a9fd166d36795ab3d08a2b9` |
| Excess budget | 77294498 | `BudgetExceeded` at 50,000,000,000,000,001 raw WOKB | `0xcfc95f36629bb2da888abce21fca1f5b753c892e9e00ca3bd49e7692c611b402` |

- **Account, block 77294305.** Initial balances were 0.08 WOKB and 0 USDC. Pinned adapter `0xEccBcD919d9A229CFb69D0a06696A2FAc7D9fC66`, NativeExecutionPolicy `0x5d27B559D483b56D674929958015c1A8D24eFb48`. TapeOut CPU #410 runtime verified, circuit ID **4**.
- **Grant, block 77294323.** `maxPerCallRaw` and initial `remainingRaw` were both `50000000000000000` (0.05 WOKB). Epoch `0`. Expiry `1796147673` (2026-12-01 17:54:33 UTC).
- **Quote and simulation, block 77294349 for the simulation.** OKX quoted 2.572902 USDC, which the simulation matched. Chainlink expected 2.573549 USDC. The minimum was 2.549746 USDC (`2549746` raw), with 93 bps reported.
- **Final verified state.** The receipt matched the exact token deltas of −`30000000000000000` raw WOKB and +`2572654` raw USDC. Final balances were 0.05 WOKB and 2.572654 USDC, with `20000000000000000` raw WOKB (0.02) left in the grant and all four tracked allowances at zero. Both reverts preserved the tracked balances, allowances, grants, operator epoch, and operator count.