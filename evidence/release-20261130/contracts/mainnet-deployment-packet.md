# Peridot Mainnet Swap Pilot — Consolidated Unsigned Deployment Packet (X Layer 196)

- **Status**: `unsigned-ready-for-founder-review`
- **Packet SHA-256**: `0x0b98c2e2560b2f7e23c3e1fb7c743884f1c58ed287cc4b7bc9e07798fdc315c8`
- **Git Commit / Branch**: `1418d9326ed404547b90c10a4f84648c9790aeb4` (`release/mainnet-pilot`)
- **Compiler**: `solc 0.8.26 (paris, via_ir=true, optimizer_runs=200)`
- **Upstream X Layer 196 Block**: `77292237` (`0x6bd21a333c4f6806b64a96af79def98f7c54ee1f196bcb070fb1dea82801747c`)
- **Live EXECUTION Circuit #4 Verified on 196**: `true`

## Actors & Deterministic Nonce Sequence
- **Founder Owner EOA**: `0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937` (expected starting nonce `1`)
- **Bounded Operator EOA**: `0x88D1EAD62979F500A7164e414C23463e825c3bb2`

## Predicted Deployed Contracts (4-Tx Core Stack)
| Tx | Nonce | Contract | Predicted Address | Creation Bytes | Creation SHA-256 | Gas Ceiling |
|---|---:|---|---|---:|---|---:|
| 1 | 0 | `ChainlinkSwapQuoteSource` | `0xBA795472f88061Bc592a89b7640e5071D0295bA4` | 2221 | `9e764c5c5c6e36c0447f0ee400d661745327ad86042dafea74848bd727218234` | 550000 |
| 2 | 1 | `SinglePoolSwapAdapter` | `0xEccBcD919d9A229CFb69D0a06696A2FAc7D9fC66` | 6173 | `4ec420b5d6d5dc5818ee46a587a7fbc4d05a5bc342d91ca624421ea8eb9908c2` | 1400000 |
| 3 | 2 | `NativeExecutionPolicy` | `0x5d27B559D483b56D674929958015c1A8D24eFb48` | 3457 | `f320728a571221b95b970bb51807e946253415991575be55ac30d57e6b962982` | 750000 |
| 4 | 3 | `MainnetSentinelAccount` | `0x3f78Fc245Bb93f0e669bD2EEd7eD2777e8bc80C2` | 7799 | `4c75b83d1958177b18070e0a44759f2c702e3f4b825f43b741771845d4027b44` | 2100000 |
| Optional | 4 | `NativeCircuitWitness` | `0x7D53272a0885E5aA891De0a27f70f168881b2C34` | 4163 | `82867e0e81c36be275a723916f552f894b44c824b86a3cae41e0f7f43de63253` | 700000 |

## Capital & Fee Split (Strict Separation)
- **Nonrecoverable gas fees ceiling (at 0.05 gwei maxFee)**: `0.0003125 OKB` (~`$0.0268`) covering all 4 deploys + wrap/transfer/grant + emergency revoke + 2 recovery withdraws + optional witness deploy.
- **Recoverable trading capital**: `0.08 WOKB` (~`$6.86`) — 100% owner-recoverable via `MainnetSentinelAccount.withdraw()`.
- **Total founder wallet funding ceiling**: `0.0863125 OKB` (~`$7.4`).

## Funding & Operator Grant Sequence
5. **Wrap 0.08 OKB into WOKB** (nonce `2`, to `0xe538905cf8410324e03A5A23C1c177a474D59b2b`, value `0.08 OKB`, gas `80000`, sha256 `c46337cf15d919482c8443942cb821e7169da5b6cfed46ad947274d134db76b4`)
6. **Fund MainnetSentinelAccount with 0.08 WOKB** (nonce `3`, to `0xe538905cf8410324e03A5A23C1c177a474D59b2b`, value `0 OKB`, gas `80000`, sha256 `082710350a7cb2395fe95e242a686f7eb993ada4548ebd9b82794a9d5a437019`)
7. **Fund restricted operator (0x88D1EAD6…) with 0.005 OKB gas** (nonce `4`, to `0x88D1EAD62979F500A7164e414C23463e825c3bb2`, value `0.005 OKB`, gas `25000`, sha256 `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`)
8. **Grant bounded WOKB swap authority to operator** (nonce `5`, to `0x3f78Fc245Bb93f0e669bD2EEd7eD2777e8bc80C2`, value `0 OKB`, gas `240000`, sha256 `70991b4173d07f78cbff2e9de5e4766758b95481cf9535fa34a8e53e3f754179`)

## Emergency Stop & Owner Full Recovery Calldata
- **O(1) Emergency Stop (`revokeAllOperators()`)**: to `0x3f78Fc245Bb93f0e669bD2EEd7eD2777e8bc80C2`, data `0xbad6ac70`
- **Withdraw Full WOKB Example**: to `0x3f78Fc245Bb93f0e669bD2EEd7eD2777e8bc80C2`, data `0xf3fef3a3000000000000000000000000e538905cf8410324e03a5a23c1c177a474d59b2b000000000000000000000000000000000000000000000000011c37937e080000`
- **Withdraw USDC Selector**: `0xf3fef3a3` (e.g. 1 USDC: `0xf3fef3a3000000000000000000000000b6ceceab302e2e4948951ee7843fc24e9293306100000000000000000000000000000000000000000000000000000000000f4240`)

## Signing Tool
Serve the repo root locally and open `contracts/expansion/script/mainnet/pilot-sign-template.html` (or copy to `docs/coordination/mainnet-pilot-sign.html`) to sign step-by-step with OKX Wallet.
