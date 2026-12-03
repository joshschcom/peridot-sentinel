# Sentinel founder recording · three minutes

Use a fresh browser profile for the disconnected plan. Open separate, clearly identified tabs for mainnet and testnet. Visit each origin’s `/api/build` before recording and keep its commit SHA and chain ID with the recording. Mainnet is https://peridot-sentinel.vercel.app (196). Testnet is https://peridot-sentinel-ubhj.vercel.app (1952). Verify the proof page, explorer tabs and correct environment before going on camera. Keep notifications and the wallet account picker out of the recording.

| Time | Route and transition | What to show or say |
| --- | --- | --- |
| 0:00–0:20 | Mainnet `/` → `/portfolio` | “Your finances. On autopilot.” Show that a user can build a plan before connecting a wallet. Mention that current public mainnet access is for planning and reads, with recorded founder pilots. |
| 0:20–0:55 | Testnet `/discover/debt-protection` → **Use in my plan** → **Go to assets** → **Continue** | Read the objective and risk. Search for mCOL, select it, keep the target at 100%, then assign Debt Protection to mCOL. Open **Review**, name the plan and save it. Show the selected strategy in Portfolio on the integrated candidate. Financial authorization is a later wallet review. |
| 0:55–1:45 | Mainnet `/evidence#mainnet-proof` → `/circuits` | Show the recorded Uniswap swap, Spark vault deposit and Aave supply. Open one settled receipt. Show the five published native circuits and explain that the three founder pilots used bounded accounts. Describe the external model as choosing these recorded actions. |
| 1:45–2:20 | Testnet `/portfolio` → `/strategies/agent` | Use a funded, approved testnet wallet already connected by its owner. Show observed holdings. Only narrate continuous operation if its authenticated, owner-scoped view shows a current heartbeat, actual evaluation and decision. A genuine skipped evaluation is a valid outcome. |
| 2:20–2:45 | Mainnet `/evidence#mainnet-proof` → Uniswap **Circuit #4 and account controls** | Switch from the settled swap to the reverted price-limit transaction, confirmed owner revocation, the rejected post-revocation attempt, then owner recovery. Call them previously mined transactions. |
| 2:45–3:00 | Return to `/portfolio` or the previously saved plan | “Choose a plan, define what an agent may spend, and keep an owner-controlled way out.” End on the plan or account. Describe creator products or public mainnet expansion as future opportunities. |

**Fallbacks**

- If the integrated proof UI has not reached both hosts, use the explorer receipts below in separate tabs. Open each before recording. If an explorer is down, use the corresponding release manifest, label it as a recorded artifact and show its hash.
- If the funded wallet or RPC is unavailable, show the supplied watch-only testnet Portfolio capture labelled **Recorded testnet observation, block 47,772,121**. The account had 100 mCOL in each of two markets. One market also had 64 mUSD debt and 64 mUSD idle. These are quantities of test tokens.
- On the integrated testnet agent screen, open `/strategies/agent#lending-permissions` to show the selected operator’s on-chain permission even if the historical list is incomplete. At the recorded block, judge-02 market #4 had 2 mUSD of repay authority left and market #5 had none. The owner can inspect a revocation review without signing for the recording.
- If enrollment, runtime history or owner authentication is unavailable, show the actual status screen. Use the remaining time on the funding and permission review or verified rejection. Do not treat the funded Portfolio, planned schedule or a saved strategy as evidence of a running agent.
- For a recording that will be released publicly, use a wallet with no unrelated balances or history visible. Use only a public address for watch-only evidence. Never open a seed phrase, private key, environment file or API credential. Leave transaction submission to a separately authorized testnet session.

**Explorer tabs, X Layer mainnet**

- [Uniswap swap](https://www.okx.com/web3/explorer/xlayer/tx/0x3a78295bc8205d0b8bc0b9e5d5f06adf99fbca3ee904bb97842286d23bb6c655)
- [Spark deposit](https://www.okx.com/web3/explorer/xlayer/tx/0x82ed25efb7261468053219021c5498a885fc9e667dde42115508e705f1f06c1f)
- [Aave supply](https://www.okx.com/web3/explorer/xlayer/tx/0xf52bca143b0fca3f6f5e39bcbf265d0a5c9924131f95325dc125bf76cba55963)
- [Price limit rejected](https://www.okx.com/web3/explorer/xlayer/tx/0xf34e38e9fae670045655c7b48b9bfbfa36c51f845a9fd166d36795ab3d08a2b9)
- [Owner revocation](https://www.okx.com/web3/explorer/xlayer/tx/0x4bf6c1c343e57a319f9669ba19a8b25d98b574509b4bab036935ef0eb4b454ea)
- [Operator attempt after revocation](https://www.okx.com/web3/explorer/xlayer/tx/0x6320f04233dff3f47f37a37daee72b3a291778ca370b1d10bf00576a41b7b310)
- [Owner recovered USDC](https://www.okx.com/web3/explorer/xlayer/tx/0x3603c4fa9fcfde946724382331cf935f7ffe9016ca0bc319e081a88b747f1895)
