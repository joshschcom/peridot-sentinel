# STATUS

**Updated:** 2026-12-02 (UTC), by Submission Documentation & Evidence Consistency Lead
**Current milestone:** Submission Freeze Readiness (X Layer × TapeOut Accelerate — deadline Dec 7, 2026 23:59 UTC; working freeze/judging window Dec 2–7+). Five native TapeOut circuits (`#2`–`#6`) live on X Layer Mainnet `196` CPU `#410`; all 3 founder-pilot financial verticals verified via isolated `codex-cli` (Phase C & P1 closed & recovered; P2 Aave founder Step 6 closeout pending); continuous `1952` automation runner verified; `judge-02` live through 2026-12-09.

---
_Historical log preserved verbatim from M0 (2026-11-25) through 2026-12-02:_

## Leads and sessions
| Role | Runtime | Session / handle | State |
|---|---|---|---|
| Claude (orchestrator) | Claude Code, claude-opus-5-5 | this session | active |
| Astra 6.2 | Codex CLI 0.171.0, `gpt-6.2-astra`, sandbox workspace-write@repo, network on, multi_agent_v2 | see "Astra session" below | running |
| Fable 5.2 | Claude Code subagent, `fable` (claude-fable-5-2) | Claude background subagent | running |

Astra session: resume with `codex exec resume <id>`. The ID is recorded below after launch.
- astra-m0: `01a212ed-f090-7143-89e7-8b707c7b7631` (log: `../.agent-logs/astra-m0.log`)
- astra-s2: same Codex thread resumed (`codex exec resume 01a212ed-…`), JSON event log `../.agent-logs/astra-s2.jsonl`, brief `.agent-briefs/astra-s2.md`

## Commits
- `fae7cdad` = tag `pre-xlayer-hackathon`, the imported baseline from peridot-contracts-2-5@e08e5363.

## Completed
- Workspace and baseline inspection (see DECISIONS D1–D7).
- X Layer chain IDs verified: mainnet 196, block ~76.84M; testnet 1952, block ~47.15M.
- TapeOut TAP-10 candidates on mainnet all have code:
  - factory proxy 0x1f09, 130 B
  - impl 0x7495, 7671 B
  - beacon 0xf70d, 619 B, `implementation()` = 0x977f
  - processor impl 0x977f, 12562 B

  The same addresses on testnet have no code. The beacon's `owner()` returns 0x0, which still needs interpretation.

## Blockers
- No known TapeOut deployment on testnet 1952 (A1 is searching). See D8.
- Testnet deployer 0x8C1741a53d5FB97D74C1d105b0fbFbb4740d5D67 holds 0 OKB and needs the faucet.
- No git remote (D5, founder decision).

## Tests and deployments
- Nothing built or deployed yet.

## Update: Astra delivered M0-interface-v1
- INTERFACES v1 committed at `58684b1` and relayed to Fable.
- **Process note:** the Codex sandbox blocks writes to `.git`, so Astra leaves its work in the working tree and Claude commits its reviewed paths with `Agent: astra` attribution.
- **Blocker (M0-testnet-gas):** the X Layer faucet is a web form at https://web3.okx.com/xlayer/faucet/xlayerfaucet (0.2 OKB/day). The founder needs to request OKB for `0x8C1741a53d5FB97D74C1d105b0fbFbb4740d5D67`. Local and fork work continues in the meantime.

## Update: M1 and M2 implemented locally; first real TapeOut evaluation
- **`fe0c60b`** contains Astra's M1 work (PolicyRegistry, TapeOutPolicyAdapter, DevelopmentReferenceProcessor, @peridot/circuit-sdk) and M2 work (MarketFactory, IsolatedController, MarketPToken, mocks).
  - Claude re-ran the tests: `forge test` on test/policies passed 4/4 and on test/markets passed 6/6; `npm --prefix packages/circuit-sdk test` passed 8/8. Nothing failed or was skipped.
  - Baseline deviation in PToken: exact-underlying redeems now round redeemTokens up (ceil), and mints that round to zero shares are rejected.
- **TapeOut mainnet, read-only (evidence/a1/mainnet-reads.json):**
  - Processor CPU 275 `0xB04EB79D1A5EECaabAAfF7B77d7c27578EE693FF`, circuit 1, block 76844958. Its eval matched the pinned TAP Python model on 4/4 truth-table inputs. eth_estimateGas came back at 50,601–51,183.
  - Trust finding: the official factory `0x1f09…` reports itself **unsealed**. Its owner is `0xB3D85b42A045c1A88D800CAD0F55d2566a4D3138`, and the current proxy implementation `0x336e9f0f…ae2a` is not the TAP-10 candidate. The adapter must pin the processor and fail closed, and this belongs in SECURITY_MODEL.
- Still open: fork fabrication of the Peridot policy circuits (A1), any official testnet deployment, testnet gas, and Sentinel (M3).

## Update: TapeOut fork gate passed; M3 runs end to end on a local chain
- **`cc9445a`.** Claude re-ran `forge test` (15/15 passed across 3 suites) and `circuit-sdk` (9/9 passed).
- **TapeOut spike (A1).** On a fork of X Layer mainnet at block 76844958, both Peridot policy circuits were fabricated on the real TapeOut processor `0x4234…00b5`:
  - fork-only circuit IDs 2 and 3; market 63 NAND, account 87 NAND
  - all 12/12 vectors matched
  - Solidity eval gas: market ~176k, account ~230k
  - simulated fees 0.00326 OKB; new CPUs on the factory are priced in BEM
  - no public transaction was sent
- **M3.** SentinelAccount/Factory plus the deterministic keeper, on local Anvil. Keeper tx `0x6f12…62e9b6` repaid 20 mUSD and moved LTV from 5001 to 3751 bps.
- **Open:**
  - the local manifest was built from a dirty tree; Astra will rebuild it from a clean commit
  - testnet gas (founder faucet)
  - official testnet TapeOut deployment and eligibility (organizer)
  - decision D8(b): a mainnet fabrication would cost about 0.003 OKB of real fees

## Update: Astra session 1 ended (exit 0); session 2 started
- Session 2 scope:
  - fix the DEMO_MATRIX chain labels;
  - write the D8(b) mainnet fabrication proposal (prepare only);
  - build the Studio policy registration path (INTERFACES v1.2);
  - add demo operations scripts (price move, liquidation, second market, one-command setup);
  - add an activity read API;
  - run the keeper as a service;
  - deploy to testnet once funded.
- Sub-agent use could not be independently confirmed from the session 1 text log. Session 2 runs with `--json` event logging so that sub-agent activity can be audited.

## Update: M4 local product complete; D8(b) proposal ready for the founder
- **`43f3b60`:** INTERFACES v1.2, with permissionless Studio market templates (Merkle-root proof checked against the real on-chain netlist) and the PolicyAllowed event.
- **`9dcdd95`:**
  - Demo ops: fresh, price, isolate and liquidate.
  - Market B is unaffected by a liquidation in market A.
  - Keeper service with the `/v1/status` and `/v1/activity` endpoints.
  - New v1.2 local manifest.
- **Tests (re-run by Claude):** forge 21/21, circuit-sdk 11/11, keeper tsc ok.
- **D8(b):** `docs/coordination/D8b-mainnet-fabrication-proposal.md` holds three UNSIGNED calls on the existing public CPU 410 (TapeReel, third-party).
  - Estimated cost 0.00327868 OKB (~$0.25), ceiling 0.003321 OKB. No BEM needed.
  - The alternative, a Peridot-branded CPU, costs 0.11 BEM plus ~0.0026 OKB (~$2.30 indicative) and needs BEM bridged from BNB Chain.
  - **Founder approval required. Nothing has been sent.**
- **Sub-agents:** session 2 used A1, A2, A5 and A6, named per notice.

## Update: Astra session 2 closed (exit 0); session 3 started, bounded
- Session 2 closed at `d65e1ea`. The 1952 no-key preflight passed at `a0b0b88`, and the pinned deploy invocation is in `contracts/script/DEPLOY.md`.
- Session 3 (log `.agent-logs/astra-s3.jsonl`) covers four items:
  - answering open Fable requests;
  - `docs/P1_MARGIN_FEASIBILITY.md`, design only;
  - `docs/coordination/RELEASE_GAP_ANALYSIS.md`;
  - cheap targeted hardening.

  It has no deploy authority and no P1 implementation.
- Claude runs a background watcher on the 1952 deployer balance. When it is funded, Claude starts a pinned testnet deploy session.
- Blocked on the founder:
  - the faucet, for both addresses;
  - the D8(b) decision;
  - organizer answers.

## Update: session 3 analysis accepted (`6afa863`); session 4 fixing the rate cadence
- **P1 margin:** deferred. The legacy engine cannot attach to the P0 markets through configuration. A labeled local mock version is estimated at 32–56 agent-hours after P0.
- **Funded release:** all five §12 gates are open. Closing them is estimated at 104–178 agent-hours, so there is no basis for a funded mainnet launch by Dec 6/7. The recommendation is testnet only, plus D8(b) circuit-only evidence.
- **BUG (P0), found by Astra:** the demo rate model uses 2,102,400 blocks/year, but X Layer 196 and 1952 both run 1 block/s (Claude measured 1952: 86,400 blocks in 86,400 s). Accrual is therefore ~15× the displayed APR. Astra session 4 is fixing it before the testnet deploy. Fable has been warned, and the shared node will be redeployed after the fix.
- **Shared local node:** run by Claude at 127.0.0.1:18545, with state persisted. The keeper read service is on :8787 in simulate-only mode.

## Update: frontend integrated with real contracts (local); rate fix live on the shared node
- **`ac9b26a` (Fable).** A browser wallet E2E ran on the shared local chain: Studio create, then supply, activate, Sentinel create/fund/collateral/borrow, then the activity view. It sent 14 txs with 0 reverts. Both rejection states were shown via `eth_call` simulation.
  - Claude verified 4 receipts on chain and reviewed the screenshots in `evidence/screenshots/local-e2e/`.
- **`586af97`.** Rate-cadence fix: forge 24/24, plus a regression test that is red on the old model and green on the fix.
- **`78b2d1a`.** The shared node was redeployed from `ac9b26a`. `blocksPerYear` = 31,536,000 on chain.
- **Fable's next tasks:**
  - independent rejection scenarios (account-only deny; market-only deny via Sentinel)
  - Sentinel operator, revoke, trigger, repay and withdraw writes
  - the keeper API proxy
  - 390px chain-mode checks
- **Still open:**
  - founder: faucet, D8(b), organizer answers
  - Astra session 4 is finishing the preflight on the fix commit

## Update: Fable run 1 complete; Fable run 2 started
- **Run 1** delivered `a6860e6` … `1930865`.
  - All routes exist. In the default build (1952) every route runs in fixture mode.
  - In local chain mode, Studio, supply, activate and the Sentinel create/fund/collateral/borrow flow work, and activity is read from logs.
  - Tests: npm test 31/31, tsc clean, next build passes for both targets. The local E2E passed 3 runs, the latest with 16 txs and 0 reverts.
  - The derived APR matches on-chain `ratePerBlock × blocksPerYear`.
- **Run 2 tasks:**
  1. independent rejections (a 65% and a 50% market vs the 55% account policy);
  2. Sentinel owner writes plus the OwnerOnly view;
  3. a keeper API proxy;
  4. testnet readiness: per-target gating, paginated logs, chain-mode negatives;
  5. 390px chain checks.
- **Process note:** in run 1 the permission system denied Fable starting its own Anvil node. Fable did not work around it. Since then Claude has run a single shared local node (18545) and the keeper read service as orchestrator infrastructure, and Fable uses only that node.

## Update: M4 TESTNET DEPLOYED (X Layer 1952) + live keeper auto-repay
- The founder funded both testnet wallets with 0.2 OKB.
- Deployed from pinned `39c0a54`, after the keyless preflight passed, as `34797b2`:
  - 30 deployer txs (nonces 0..29, no duplicates), costing about 0.00045 OKB;
  - 13 code addresses verified.
- Public testnet auto-repay by the separate operator:
  - tx `0x38cb05f1…f5a77`, block 47161960;
  - LTV went from 5001 to 3751 bps, and the grant budget was consumed.
- **Public RPC flakiness:** some backends serve stale state or no block 0. I committed a bounded genesis-read retry as `39c0a54`, and the journaled resume handled the stale post-write checks.
- **Next:**
  - Fable makes the default 1952 build correct, then runs independent rejections and the owner writes.
  - DEMO_MATRIX 1952 cells still need filling.
  - A fresh testnet keeper demo position is needed before recording.
  - The D8(b) decision and the organizer answers are still pending.

## Update 2026-11-26: rebrand to Peridot Sentinel; scope expansion; M4 report
- **D11 rebrand:** the project is now Peridot Sentinel.
- **D12 scope expansion:** recorded.
- **D13 narrowed plan:** sent for review.
- **D14 D8(b) hold:** in effect.
- Tags: `m4-fallback` (6657771) and `m4-testnet-deployed-src` (39c0a54).
- Fable run 2 stopped on a transient API billing error. Its work was checkpointed in `6657771`, and the model is available again.
- Claude re-verified the independent rejections in `d334494`.
- Running now:
  - Astra session 5: design freeze, then adapters and MCP.
  - Fable run 3: 1952 correctness, rebrand, Automate.
- Docs added: PRIOR_WORK_AND_DIFF, SUBMISSION_EVIDENCE, DEMO_RUNBOOK. The relay report is in `reports/M4-testnet-and-scope.md`.

## Update 2026-11-26 (later): Connect flagship live on testnet; remote created; Astra s6 and Fable r4 running
- **`8ce2329`, Astra session 5 (additive v2):**
  - SentinelAccount v2 and typed adapters;
  - the Uniswap v3 swap, fork-verified against the real router;
  - the EXECUTION circuit;
  - Sentinel Connect MCP (12 tools, one restricted execute);
  - D8b-v2 (three circuits, unsigned, ceiling 0.004647 OKB).
  - Claude re-ran the suites: expansion 15/15, core 24/24, MCP 7/7.
- **Connect flagship on PUBLIC 1952:** tx `0xc5daaf34…0b0f`.
- **Fable run 3** (`3d56dde`…`32648c6`):
  - 1952 browser-verified (44 loads, 0 deployment banners);
  - rebrand, Automate, portfolio, and native mainnet eval for CPU 275.
- **Remote:** `joshschcom/peridot-sentinel`, private, pushed. A fresh-clone `npm ci` plus web build passes (Vercel simulation).
- **Running:**
  - Astra session 6: account-v2 operator enumeration, gas headroom, v2 testnet deploy, mined independent rejections on 1952, activity snapshot indexer, ERC-4626.
  - Fable run 4: Connect UI to "Available on testnet", native eval for the three circuits, v2 UI, Vercel readiness, negative checks.
- **Founder actions:**
  - Vercel import;
  - OKX API credentials;
  - D8b-v2 signing (Nov 28);
  - organizer answers;
  - eventual repo transfer and 2FA.

## Update: ChatGPT accepted M6 (D20); genuine-LLM MCP plan (D21)
- `81fb457`: account v2 now has operator enumeration and `revokeAllOperators` (epoch). Keeper gas headroom raised to +30k. Account tests 10/10.
- **Astra, session 6 (running).** In progress:
  - v2 testnet deploy
  - mined independent rejections
  - indexer
  - ERC-4626

  D20 additions:
  - check the constant-time epoch across every entry point
  - MCP v2 tools with a bounded amount, plus a mined-revert tool
  - indexer hardening
  - D8(b) pre-sign check and post-publish scripts
  - v2 running against the real published circuits on a 196 fork
- **Fable, run 4 (running).** Connect marked as available on testnet; native-eval config for the 3 circuits; v2 UI behind flags; Vercel readiness. D20 adds clean-browser hosted validation, bundle secret scan, and labelling (scripted vs LLM, simulated vs mined, evaluation vs enforcement).
- **Claude.** Will run the headless `claude -p --mcp-config` LLM session on 1952 once Astra's v2 MCP tools land.
- **Founder.** Needed for: Vercel import, OKX credentials (server-side), D8(b) signing on Nov 28 after the pre-sign check, organizer answers.

## Update: M7. Astra session 6 complete; genuine LLM session; v2, vault and emergency stop on public 1952
- Latest commit is `3cb36c5`. The report is `reports/M7-v2-connect-llm.md`.
- Fable run 4 is still running.
- Waiting on the founder for: Vercel, OKX credentials, D8(b) signing on Nov 28, and organizer answers.

## Update: Astra s7 and Fable r4 complete; Astra s8 and Fable r5 (strategy-first) running
- **Astra session 7** (`ab54ec6`):
  - native enforcement verified on a fork (zero dev-processor calls; fail-closed);
  - security review, one Low finding (candidate fix not deployed);
  - size analysis (split factory);
  - judge-01 live on 1952 (49 txs, setup run by Claude);
  - strategy SDK (`peridot.strategy/v1`);
  - LP lifecycle fork-only and disabled;
  - OKX prep blocked on credentials.
- **Fable run 4** (`f582dfa`, pushed):
  - Connect available, with onboarding;
  - native eval ready for the public IDs;
  - v2 read-only: Trade, positions, mined rejections, activity snapshot;
  - hosting files and checks;
  - 74/74 unit tests, plus local hosted and chain checks.
  - The vault UI is not built: no owner wallet was available.
- **Running:**
  - Astra session 8: v2 and vault on the shared local node for browser write acceptance, the MCP tool catalogue, and judge-01 loader data.
  - Fable run 5: the D23 strategy-first redesign (landing, nav groups, Portfolio, Strategies, Discover, Studio, judge-01 wiring, local write acceptance).
- **Founder:** Vercel, OKX credentials, D8(b) on Nov 28, organizer.

## PAUSE (usage limit reached): resume checklist
- **Last pushed:** 19a035c (Astra session 8 closed). Fable run 5 (strategy-first redesign) was told to commit at a clean point and update FABLE_NOTES.md. Check `git status` and `git log`, then push its commits.
- **Background services run by Claude** (they may stop when the session ends):
  - shared Anvil 127.0.0.1:18545 (state in .research/anvil-18545-state.json);
  - keeper read service :8787 (simulate-only);
  - private 1952 fork :19750 (auto-impersonate).

  Restart commands are in this STATUS history.
- **Resume Astra** with `codex exec resume 01a212ed-f090-7143-89e7-8b707c7b7631`. Resume Fable with a new run that reads apps/web/FABLE_NOTES.md.
- **Founder actions pending:** Vercel import; OKX credentials (server-side env only); D8(b) signing on Nov 28 after `docs/coordination/D8b-presign-check.sh`; the one remaining organizer question.
- **Watch items:**
  - judge-01 grants expire 2026-12-03 16:50 UTC; create judge-02 on demo day.
  - The local M4 oracle goes stale about 24 h after the refresh on 11-26.
  - Feature freeze 2026-12-02.

## Resumed after the usage-limit pause
- **Fable run 5** (`bbef59b`…`64a79a2`, pushed) did the D23 strategy-first redesign:
  - new routes: Portfolio, Strategies, Discover and Activity (old URLs redirect);
  - redesigned landing and Studio;
  - strategy adoption and revocation signed in a browser on the private 1952 fork (both templates);
  - local v2 and vault owner flows accepted in a browser;
  - v1 local E2E green.
- **Claude re-verified** run 5's final code: npm test 83/83, tsc clean, token check clean, next build OK.
- **Fable run 6 (running):**
  - fix the stale check scripts and run every check;
  - accept the vault and v2 owner flows on the 1952 fork, which is the precondition for flipping vault `uiEnabled` on 1952;
  - run-4 leftovers (tools.json, judge-01 wiring, onboarding alignment, merged activity);
  - screenshots and a fresh-clone build.
- **Services up:** 18545, 8787, 19750.

## Update 2026-11-30: Mainnet Release Takeover (Phase A complete; ready for D8(b) founder signing)
- **Orchestrator & Workstreams:** Transitioned to Gemini 4 Neon (High) with parallel subagents Lead A (contracts), Lead B (frontend), and Lead C (ops/verification) working on dedicated branch `release/mainnet-pilot`. `main` remains clean and untouched at `f84411f` (verified live on `https://peridot-sentinel.vercel.app`). Legacy CLIs (`codex`, `claude`, `vercel`) are not installed in `PATH`.
- **P0 Testnet Restored (PUBLIC-TESTNET):** Refreshed all 4 expired shared mock prices at unchanged values (`ops/price-refresher/refresh.mjs`, chain 1952 only, expiry guard preserved). Verified deployer `0x8C17…5D67` has 0 wei OKB and nonce 0 on mainnet 196. Evidence: `evidence/release-20261130/testnet-refresh-20261130.json`.
  - `mWOKB`: `0xc355ac98cd6f4a727f29da16eea8f08b8516aa2f79f81cbcab0e8dd2976f7736`
  - `mUSDC`: `0xf5727be4c0fca3f47f9e24a915aa2126ccb5f96edd11210fd8e50095186ae94d`
  - `MockCollateral`: `0xefde1759f1f59d887e3ccc7a8be157f2b0dc30a03b4460fa998ad18fd1deb913`
  - `MockDebt`: `0x9d82e2385af9087102093d0431fa5bbbaa5bfb9a5a37e51fd9f55525cf653800`
- **P0 D8(b) Pre-Sign Verified (PUBLIC-MAINNET read-only):** Passed at block `77,270,971` (`2026-11-30T12:00:07Z`). All CPU #410, Factory, Beacon, Implementation, NAND component (9,837 available / 209 needed), and fee bindings unchanged; ceiling remains `0.004647 OKB`. Awaiting founder public mainnet EOA address and 4 signed tx hashes.
- **Lead A — Additive Mainnet Swap Pilot (`contracts/expansion/src/mainnet/`):**
  - Implemented `NativeExecutionPolicy.sol` and `MainnetSentinelAccount.sol` (chain 196/31337 only, zero lending dependencies, zero dev-processor fallback, reusing verbatim `ChainlinkSwapQuoteSource.sol` and `SinglePoolSwapAdapter.sol`).
  - Independently re-verified Foundry suites: `contracts/` **34/34 passed**; `contracts/expansion/` **59/59 passed** (including 15/15 §11 mainnet pilot release checks, 256-run slippage fuzz, and 256-run / 128,000-call `MainnetGrantInvariant` with 0 reverts).
  - Live X Layer 196 fork rehearsal at block `77,272,343` passed end-to-end (`evidence/release-20261130/contracts/mainnet-pilot-fork.json`): real CPU #410 `eval` allowed `0.05 WOKB → 4.229342 USDC` on Uniswap V3 5bps pool (`457,999` gas), denied 101 bps (`ExecutionPolicyDenied`), rejected unauthorized/revoked operator, and recovered 100% of remaining WOKB + USDC to owner.
  - Unsigned founder pilot proposal drafted in `docs/coordination/MAINNET_PILOT_PROPOSAL.md`.
  - P2 funded lending remains on testnet 1952 (D27).
- **Lead B — Frontend Mainnet/Testnet Experience (`apps/web/**`):**
  - Implemented X Layer Mainnet (196) vs Testnet (1952) selector, strict balance isolation, closed-pilot availability disclosures, global read-only write gate in Mainnet mode, wallet-free TapeOut circuit wiring, and `#judge-guide`. Integrating 3 new mainnet ABI error labels (`InvalidFeed`, `SequencerUnavailable`, `IdentityMismatch`) and `mainnet-pilot-196.json`.
- **Lead C — Operations & Live Verification (`evidence/release-20261130/ops/`):**
  - Live Vercel + OKX verified today (`1 WOKB → 84.465087 USDC`; X Layer, Ethereum, Solana native balances `agree` with independent RPCs; Base remains off).
  - JS/TS baseline tests: **116/116 passed**.
  - `judge-01` verified 49/49 receipts on both RPCs (`repayReady: true`, `swapReady: false` due to dedicated `jWOKB`/`jUSDC` mock oracle expiry; grants expire Dec 3 16:50 UTC). `judge-02` scheduled for Dec 1–2 creation.
  - DigitalOcean refresher README updated to NodeSource Node 22.
- **Pending Founder Actions (as of 2026-11-30, superseded by 2026-12-02 below):**
  1. Supply public X Layer mainnet (196) EOA address for D8(b) pre-sign check, then sign the 4 D8(b) circuit-publication calls (ceiling `0.004647 OKB`).
  2. After D8(b), approve separate unsigned proposals for `NativeCircuitWitness` and the Mainnet Sentinel Pilot (`docs/coordination/MAINNET_PILOT_PROPOSAL.md`).
  3. Provision DigitalOcean droplet for recurring testnet refresher (`ops/price-refresher/README.md`).

## Update 2026-12-02: 5 Native TapeOut Circuits Live on 196, 3 Mainnet Founder Pilots Verified, Continuous 1952 Runner Verified, Submission Freeze Readiness

- **Dual-RPC Mainnet Verification Anchor (2026-12-02):** X Layer Mainnet (`196`) verified identical across `https://rpc.xlayer.tech === https://xlayerrpc.okx.com` at block **`77,437,547`**, hash `0x708da30f22e17b97d520a8240bb3d84cadae67379fd39194561c79abd98c4dab`.
- **Hackathon Submission Timeline (X Layer × TapeOut Accelerate):**
  - Confirmed submission deadline: **December 7, 2026 at 23:59 UTC** (shortlisted teams advance to offline Demo Day; verify official OKX Build X portal for any late changes). Repo working freeze / judging window: Dec 2–7+.
  - Mandatory items ready in `docs/SUBMISSION_EVIDENCE.md`, `docs/DEMO_RUNBOOK.md`, and `docs/PRIOR_WORK_AND_DIFF.md`.
- **Five Published Native TapeOut Circuits on X Layer Mainnet (`196`) CPU `#410` (`0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5`):**
  - `#2` Market Policy V1 (63 NAND, block `77,276,024`): [`0x3d25a3f3003e2b0586385afb99c2da1940b4e3a750bc125e15efb4ae5d7a27f3`](https://www.okx.com/web3/explorer/xlayer/tx/0x3d25a3f3003e2b0586385afb99c2da1940b4e3a750bc125e15efb4ae5d7a27f3)
  - `#3` Sentinel Policy V1 (87 NAND, block `77,276,035`): [`0xfcfbbe5c9fb56ae9bab0d44788939474636c6c0e3f873d8e86475f393634d933`](https://www.okx.com/web3/explorer/xlayer/tx/0xfcfbbe5c9fb56ae9bab0d44788939474636c6c0e3f873d8e86475f393634d933)
  - `#4` Execution Policy V2 (59 NAND, block `77,276,046`): [`0xe7e5f02e699a2dcff8a4867b27fb6c2bd5e9e610aa2dbbe45f392fff69c86241`](https://www.okx.com/web3/explorer/xlayer/tx/0xe7e5f02e699a2dcff8a4867b27fb6c2bd5e9e610aa2dbbe45f392fff69c86241)
  - `#5` Spark Vault Policy V1 (66 NAND, block `77,346,823`): [`0xd5f1ddec21f4ee9d21fc9ab4418df59434cbb832ab357275c5bf65cd3e30d54b`](https://www.okx.com/web3/explorer/xlayer/tx/0xd5f1ddec21f4ee9d21fc9ab4418df59434cbb832ab357275c5bf65cd3e30d54b)
  - `#6` Aave Lending Policy V1 (58 NAND, block `77,363,998`): [`0xa29454f1a4f60e7d6e2733d0d38b019aa3855fec49a357787946be821499ca94`](https://www.okx.com/web3/explorer/xlayer/tx/0xa29454f1a4f60e7d6e2733d0d38b019aa3855fec49a357787946be821499ca94)
  - Processor boundary: Testnet `1952` runs `DevelopmentReferenceProcessor` (no official TapeOut testnet deployment); Mainnet `196` enforces all 3 financial pilots natively on TapeOut CPU `#410` (`TapeOutBeacon.owner() == 0x0` renounced; `checkRuntime()` pins CPU/Beacon/Implementation codehashes on every call).
- **Three Live X Layer Mainnet (`196`) Founder-Pilot Verticals** (all executed via isolated external LLM `codex-cli` holding zero keys, dual-RPC verified, public browser writes remain disabled `writesEnabled: false`):
  - **Phase C — Uniswap V3 Bounded Swap (`MainnetSentinelAccount` `0x3f78Fc245Bb93f0e669bD2EEd7eD2777e8bc80C2`, Circuit `#4`, CLOSED & 0-wei reconciled):**
    - Swap (`0.03 WOKB → 2.572654 USDC`, 93 bps): [`0x3a78295bc8205d0b8bc0b9e5d5f06adf99fbca3ee904bb97842286d23bb6c655`](https://www.okx.com/web3/explorer/xlayer/tx/0x3a78295bc8205d0b8bc0b9e5d5f06adf99fbca3ee904bb97842286d23bb6c655) (blk `77,294,390`)
    - Mined `#4` `ExecutionPolicyDenied` (101 bps): [`0xf34e38e9fae670045655c7b48b9bfbfa36c51f845a9fd166d36795ab3d08a2b9`](https://www.okx.com/web3/explorer/xlayer/tx/0xf34e38e9fae670045655c7b48b9bfbfa36c51f845a9fd166d36795ab3d08a2b9) (blk `77,294,457`)
    - Mined `BudgetExceeded`: [`0xcfc95f36629bb2da888abce21fca1f5b753c892e9e00ca3bd49e7692c611b402`](https://www.okx.com/web3/explorer/xlayer/tx/0xcfc95f36629bb2da888abce21fca1f5b753c892e9e00ca3bd49e7692c611b402) (blk `77,294,498`)
    - Founder `revokeAllOperators` (`operatorEpoch=1`): [`0x4bf6c1c343e57a319f9669ba19a8b25d98b574509b4bab036935ef0eb4b454ea`](https://www.okx.com/web3/explorer/xlayer/tx/0x4bf6c1c343e57a319f9669ba19a8b25d98b574509b4bab036935ef0eb4b454ea) (blk `77,342,518`)
    - Mined post-revoke `OperatorNotAuthorized`: [`0x6320f04233dff3f47f37a37daee72b3a291778ca370b1d10bf00576a41b7b310`](https://www.okx.com/web3/explorer/xlayer/tx/0x6320f04233dff3f47f37a37daee72b3a291778ca370b1d10bf00576a41b7b310) (blk `77,343,235`)
    - Owner 0-wei withdrawals: WOKB [`0x6f3b247b3e4419b6e4a65b89b34eb1aa1bd80fcae5f2e7531e96457fea262373`](https://www.okx.com/web3/explorer/xlayer/tx/0x6f3b247b3e4419b6e4a65b89b34eb1aa1bd80fcae5f2e7531e96457fea262373) (blk `77,346,781`), USDC [`0x3603c4fa9fcfde946724382331cf935f7ffe9016ca0bc319e081a88b747f1895`](https://www.okx.com/web3/explorer/xlayer/tx/0x3603c4fa9fcfde946724382331cf935f7ffe9016ca0bc319e081a88b747f1895) (blk `77,346,786`).
  - **P1 — Spark Savings `spUSDC` ERC-4626 Vault (`MainnetVaultAccount` `0x0B7A33dda3d94867d3cB91A51022Bf2116CF3d81`, Circuit `#5`, CLOSED & post-revoke verified):**
    - Deposit (`1.00 USDC → 0.992993 spUSDC`): [`0x82ed25efb7261468053219021c5498a885fc9e667dde42115508e705f1f06c1f`](https://www.okx.com/web3/explorer/xlayer/tx/0x82ed25efb7261468053219021c5498a885fc9e667dde42115508e705f1f06c1f) (blk `77,358,866`)
    - Partial redeem (`0.496496 spUSDC → 0.499999 USDC`): [`0x7a79f3f96677fad4e7b110bd26b7faae02b19cb681e8ccbe5b2aaa9ca12ad3f5`](https://www.okx.com/web3/explorer/xlayer/tx/0x7a79f3f96677fad4e7b110bd26b7faae02b19cb681e8ccbe5b2aaa9ca12ad3f5) (blk `77,359,004`)
    - Mined `#5` `VaultPolicyDenied` (101 bps): [`0x8ff178c9424deb004aa6e80fc5075252f41cc3be73c6593b96b0926ac40b0d6e`](https://www.okx.com/web3/explorer/xlayer/tx/0x8ff178c9424deb004aa6e80fc5075252f41cc3be73c6593b96b0926ac40b0d6e) (blk `77,359,100`)
    - Mined `BudgetExceeded`: [`0x4de0f0b622a7bf9f0f1eaa1275980bb420bab99f279f7e9e2815906223ce477e`](https://www.okx.com/web3/explorer/xlayer/tx/0x4de0f0b622a7bf9f0f1eaa1275980bb420bab99f279f7e9e2815906223ce477e) (blk `77,359,158`)
    - Founder revoke + full recovery (`operatorEpoch=1`, `0` balances, `0/3` allowances) & mined post-revoke `OperatorNotAuthorized`: [`0x9e7d8ffc611b7fe8246dc28e88934e6cb89166ca051fc0dad30f7c39642e99eb`](https://www.okx.com/web3/explorer/xlayer/tx/0x9e7d8ffc611b7fe8246dc28e88934e6cb89166ca051fc0dad30f7c39642e99eb) (blk `77,365,728`).
  - **P2 — Aave V3 USDC Supply & Withdraw (`MainnetAaveAccount` `0x4Cad2d82A85e3043B4f24c58D329C50D8f5E90d6`, Circuit `#6`, zero borrowing — LLM execution verified; founder Step 6 revocation & closeout pending):**
    - Supply (`1.00 USDC → 0.999999 aXlrUSDC`): [`0xf52bca143b0fca3f6f5e39bcbf265d0a5c9924131f95325dc125bf76cba55963`](https://www.okx.com/web3/explorer/xlayer/tx/0xf52bca143b0fca3f6f5e39bcbf265d0a5c9924131f95325dc125bf76cba55963) (blk `77,366,186`)
    - Partial withdraw (`0.50 USDC`): [`0xfb335ce2969f67f28bc2cecbcd4df445e5fe646a18234d9d266fc7e6e57b8f41`](https://www.okx.com/web3/explorer/xlayer/tx/0xfb335ce2969f67f28bc2cecbcd4df445e5fe646a18234d9d266fc7e6e57b8f41) (blk `77,366,269`)
    - Mined `#6` `AavePolicyDenied` (101 bps): [`0x3a6dfc41ce023e9299c5b9a7790569725fa6d40fda51cc8b0cf22abb31ab4a45`](https://www.okx.com/web3/explorer/xlayer/tx/0x3a6dfc41ce023e9299c5b9a7790569725fa6d40fda51cc8b0cf22abb31ab4a45) (blk `77,366,336`)
    - Mined `BudgetExceeded`: [`0x43164565746c5875809005fc9f76d968673b335383995dd787ce41958761f82a`](https://www.okx.com/web3/explorer/xlayer/tx/0x43164565746c5875809005fc9f76d968673b335383995dd787ce41958761f82a) (blk `77,366,378`).
- **Hosted Deployments, Verified Brand Marks & Android TWA:**
  - Mainnet (`196`, env-locked, `writesEnabled: false`): `https://peridot-sentinel.vercel.app` (verified brand marks integrated in `f9ea909`).
  - Testnet (`1952`, env-locked): `https://peridot-sentinel-ubhj.vercel.app` (proposed vanity alias `peridot-sentinel-testnet.vercel.app` available).
  - Signed production Android TWA APK (`finance.peridot.sentinel`): Digital Asset Links verified live on `https://peridot-sentinel.vercel.app/.well-known/assetlinks.json`, Scheme v2/v3 verified; physical Android device acceptance still pending.
- **Continuous Testnet `1952` Automation Runner & `judge-02`:**
  - Architecture reconciled in `docs/RUNNER_ARCHITECTURE_RECONCILIATION.md`: `services/runner/` (zero-key advisory/control plane) + `services/automation-runner/` (sole bounded `1952` execution/nonce plane, hard-refuses `196`).
  - Verified by live `PUBLIC-TESTNET` demo (`evidence/release-20261130/ops/continuous-automation-demo-1952.json`, 4 dual-RPC-verified `1952` txs: grant `0xe496ee74…327e`, scheduled swap `0x81b7a2d6…492b`, revoke `0x54bff975…3165`, post-revoke revert `0x3bf90708…60fb`). Cloud droplet hosting remains awaiting founder server provisioning.
  - Judge campaign `judge-02` provisioned on `1952` (`2026-12-02`, fresh EOA `0x8B6B7bd503B9e4A735EC0020A9A6CFc3Fc2D610f`, 7-day bounded grants through `2026-12-09`) with rolling renewal runbook (`evidence/release-20261130/ops/judge-renewal-runbook.md`) and `ops/price-refresher/refresh.mjs`.
- **Mainnet Account Factory & Security Verification Summary:**
  - `MainnetAccountFactory` + `UserMainnetPortfolioAccount` (EIP-1167, locked impl `owner=0x…dEaD`, capped beta `maxAccounts=10`): 2-wallet live `196` fork-verified (`4/4` tests), unsigned & NOT yet deployed pending founder approval and independent review (`evidence/release-20261130/contracts/mainnet-factory-packet.json`). Internal tests are NOT an independent audit.
  - Security checks: exact byte-for-byte masked bytecode match of live `SinglePoolSwapAdapter` (`0xEccBcD919d9A229CFb69D0a06696A2FAc7D9fC66`) to `src/swap/SinglePoolSwapAdapter.sol` (Low-severity pre-use readback remains in undeployed `CheckedSinglePoolSwapAdapter.sol`); owner outage recovery verified across all 4 account contracts; TapeOut Beacon `owner == 0x0` + on-chain `checkRuntime()` pinning vs unsealed Factory & unverified Sourcify impl; Spark `spUSDC` ERC-1967 proxy upgradeability trust assumption noted.
- **Pending Founder Actions (as of 2026-12-02):**
  1. Execute P2 Aave V3 Step 6 revocation & owner recovery on `MainnetAaveAccount` (`0x4Cad…90d6`).
  2. Provision DigitalOcean droplet for `services/runner/`, `services/automation-runner/`, and `ops/price-refresher/` (Testnet `1952` only).
  3. Complete physical Android device acceptance for signed TWA APK (`finance.peridot.sentinel`).
  4. Optionally attach vanity alias `peridot-sentinel-testnet.vercel.app` to the Testnet Vercel project; hold `MainnetAccountFactory` deployment until founder approval and independent security review.
  5. Confirm final portal fields and submit on the official OKX Build X portal before **December 7, 2026 at 23:59 UTC**.
