# Peridot Mainnet Swap Pilot — Consolidated Unsigned Deployment Packet (X Layer 196)

- **Status**: `unsigned-provisional-awaiting-d8b-circuit-publication`
- **Packet SHA-256**: `0x69a37a791312c6f5e20bb75433486c4ef7e375d7dc842b4d669d8e52cb763741`
- **Git Commit / Branch**: `f377e762982867f9bef647e6a594e449b7a11c49` (`release/mainnet-pilot`)
- **Compiler**: `solc 0.8.26 (paris, via_ir=true, optimizer_runs=200)`
- **Upstream X Layer 196 Block**: `77274542` (`0xbdb20c962d8bc6b72af0d707419b2ff02d17b862b2d61e0ba3550f57d79f243b`)
- **Live EXECUTION Circuit #2 Verified on 196**: `false`

## Actors & Deterministic Nonce Sequence
- **Founder Owner EOA**: `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` (expected starting nonce `0`)
- **Bounded Operator EOA**: `0x90F79bf6EB2c4f870365E785982E1f101E93b906`

## Predicted Deployed Contracts (4-Tx Core Stack)
| Tx | Nonce | Contract | Predicted Address | Creation Bytes | Creation SHA-256 | Gas Ceiling |
|---|---:|---|---|---:|---|---:|
| 1 | 0 | `ChainlinkSwapQuoteSource` | `0x663F3ad617193148711d28f5334eE4Ed07016602` | 2221 | `9e764c5c5c6e36c0447f0ee400d661745327ad86042dafea74848bd727218234` | 550000 |
| 2 | 1 | `SinglePoolSwapAdapter` | `0x2E983A1Ba5e8b38AAAeC4B440B9dDcFBf72E15d1` | 6173 | `ef512838586d25245051da502e7e26a86f54b0fb945b90c7ab9fbff406b1fe45` | 1400000 |
| 3 | 2 | `NativeExecutionPolicy` | `0x8438Ad1C834623CfF278AB6829a248E37C2D7E3f` | 3457 | `a27300ab7269ead278b845ef06024ee008905ccca5a6d678771e2fc174bb6465` | 750000 |
| 4 | 3 | `MainnetSentinelAccount` | `0xBC9129Dc0487fc2E169941C75aABC539f208fb01` | 7799 | `2e82e6dc2717408896178b2caff35356867d57e74dcc50d6aa04b44320129bd8` | 2100000 |
| Optional | 7 | `NativeCircuitWitness` | `0x13D69Cf7d6CE4218F646B759Dcf334D82c023d8e` | 4163 | `62d985cc54c82e80edda48a05c1a48dfa30f80dc710599588b3d95c70a153d31` | 700000 |

## Capital & Fee Split (Strict Separation)
- **Nonrecoverable gas fees ceiling (at 0.05 gwei maxFee)**: `0.00031 OKB` (~`$0.0264`) covering all 4 deploys + wrap/transfer/grant + emergency revoke + 2 recovery withdraws + optional witness deploy.
- **Recoverable trading capital**: `0.2 WOKB` (~`$17.02`) — 100% owner-recoverable via `MainnetSentinelAccount.withdraw()`.
- **Total founder wallet funding ceiling**: `0.20031 OKB` (~`$17.05`).

## Funding & Operator Grant Sequence
5. **Wrap 0.20 OKB into WOKB** (nonce `4`, to `0xe538905cf8410324e03A5A23C1c177a474D59b2b`, value `0.2 OKB`, gas `80000`, sha256 `c46337cf15d919482c8443942cb821e7169da5b6cfed46ad947274d134db76b4`)
6. **Fund MainnetSentinelAccount with 0.20 WOKB** (nonce `5`, to `0xe538905cf8410324e03A5A23C1c177a474D59b2b`, value `0 OKB`, gas `80000`, sha256 `c4dfe092f7c2395087e490c7e40753c2896a6e5cb70d1515a6e0d5c4195aab9f`)
7. **Grant bounded WOKB swap authority to operator** (nonce `6`, to `0xBC9129Dc0487fc2E169941C75aABC539f208fb01`, value `0 OKB`, gas `240000`, sha256 `0d6cced5f39219100976813cb5d4436a57c2d57b3286645370840ad4385311fc`)

## Emergency Stop & Owner Full Recovery Calldata
- **O(1) Emergency Stop (`revokeAllOperators()`)**: to `0xBC9129Dc0487fc2E169941C75aABC539f208fb01`, data `0xbad6ac70`
- **Withdraw Full WOKB Example**: to `0xBC9129Dc0487fc2E169941C75aABC539f208fb01`, data `0xf3fef3a3000000000000000000000000e538905cf8410324e03a5a23c1c177a474d59b2b00000000000000000000000000000000000000000000000002c68af0bb140000`
- **Withdraw USDC Selector**: `0xf3fef3a3` (e.g. 1 USDC: `0xf3fef3a3000000000000000000000000b6ceceab302e2e4948951ee7843fc24e9293306100000000000000000000000000000000000000000000000000000000000f4240`)

## Signing Tool
Serve the repo root locally and open `contracts/expansion/script/mainnet/pilot-sign-template.html` (or copy to `docs/coordination/mainnet-pilot-sign.html`) to sign step-by-step with OKX Wallet.
