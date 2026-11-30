# Sentinel Connect Mainnet MCP (`services/mcp-mainnet`)

Narrowly scoped MCP server for the founder-owned **X Layer Mainnet (196)** bounded swap pilot (`MainnetSentinelAccount` + `SinglePoolSwapAdapter` + `NativeExecutionPolicy` pinned to TapeOut CPU #410).

## Fail-Closed Safety Model
- Reads `packages/chain-config/expansion/deployments/mainnet-pilot-196.json` and `packages/chain-config/expansion/tapeout-196.json`.
- **Fails closed** if any pilot contract address or published `EXECUTION` circuit ID is `null`, unless explicitly launched in loopback fork rehearsal mode (`--fork-rpc=http://127.0.0.1:<port>` + `--manifest=<fork-manifest.json>`).
- **Restricted operator key ONLY (`MAINNET_OPERATOR_KEY`)**: refuses if derived operator equals `MainnetSentinelAccount.owner()`.
- **Execution opt-in required**: `mainnet_execute_swap` fails closed unless `MAINNET_MCP_EXECUTE=1` is set in the isolated server environment. Mined unauthorized rejections additionally require `MAINNET_MCP_ALLOW_MINED_REJECTION=1`.
- **Zero credential exposure**: `host.mjs` spawns the LLM CLI with ONLY Claude auth + a one-use local Unix socket (`bridge.mjs`). `MAINNET_OPERATOR_KEY` and optional `OKX_API_*` keys never enter the LLM process.
- **OKX Quotes**: Uses local server-side OKX credentials when present (e.g. via `services/onchainos/with-okx-env.sh`), otherwise falls back to the public read-only Vercel route `https://peridot-sentinel.vercel.app/api/onchainos/quote`.

## Exposed Tools (7)
| Tool | Inputs | Purpose |
|---|---|---|
| `mainnet_read_account` | `{}` | Account WOKB/USDC balances, owner, pinned adapter, NativeExecutionPolicy, TapeOut CPU #410 circuit ID + `checkRuntime()`, allowances, epoch. |
| `mainnet_read_grant` | `{ operator?, tokenIn? }` | Active operator grant (`maxPerCallRaw`, `remainingRaw`, `expiry`, `epoch`). |
| `mainnet_okx_quote` | `{ from, amountInRaw }` | Informational X Layer 196 WOKB/USDC quote via local OKX or read-only Vercel route. |
| `mainnet_simulate_swap` | `{ tokenIn, amountInRaw, minOutRaw, deadlineSeconds? }` | `eth_call` simulation + Chainlink `executionQuote` + 100 bps policy slippage check; saves local `proposalId`. |
| `mainnet_execute_swap` | `{ proposalId }` | Signs and submits one previously simulated bounded swap (operator key only, `value=0`, `MAINNET_MCP_EXECUTE=1`). |
| `mainnet_receipt` | `{ proposalId?, txHash? }` | Canonical receipt, `SwapSettled` event (or decoded revert), before/after balances, remaining grant, zero allowances. |
| `mainnet_test_unauthorized` | `{ scenario, execute? }` | Scoped negative test (`excess-budget`, `policy-slippage`, `owner-withdraw`) proving on-chain rejection & unchanged state. |

## Tests
```sh
# Fast unit tests (fail-closed manifests, validators, OKX sanitization, host isolation)
node --test services/mcp-mainnet/test/unit.test.mjs

# Full 8-step local Anvil fork E2E test against real X Layer 196 state (zero mainnet txs!)
node --test services/mcp-mainnet/test/fork-e2e.test.mjs
```

## Running a Live Mainnet Session (Founder Only, Post-Deployment)
After `mainnet-pilot-196.json` and `tapeout-196.json` are populated with deployed addresses and the published CPU #410 `EXECUTION` circuit ID:
```sh
MAINNET_OPERATOR_KEY="$(cat "$PERIDOT_KEY_DIR/mainnet-operator.key")" \
MAINNET_MCP_EXECUTE=1 \
  node services/mcp-mainnet/host.mjs
```
