# Aave and Spark market measurements

Start the public read-only MCP with `node services/mcp-alpha/server.mjs`. Its three venue tools use a public X Layer 196 RPC and check the pinned contract identities. A failed read or identity mismatch returns unavailable.

`compare_lending_opportunities({})` returns the Aave V3 USDC reserve quote at the reported block. The `supplyAprPct` and `borrowAprPct` fields are exact decimal percentage strings derived from `liquidityRateRay` and `variableBorrowRateRay`. The two existing numeric APY fields now apply Aave’s per-second compounding convention to the quoted APR and round to four decimal places. They assume the rate stays constant for a 365-day year. A result beyond the numerical display range returns null. Neither field measures realized earnings. [Aave rate conversion](https://github.com/aave/protocol-subgraphs/blob/main/README.md)

`compare_vault_opportunities({})` returns Spark's share conversion and liquidity at one block. Its `observedApyPct` is null. A single conversion provides no trailing return history.

`analyze_portfolio_opportunities({capitalUsdc})` models the time required for Aave simple interest at the quoted supply APR to cover estimated round-trip gas. The estimate assumes constant capital, rate and gas costs, and USDC at USD parity. The one-year compound APY is displayed separately. A zero supply rate leaves the break-even time unavailable.

The venue reads have one product per category. Refer to the discovery guide for token research, entitlement gates and offline allocation checks. [Discovery guide](../onchainos/DISCOVERY.md)
