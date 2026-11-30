# Peridot Mainnet Swap Pilot — Consolidated Unsigned Deployment Packet (X Layer 196)

- **Status**: `unsigned-ready-for-founder-review`
- **Packet SHA-256**: `0xf4c2f9825148039d4cf1e289f9f93f8008d5440f2c41a9883495676b0ca0906b`
- **Git Commit / Branch**: `127aecdd8c51848aab0f35ffaebbf2c06cb449bd` (`release/mainnet-pilot`)
- **Compiler**: `solc 0.8.26 (paris, via_ir=true, optimizer_runs=200)`
- **Upstream X Layer 196 Block**: `77291252` (`0xb5ff662d9c668d92471e5b5a77c110de77343a77f6ffefac1c470333cc2e6136`)
- **Live EXECUTION Circuit #4 Verified on 196**: `true`

## Actors & Deterministic Nonce Sequence
- **Founder Owner EOA**: `0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937` (expected starting nonce `1`)
- **Bounded Operator EOA**: `0x88D1EAD62979F500A7164e414C23463e825c3bb2`

## Predicted Deployed Contracts (4-Tx Core Stack)
| Tx | Nonce | Contract | Predicted Address | Creation Bytes | Creation SHA-256 | Gas Ceiling |
|---|---:|---|---|---:|---|---:|
| 1 | 1 | `ChainlinkSwapQuoteSource` | `0xa46744b0D7122F49bb066893f0a67DA96d84E5Eb` | 2221 | `9e764c5c5c6e36c0447f0ee400d661745327ad86042dafea74848bd727218234` | 550000 |
| 2 | 2 | `SinglePoolSwapAdapter` | `0xcc9521d957DE0838335df88c47fc529CdA76DdA9` | 6173 | `75380872855d2ce836e642ab1d3440ffa74b0198457beeef4ad8c4b356326b44` | 1400000 |
| 3 | 3 | `NativeExecutionPolicy` | `0x65b386AD53FDbab588AB6fC53278D547bAcF91C4` | 3457 | `f320728a571221b95b970bb51807e946253415991575be55ac30d57e6b962982` | 750000 |
| 4 | 4 | `MainnetSentinelAccount` | `0x3beEb98eAfA95adb4510A8c2ab4B94E80eC7089A` | 7799 | `4476114df579402278f903065b00e875f51a87e787e9aca8c19327702eaa2d6a` | 2100000 |
| Optional | 9 | `NativeCircuitWitness` | `null` | 4163 | `82867e0e81c36be275a723916f552f894b44c824b86a3cae41e0f7f43de63253` | 700000 |

## Capital & Fee Split (Strict Separation)
- **Nonrecoverable gas fees ceiling (at 0.05 gwei maxFee)**: `0.00031125 OKB` (~`$0.0267`) covering all 4 deploys + wrap/transfer/grant + emergency revoke + 2 recovery withdraws + optional witness deploy.
- **Recoverable trading capital**: `0.08 WOKB` (~`$6.86`) — 100% owner-recoverable via `MainnetSentinelAccount.withdraw()`.
- **Total founder wallet funding ceiling**: `0.08531125 OKB` (~`$7.32`).

## Funding & Operator Grant Sequence
5. **Wrap 0.08 OKB into WOKB** (nonce `5`, to `0xe538905cf8410324e03A5A23C1c177a474D59b2b`, value `0.08 OKB`, gas `80000`, sha256 `c46337cf15d919482c8443942cb821e7169da5b6cfed46ad947274d134db76b4`)
6. **Fund MainnetSentinelAccount with 0.08 WOKB** (nonce `6`, to `0xe538905cf8410324e03A5A23C1c177a474D59b2b`, value `0 OKB`, gas `80000`, sha256 `8ff2c6d86072e051af44e086dd7be9c6e072392dde7bd42eeef77437f9c7d87b`)
7. **Fund restricted operator (0x88D1EAD6…) with 0.005 OKB gas** (nonce `7`, to `0x88D1EAD62979F500A7164e414C23463e825c3bb2`, value `0.005 OKB`, gas `25000`, sha256 `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`)
8. **Grant bounded WOKB swap authority to operator** (nonce `8`, to `0x3beEb98eAfA95adb4510A8c2ab4B94E80eC7089A`, value `0 OKB`, gas `240000`, sha256 `b6a7c9a46fdcf015c0ccfcc7ece4d7c8e6bae9f6625a90cbf2cf6423a84576f6`)

## Emergency Stop & Owner Full Recovery Calldata
- **O(1) Emergency Stop (`revokeAllOperators()`)**: to `0x3beEb98eAfA95adb4510A8c2ab4B94E80eC7089A`, data `0xbad6ac70`
- **Withdraw Full WOKB Example**: to `0x3beEb98eAfA95adb4510A8c2ab4B94E80eC7089A`, data `0xf3fef3a3000000000000000000000000e538905cf8410324e03a5a23c1c177a474d59b2b000000000000000000000000000000000000000000000000011c37937e080000`
- **Withdraw USDC Selector**: `0xf3fef3a3` (e.g. 1 USDC: `0xf3fef3a3000000000000000000000000b6ceceab302e2e4948951ee7843fc24e9293306100000000000000000000000000000000000000000000000000000000000f4240`)

## Signing Tool
Serve the repo root locally and open `contracts/expansion/script/mainnet/pilot-sign-template.html` (or copy to `docs/coordination/mainnet-pilot-sign.html`) to sign step-by-step with OKX Wallet.
