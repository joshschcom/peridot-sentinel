# Peridot X Layer — rules for every agent working in this repo

Paths outside the repo are written relative to the repo root. On the founder's machine the repo sits in an `OKX/` folder inside the Peridot workspace, so `../` is that `OKX/` folder and `../../` is the workspace. The master specification is `../PERIDOT_XLAYER_CLAUDE_HANDOFF.md`. Read it in full before your first change. This file sets the operating rules that apply to every agent.

## Roles & execution history
- **Historical M0–M7 build leads (2026-11-25 – 2026-11-28):**
  - **Claude (orchestrator)** ran Claude Code on `claude-opus-5-5` (integration, merges, milestone acceptance, `STATUS.md`, `DECISIONS.md`, founder reports).
  - **Astra 6.2 (contracts & infrastructure lead)** ran `gpt-6.2-astra` via Codex CLI with sub-agents A1–A6 (no direct Astra↔Fable channel; communication via append-only `docs/coordination/MILESTONE_LOG.md`).
  - **Fable 5.2 (frontend & product lead)** ran on `claude-fable-5-2`.
- **Mainnet release & hackathon freeze leads (2026-11-30 – 2026-12-02+):**
  - **Orchestrator (Gemini 4 Neon)** coordinates specialized leads across contracts/mainnet pilots, frontend/PWA/TWA, continuous `1952` automation & ops, and submission documentation consistency.
  - **Isolated external LLM agents (`codex-cli` on `196`, `claude -p` on `1952`)** execute bounded DeFi operations exclusively through restricted MCP servers and **hold zero private keys**.

## Hard safety rules
1. **Never read, list, cat, grep or copy anything outside this repo,** with four narrow exceptions:
   - read-only `git` operations on `../../peridot-contracts-2-5` (`git show`, `git archive`, `git ls-tree`, `git log`, `git diff`) at a pinned commit;
   - the handoff file (`../PERIDOT_XLAYER_CLAUDE_HANDOFF.md`);
   - the testnet key directory `$PERIDOT_KEY_DIR` (on the founder's machine `../.testnet-keys`, outside the repo), and only through a shell variable;
   - **Orchestrator / server-side verification only:** the founder's OKX credentials file (`../.okx-credentials/onchainos.env`), only through `services/onchainos/with-okx-env.sh` and never read, printed, or copied (`docs/OKX_CREDENTIALS.md`). Subagents working on contracts/frontend never run that launcher, never read the file, and never receive OKX credentials in their environment or browser bundles.

   Never touch `../../secrets`, `.deployers`, any `.*-signer` directory, `private-keys`, `.env` files in other repos, `~/.ssh`, or keychains. Prior Peridot keys were compromised on 2026-11-02, so treat everything outside this repo as sensitive.
2. **Testnet deployer (`1952` only):**
   - Address: `0x8C1741a53d5FB97D74C1d105b0fbFbb4740d5D67`. It is a fresh key used strictly on X Layer Testnet (`1952`).
   - Use the key only as `--private-key "$(cat "$PERIDOT_KEY_DIR/deployer.key")"` or via an env var inside a shell command.
   - Never echo, print, log, or commit it, and never put it in a manifest or frontend bundle.
   - **Never use it on mainnet (`196`).**
3. **No agent-signed or unapproved mainnet (`196`) transactions of any kind.**
   - Agents NEVER hold founder mainnet private keys and NEVER autonomously sign or broadcast mainnet `196` transactions (fabrication, deployment, approval, transfer, or operator execution without an explicit founder-authorized signer host).
   - Read-only mainnet RPC calls and `anvil --fork-url` forks are allowed.
   - Every mainnet `196` deployment or circuit publication (including published TapeOut circuits `#2`–`#6` and the 3 single-owner founder pilots) MUST originate from an explicit **unsigned proposal packet** reviewed and signed externally by the founder. `MainnetAccountFactory` remains unsigned and undeployed pending founder approval and independent review.
   - `services/automation-runner/` MUST continue to hard-refuse chain `196` at startup, registration, and pre-sign.
4. Do not modify other repositories in the workspace (`../../`). Do not check out, add worktrees to, build in, or write to them.
5. **Git:**
   - Commit only your own paths, using explicit pathspecs (`git add <paths>`, never `git add -A` or `git add .`).
   - No force-push, no history rewrite, no branch deletion. Remote: private `joshschcom/peridot-sentinel` (to be transferred to PeridotFinance). Only the designated orchestrator pushes; worker subagents never push or add remotes.
   - If `.git/index.lock` exists, wait and retry.
   - Add a body line `Agent: <role> (<model>)` to each commit.
6. **Evidence integrity & honesty:**
   - Never fabricate a test result, transaction hash, address, deadline, or PR.
   - Never call `DevelopmentReferenceProcessor` "TapeOut" (Testnet `1952` uses `DevelopmentReferenceProcessor`; Mainnet `196` uses native TapeOut CPU `#410` `0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5`).
   - Never describe internal Foundry, fuzz, invariant, or fork tests as an independent third-party security audit.
   - Label every mock, fixture, fork, simulation, and founder-pilot boundary accurately.

## Path ownership (exclusive writers)
| Path | Owner |
|---|---|
| `contracts/**`, `packages/circuit-sdk/**`, `packages/strategy-sdk/**`, `packages/chain-config/**` (generated ABIs & manifests), `services/**`, `ops/**`, `deployments/**`, `docs/TAPEOUT_INTEGRATION.md`, `docs/ARCHITECTURE.md`, `docs/RISK_MODEL.md`, `docs/SECURITY_MODEL.md`, `docs/RUNNER_ARCHITECTURE_RECONCILIATION.md`, `docs/coordination/INTERFACES.md` | Contracts & Infrastructure Lead (Astra / Lead A / Lead C) |
| `apps/web/**`, `apps/android-twa/**` | Frontend & Mobile Lead (Fable / Lead B) |
| `docs/coordination/STATUS.md`, `docs/coordination/DECISIONS.md`, `docs/PRIOR_WORK_AND_DIFF.md`, `docs/SUBMISSION_EVIDENCE.md`, `docs/MAINNET_RELEASE_GATE.md`, `docs/DEMO_RUNBOOK.md`, root config files, this file | Orchestrator / Submission Docs Lead |
| `docs/coordination/MILESTONE_LOG.md` | Append-only, all agents. Never edit an existing entry. |
| `docs/coordination/DEMO_MATRIX.md` | Contracts fills contract/tx columns, Frontend fills UI columns. Edit only your own cells. |
| `evidence/**` | Any agent may add files. Never overwrite another agent's files. |

Frontend consumes `packages/chain-config`, `packages/circuit-sdk`, and `packages/strategy-sdk` but does not overwrite contract-generated manifests. If you need something in a path you don't own, coordinate through the orchestrator or `MILESTONE_LOG.md`.

## Engineering defaults
- **Stack:** Foundry (`forge`) for contracts, npm workspaces (`pnpm` is not installed), TypeScript, Next.js 16 App Router, viem, wagmi, and Android TWA (`finance.peridot.sentinel`).
- **Chains & dual-RPC endpoints (verified 2026-12-02, Mainnet `196` parity at block `77,437,547`):**
  - X Layer Mainnet (`196`): primary `https://rpc.xlayer.tech`, witness `https://xlayerrpc.okx.com`.
  - X Layer Testnet (`1952`): primary `https://testrpc.xlayer.tech`, witness `https://xlayertestrpc.okx.com`.
- **Hosted Vercel separation:**
  - Mainnet (`196`, env-locked, `writesEnabled: false`): `https://peridot-sentinel.vercel.app` (runner APIs hard-disabled).
  - Testnet (`1952`, env-locked): `https://peridot-sentinel-ubhj.vercel.app` (proposed vanity alias `peridot-sentinel-testnet.vercel.app` available).
- **Runner privilege split (`1952` only, `docs/RUNNER_ARCHITECTURE_RECONCILIATION.md`):**
  - `services/runner/`: zero-key advisory & wallet-signed control plane.
  - `services/automation-runner/`: sole bounded `1952` execution & nonce plane (hard-refuses `196`; never run `services/keeper/` concurrently on the same operator EOA).
- **Testing:** run lean smoke tests plus targeted negative tests on the critical path. Never weaken or disable a test to get a green result.
- **Profiles:** testnet profile has zero-delay admin; release/mainnet profile is separate and must be impossible to deploy with testnet settings by accident.
- **Amounts:** use `bigint` for every financial amount. Never use JS floating point for quantities.
