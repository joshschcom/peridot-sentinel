# Peridot Sentinel: demo runbook

_Maintained by the Submission Documentation & Evidence Consistency Lead. Last updated 2026-12-02._

## Hackathon submission deadline & rubric (X Layer × TapeOut Accelerate)

- **Submission deadline:** **December 7, 2026 at 23:59 UTC** (shortlisted teams advance to offline Demo Day; confirm on the official OKX Build X portal for any late changes). Repo working freeze / judging prep window: Dec 2–7+.
- **Mandatory submission items to show or link:**
  1. TapeOut processor contract address **`0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5` (CPU `#410`)** and all five published Peridot circuit IDs (**`#2`, `#3`, `#4`, `#5`, `#6`**).
  2. Functional hosted links:
     - **Mainnet (`196`, locked, read-only `writesEnabled: false`):** https://peridot-sentinel.vercel.app
     - **Testnet (`1952`, interactive):** https://peridot-sentinel-ubhj.vercel.app _(proposed vanity alias `peridot-sentinel-testnet.vercel.app` available)_
  3. Product, user, business, and sustainability overview.
  4. Clear prior-work vs hackathon-diff documentation ([`docs/PRIOR_WORK_AND_DIFF.md`](PRIOR_WORK_AND_DIFF.md)).
- **Judging criteria (3 pillars — hit every pillar in the 3-minute video):**
  1. **User Value & Commercial Potential** — non-custodial consumer-strategy PWA + signed Android TWA (`finance.peridot.sentinel`), bounded delegation without giving away keys, clear commercial path.
  2. **Innovation** — five deterministic NAND policy circuits (`#2`–`#6`) natively enforced on TapeOut CPU `#410`, zero-key external LLM execution (`codex-cli` / `claude -p`), two-plane continuous `1952` automation runner.
  3. **Ecosystem Integration** — live X Layer Mainnet (`196`) TapeOut enforcement across Uniswap V3, Spark `spUSDC`, and Aave V3 + live server-side OKX Onchain OS quotes & multi-chain portfolio reads.

---

There are two deliverables:
1. **A 3-minute video** for the submission (script below). The flagship proof combines the **live X Layer Mainnet (`196`) TapeOut-enforced LLM pilot sessions** (Uniswap V3 `#4`, Spark `spUSDC` `#5`, Aave V3 `#6`) with the **live Testnet (`1952`) interactive strategy & deterministic continuous automation workflow**.
2. **A longer technical walkthrough for judges:** [`docs/JUDGE_DEMO.md`](JUDGE_DEMO.md), reproducible end to end against `judge-02` (live on `1952` through 2026-12-09).

Every on-screen segment carries its environment label: **X Layer Mainnet 196 (founder pilot / read-only UI)**, **Testnet 1952**, **Private fork of 1952/196**, or **Local**. It also states **Live** or **Recorded `<date>`**.

## Honesty rules for the video

- Wallet prompts and block confirmations may be cut or sped up. Show a small **"sped up"** or **"cut"** marker when you do.
- **Recorded footage must be labelled with its recording date.** It is never presented as live. Every recorded on-chain step shows its tx hash so viewers can verify it on OKX Explorer (`https://www.okx.com/web3/explorer/xlayer/tx/<hash>`).
- **Always say:**
  - "On X Layer Mainnet 196, five Peridot policy circuits (`#2`–`#6`) are published and natively enforced on TapeOut CPU `#410` across three single-owner founder pilots (Uniswap V3, Spark `spUSDC`, Aave V3). Public browser writes remain disabled (`writesEnabled: false`)."
  - "On X Layer Testnet 1952, policy circuits run on `DevelopmentReferenceProcessor` because TapeOut has no official testnet deployment; testnet tokens, price feeds, swap venue, and mock vault are labelled mocks."
- **Never claim:**
  - guaranteed liquidation prevention, yields, performance, or third-party TVL/users;
  - an independent security audit (internal tests/fuzz/fork suites are not an external audit), or any partnership/endorsement from OKX, X Layer, TapeOut, Uniswap, Spark, or Aave;
  - a public multi-user mainnet launch (`MainnetAccountFactory` is fork-verified, unsigned, and undeployed pending founder approval and independent review; P2 Aave founder Step 6 closeout is still pending);
  - continuous autonomous LLM trading or hosted mainnet automation — the LLM runs (`codex-cli` on `196`, `claude -p` on `1952`) are discrete bounded agent-directed sessions, while continuous scheduled automation (`services/automation-runner/`) is deterministic, Testnet `1952`-only (hard-refuses `196`), and its cloud droplet hosting awaits founder server provisioning;
  - physical Android device acceptance before it is completed (APK `finance.peridot.sentinel` is signed with live DAL on `assetlinks.json`, Scheme v2/v3 verified, physical device acceptance pending);
  - live OKX quotes without showing the live timestamp from the server-side API.

## Before recording (T-1 day)

Run from the repository root (`/Users/joshua/Peridot/OKX/peridot-xlayer`). Keys come only from the environment. `PERIDOT_KEY_DIR` is a directory **outside the repository** that holds testnet-only keys. Never commit or print a key.

1. **Verify active judge campaign (`judge-02`) & rolling renewal schedule:**
   - `judge-02` was provisioned on `2026-12-02` with fresh EOA `0x8B6B7bd503B9e4A735EC0020A9A6CFc3Fc2D610f` and 7-day bounded grants valid through **`2026-12-09`** (superseding `judge-01`, whose grants expire `2026-12-03 16:50:32 UTC`).
   - Confirm dual-RPC readiness and fresh mock oracles (< 24h) before recording:
     ```sh
     node services/judge-demo/verify.mjs testnet judge-02
     node ops/price-refresher/refresh.mjs --check \
       --campaigns="deployments/session7/1952/judge-02/manifest.json"
     ```
   - For rolling renewals (`judge-03`, `judge-04`, … every 6 days so judging coverage never lapses) and emergency manual oracle refreshes, follow [`evidence/release-20261130/ops/judge-renewal-runbook.md`](../evidence/release-20261130/ops/judge-renewal-runbook.md). Faucet if needed: https://web3.okx.com/xlayer/faucet/xlayerfaucet.
2. **Verify both hosted Vercel apps:**
   - **Mainnet (`196`, locked):** https://peridot-sentinel.vercel.app — confirm `/circuits` displays all 5 published Peridot circuits (`#2`, `#3`, `#4`, `#5`, `#6`) on CPU `#410` (`0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5`), verified token/protocol brand marks render cleanly, OKX Onchain OS live quotes/balances respond, and `writesEnabled: false` disclosure is visible.
   - **Testnet (`1952`):** https://peridot-sentinel-ubhj.vercel.app — confirm interactive Testnet flows, Studio, Discover, and Activity snapshot (`Indexed through block …`).
3. **Recording wallet (Testnet `1952`):** Use a dedicated browser profile and wallet on X Layer Testnet (`1952`) funded with faucet test OKB. Never import a mainnet key into the recording browser.
4. **Verify mainnet founder-pilot evidence & explorer links:** Confirm all three `codex-cli` transcripts and dual-RPC receipts in [`SUBMISSION_EVIDENCE.md`](SUBMISSION_EVIDENCE.md) open cleanly on OKX Explorer (Phase C Uniswap V3 `#4`, P1 Spark `spUSDC` `#5`, P2 Aave V3 `#6`). If founder Step 6 P2 Aave closeout is signed before recording, show its revoke/recovery receipt as well; otherwise state explicitly that P2 Step 6 closeout is pending.
5. **Testnet continuous automation & MCP replay artifacts:** Keep `evidence/release-20261130/ops/continuous-automation-demo-1952.json` (4 dual-RPC-verified `1952` txs) and `evidence/session6-mcp-v2/` ready to display beside `/connect` and `/activity`.

## Video script (3:00)

| Time | Segment (Judging Pillar) | Environment / mode | Shown | Verified Evidence / OKX Explorer |
|---|---|---|---|---|
| 0:00–0:20 | **Problem & value (User Value).** Managing DeFi positions means constant watching, and handing funds to an AI or bot today means handing over your keys. Peridot Sentinel: *"Put your portfolio on autopilot. Your money. Your rules. Your intelligence."* | X Layer Mainnet 196 · Live (read-only UI) | Landing `/` on `peridot-sentinel.vercel.app` (verified brand marks, PWA + Android TWA note) | Hosted app https://peridot-sentinel.vercel.app |
| 0:20–0:50 | **Native TapeOut circuits on X Layer Mainnet (Innovation + Ecosystem).** Five deterministic Peridot NAND policy circuits (`#2` Market 63 NAND, `#3` Sentinel 87 NAND, `#4` Execution 59 NAND, `#5` Spark Vault 66 NAND, `#6` Aave Lending 58 NAND) published on **TapeOut CPU `#410`** (`0x4234…00B5`, renounced beacon, `checkRuntime()` codehash pinning on every call). | X Layer Mainnet 196 · Live read-only eval + OKX Explorer | `/circuits` live evaluation + OKX Explorer receipts | [`#2`](https://www.okx.com/web3/explorer/xlayer/tx/0x3d25a3f3003e2b0586385afb99c2da1940b4e3a750bc125e15efb4ae5d7a27f3), [`#3`](https://www.okx.com/web3/explorer/xlayer/tx/0xfcfbbe5c9fb56ae9bab0d44788939474636c6c0e3f873d8e86475f393634d933), [`#4`](https://www.okx.com/web3/explorer/xlayer/tx/0xe7e5f02e699a2dcff8a4867b27fb6c2bd5e9e610aa2dbbe45f392fff69c86241), [`#5`](https://www.okx.com/web3/explorer/xlayer/tx/0xd5f1ddec21f4ee9d21fc9ab4418df59434cbb832ab357275c5bf65cd3e30d54b), [`#6`](https://www.okx.com/web3/explorer/xlayer/tx/0xa29454f1a4f60e7d6e2733d0d38b019aa3855fec49a357787946be821499ca94) |
| 0:50–1:40 | **Flagship: zero-key LLM execution across 3 real Mainnet 196 DeFi verticals (Innovation + Ecosystem).** Isolated `codex-cli` (holding zero keys) executes bounded actions through MCP, then hits on-chain TapeOut 101 bps denials, `BudgetExceeded`, and post-revoke `OperatorNotAuthorized`:<br>• **Uniswap V3 (`#4`, closed & 0-wei reconciled):** swap `0.03 WOKB → 2.572654 USDC` (93 bps), denied at 101 bps, budget denied, revoked & 100% recovered.<br>• **Spark `spUSDC` (`#5`, closed & post-revoke verified):** deposit `1.00 USDC`, partial redeem, denied at 101 bps, revoked & 100% recovered.<br>• **Aave V3 (`#6`, zero borrowing, founder closeout pending):** supply `1.00 USDC`, partial withdraw `0.50 USDC`, denied at 101 bps, budget denied. | X Layer Mainnet 196 (founder pilots) · **Recorded 2026-12-01**, sped up | Terminal MCP transcript + OKX Explorer receipts + `/activity` | Phase C swap [`0x3a78…655`](https://www.okx.com/web3/explorer/xlayer/tx/0x3a78295bc8205d0b8bc0b9e5d5f06adf99fbca3ee904bb97842286d23bb6c655) / `#4` deny [`0xf34e…2b9`](https://www.okx.com/web3/explorer/xlayer/tx/0xf34e38e9fae670045655c7b48b9bfbfa36c51f845a9fd166d36795ab3d08a2b9) / revoke [`0x4bf6…54ea`](https://www.okx.com/web3/explorer/xlayer/tx/0x4bf6c1c343e57a319f9669ba19a8b25d98b574509b4bab036935ef0eb4b454ea); P1 Spark deposit [`0x82ed…c1f`](https://www.okx.com/web3/explorer/xlayer/tx/0x82ed25efb7261468053219021c5498a885fc9e667dde42115508e705f1f06c1f) / `#5` deny [`0x8ff1…d6e`](https://www.okx.com/web3/explorer/xlayer/tx/0x8ff178c9424deb004aa6e80fc5075252f41cc3be73c6593b96b0926ac40b0d6e); P2 Aave supply [`0xf52b…963`](https://www.okx.com/web3/explorer/xlayer/tx/0xf52bca143b0fca3f6f5e39bcbf265d0a5c9924131f95325dc125bf76cba55963) / `#6` deny [`0x3a6d…a45`](https://www.okx.com/web3/explorer/xlayer/tx/0x3a6dfc41ce023e9299c5b9a7790569725fa6d40fda51cc8b0cf22abb31ab4a45) |
| 1:40–2:15 | **Consumer strategy UX, OKX Onchain OS & continuous Testnet 1952 automation (User Value + Ecosystem).** Unified `/portfolio`, `/strategies`, `/discover`, and `/studio` with OKX Onchain OS multi-chain reads. Show deterministic continuous `1952` runner (`services/runner/` zero-key control + `services/automation-runner/` bounded executor, hard-refuses `196`) executing a scheduled swap and halting permanently upon on-chain owner revoke. | Testnet 1952 · Live UI (`peridot-sentinel-ubhj.vercel.app`) + Recorded 2026-12-01 runner evidence | `/portfolio`, `/strategies`, `/discover`, `/studio`, `/activity` | Runner demo `evidence/release-20261130/ops/continuous-automation-demo-1952.json` (grant `0xe496…327e`, swap `0x81b7…492b`, revoke `0x54bf…3165`, post-revoke revert `0x3bf9…60fb`); independent v1 rejections `0x4d973024…`, `0xb0981049…` |
| 2:15–2:40 | **Share, build & mobile distribution (User Value + Innovation).** Export/import a strategy (`peridot.strategy/v1`): importing grants nothing until the user signs exact bounds. Studio launches isolated markets with Merkle-proven policy circuits. Highlight signed Android TWA (`finance.peridot.sentinel`, live DAL on `assetlinks.json`, physical device acceptance pending). | Testnet 1952 · Live UI + Fork/Build proof | `/strategies` (import/review), `/studio/create` | `evidence/fable/run7/`, `https://peridot-sentinel.vercel.app/.well-known/assetlinks.json` |
| 2:40–3:00 | **Commercial model & disciplined path to public Mainnet (Commercial Potential).** Revenue candidates (planned, none live): automation execution fees, Studio market creation/management fees, protocol reserve share, and TapeOut circuit licensing. Next milestones: P2 Aave founder closeout, DigitalOcean droplet hosting for `1952` runner/refresher, physical Android device acceptance, and independent security review before deploying `MainnetAccountFactory` (fork-verified EIP-1167, capped beta `maxAccounts=10`). | — | Roadmap & Architecture slide | `docs/MAINNET_PRODUCT_RELEASE_AND_SEPARATION.md`, `evidence/release-20261130/contracts/mainnet-factory-packet.json` |

Full tx hashes, clickable OKX Explorer links, and contract addresses are in [`SUBMISSION_EVIDENCE.md`](SUBMISSION_EVIDENCE.md).

## Live vs recorded plan

- **Live in the video:** Hosted UI navigation on both `https://peridot-sentinel.vercel.app` (Mainnet `196`, read-only) and `https://peridot-sentinel-ubhj.vercel.app` (Testnet `1952`), live `/circuits` TapeOut `#2`–`#6` read-only evaluations, OKX Onchain OS live reads, and Studio/Strategy review screens.
- **Recorded (with date & explorer hash on screen):**
  - The 3 X Layer Mainnet (`196`) isolated `codex-cli` founder-pilot sessions (Uniswap V3 `#4`, Spark `spUSDC` `#5`, Aave V3 `#6`) and their mined denials/revocations.
  - The Testnet (`1952`) deterministic continuous automation runner 4-tx cycle (`2026-12-01`).
  - The Testnet (`1952`) mined independent policy rejections and strategy adoption signing (re-recordable against `judge-02` if desired).

## Judge walkthrough

[`docs/JUDGE_DEMO.md`](JUDGE_DEMO.md) is the longer, reproducible technical walkthrough on Testnet `1952` (active campaign: **`judge-02`**, fresh EOA `0x8B6B7bd503B9e4A735EC0020A9A6CFc3Fc2D610f`, grants valid through `2026-12-09`). It covers:
1. Create an isolated market in Studio.
2. Connect an external MCP client (generic, `claude -p`, or `codex-cli`) with zero keys in the model process.
3. Run a permitted bounded swap and auto-repay.
4. Show independent Market vs Sentinel policy rejections.
5. Attempt an unauthorized operator action (mined revert).
6. Execute owner `revokeAllOperators` / `revokeGrant`.
7. Inspect decoded receipts in `/activity` and verify Mainnet `196` CPU `#410` circuits `#2`–`#6` on `/circuits`.

The coordinator runs any signer-host steps. Operator keys never reach the browser or the LLM process.
