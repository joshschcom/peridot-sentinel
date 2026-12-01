# Peridot Sentinel — Hosted Sentinel AI Evaluation & Architecture (P3)

**Status:** Post-Milestone Evaluation (No Paid Inference Service Enabled)  
**Date:** November 30, 2026  
**Scope:** Branded read-only & strategy-proposal assistant built strictly on existing portfolio + Sentinel Connect MCP infrastructure.

---

## 1. Objective & Hard Boundaries

Users should be able to interact with a branded **Sentinel AI** assistant inside the Peridot web app without installing a local CLI (`claude` / `codex`), while preserving strict non-custodial guarantees:

- **Phase 1 (Read-Only & Strategy-Proposal Assistant):** Explains live X Layer / Ethereum / Solana portfolio state, inspects active Sentinel grants and TapeOut CPU #410 policy bounds, quotes live OKX Onchain OS routes, and drafts typed, bounded transaction proposals (`proposalId` + human-readable preview) for **manual owner wallet signing**.
- **Zero Custodial Signing in Hosted Backend:** The hosted web backend NEVER holds user private keys, NEVER stores operator private keys, and NEVER submits on-chain transactions on a user's behalf.
- **Zero Paid Inference Without Approval:** No paid LLM API provider (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, etc.) is provisioned or billed without explicit founder budget approval and rate/spend ceilings.
- **Persistent Hosted Automation Deferred:** Always-on background agent loops, scheduled rebalancing, and autonomous keeper execution remain a separate post-hackathon milestone requiring dedicated KMS isolation, billing controls, and external security audit.

---

## 2. Minimal Architecture Over Existing Infrastructure

Sentinel already has every deterministic backend primitive required for a safe hosted assistant:

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Browser (apps/web) — Sentinel AI Drawer                                 │
│  • Shows read-only insights, policy checks, and unsigned proposals      │
│  • Owner approves & signs any action locally via OKX Wallet (EIP-1193)  │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ HTTPS (strict input validation + rate limit)
┌───────────────────────────────────▼─────────────────────────────────────┐
│ Vercel Server Route (/api/sentinel-ai) — Read-Only Orchestrator         │
│  • Zero private keys; read-only tool allowlist ONLY                     │
│  • Calls existing server-side routes / SDK helpers:                     │
│      1. /api/onchainos/portfolio  (X Layer, Ethereum, Solana read-only) │
│      2. /api/onchainos/quote      (indicative WOKB/USDC quote)          │
│      3. Mainnet/Testnet RPC reads (balances, grants, TapeOut CPU #410)  │
│      4. Deterministic eth_call simulator (returns unsigned proposal)    │
│  • Optional BYOK or approved hosted model gateway (strict token cap)    │
└─────────────────────────────────────────────────────────────────────────┘
```

### Key Design Properties

1. **Tool Allowlist (Strictly Read-Only + Proposal Drafting):**
   - `read_portfolio` — calls existing OKX Onchain OS server route (credentials stay server-only).
   - `read_sentinel_account` — reads balances, pinned adapters, TapeOut CPU #410 circuit verification, and active grants.
   - `quote_swap` / `preview_spark_vault` — fetches live OKX Onchain OS quote, Chainlink `executionQuote`, or Spark `spUSDC` ERC-4626 `previewDeposit` / `previewRedeem`.
   - `draft_proposal` — runs `eth_call` simulation against live chain state and returns a structured, unsigned EIP-1193 transaction payload + TapeOut slippage check for the user's browser wallet.
   - **Explicitly Excluded:** `execute_swap`, `deposit_to_vault`, `redeem_from_vault`, key access, or arbitrary calldata synthesis.

2. **Zero-Cost Deterministic Mode (Available Immediately With Zero Paid LLM API):**
   - Before enabling any paid inference backend, the UI can offer a **Guided Sentinel Assistant** backed by deterministic intent templates (`"Check my portfolio & policy status"`, `"Quote a bounded WOKB→USDC swap"`, `"Preview a Spark spUSDC deposit"`, `"Draft a 24h operator grant"`), producing identical verified read/simulation outputs and unsigned wallet proposals at **\$0 inference cost**.

3. **Hosted Inference Provider & Cost Options (Gated Behind Separate Founder Cost Proposal):**
   - **No paid inference service is enabled or authorized today.** Before activating natural-language hosted inference, founder approval is required on a specific provider, model tier, and hard monthly spend cap.
   - All options below reuse the exact same server-side `/api/sentinel-ai` read-only tool router (backed by existing OKX Onchain OS routes, RPC reads, and `@peridot/strategy-sdk` validators) with **zero custodial keys**:

| Option | Provider / Routing | Est. Cost per 1,000 Judge/User Sessions (~3k in / 600 out tokens) | Hard Spend Cap Control | Recommended Stage |
|---|---|---:|---|---|
| **Option 0 (Active Default)** | **Guided Deterministic Assistant** (no LLM API) | **\$0.00** | Zero billing risk | **Now (Pre-Freeze / Hackathon Default)** |
| **Option 1 (Lowest-Cost Hosted)** | **Vercel AI Gateway → Gemini 2.5 Flash / GPT-4.1-mini** | **~\$0.60 – \$2.50** | Native Vercel AI Gateway hard budget (`\$10/mo` cap) + per-IP rate limit + auto-fallback to Option 0 | **First Paid Pilot (if approved)** |
| **Option 2 (Higher-Reasoning Hosted)** | **Vercel AI Gateway → Claude Sonnet / GPT-5 class** | **~\$12.00 – \$25.00** | Native Vercel AI Gateway hard budget (`\$25/mo` cap) + strict per-session turn limit | **Post-Hackathon Pro Tier** |
| **Option 3 (User-Funded BYOK)** | **Bring Your Own API Key / Local MCP (`Sentinel Connect`)** | **\$0.00 to Peridot** | User's own CLI/key (already live via `services/mcp-mainnet` & `services/mcp-mainnet-vault`) | **Live Today (Mainnet Closed Pilot & Testnet)** |

   - **Recommended Implementation Path (Post-Spark & Aave):** Ship **Option 0** inside the web app first at **\$0 cost**, reusing existing portfolio reads, typed MCP read schemas, and `@peridot/strategy-sdk` proposal builders; only enable **Option 1** after founder approves a separate `\$10/month` hard-capped Vercel AI Gateway budget.

---

## 3. Security Controls Required Before Enabling Hosted Inference

1. **Prompt-Injection Containment:** Tool outputs (especially external token names/symbols and on-chain strings) are strictly schema-validated and never interpolated into executable calldata; calldata is always synthesized deterministically by the server's ABI encoder from validated numeric/enum parameters.
2. **No Secret Leakage:** `OKX_API_*` and any future LLM gateway key live strictly in server-side Vercel environment variables, verified by `hosted-checks.mjs` bundle hygiene checks.
3. **Clear User Attribution:** Every proposed transaction displays exact target contract, function signature, human-readable token amounts, slippage bps vs TapeOut CPU #410 limit, and requires an explicit user wallet signature.
4. **Honest Product Labeling:** Clearly labeled **"Read-Only & Proposal Assistant (Non-Custodial)"** — never marketed as an autonomous hosted trading bot.
