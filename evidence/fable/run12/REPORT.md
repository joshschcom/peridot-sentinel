# Sentinel frontend handoff

The local preview runs on the founder-approved `frontend/premium-redesign` worktree. The starting frontend commit was `fd4f48d`, its common ancestor with the release was `cc705e2`, and the reviewed Gemini release tip was `78d559b`. This delivery builds on Fable’s landing, Portfolio, page redesigns and in-progress planner. Gemini owns release integration.

## Review the implementation

| Area | Local preview | What to try |
| --- | --- | --- |
| Portfolio Builder | [Open Builder](http://127.0.0.1:3310/portfolio/create) | Choose assets, edit the allocation, configure strategies and management, save a draft, then inspect funding and activation. Saving a plan requires no signature. Eligible testnet actions open the existing gated transaction flow. |
| Agent permissions | [Open agent permissions](http://127.0.0.1:3310/strategies/agent) | Compare read-only, approval and bounded access. Inspect the independent account controls, spending caps and revocations. Mainnet permission settings are a preview. |
| Mainnet venues | [Trade](http://127.0.0.1:3310/trade?env=mainnet) · [Earn](http://127.0.0.1:3310/markets?env=mainnet) · [Borrow](http://127.0.0.1:3310/markets?view=borrow&env=mainnet) | Select **Read from chain** to replace the labelled historical snapshot with a block-tagged public read. The page reports RPC or identity failures. |
| Product documentation | [Open docs](http://127.0.0.1:3310/docs) | Search the 13 topics, browse on mobile and follow contextual help from product screens. |

The landing and Portfolio provide the type, spacing, navigation and artwork conventions used in this pass. The shared artwork component reserves the image area and selects existing theme-specific AVIF, WebP, PNG or fallback SVG files. The supplied artwork references provide creative direction. Production 3D assets await original or licensed files.

## Financial verification

| Chain 196 read | Result at block 77,348,918 |
| --- | --- |
| Uniswap V3 QuoterV2, exact input of 1 WOKB | 87.631477 USDC |
| Spark spUSDC, preview deposit of 1 USDC | 0.993004 spUSDC |
| Aave V3, USDC virtual underlying balance | 3,036,715.534279 USDC |

The frontend reader checked the chain, runtime hashes and contract identities against repository evidence. The Uniswap page links the founder pilot swap. Gemini verified the Spark pilot contracts on both release RPCs. An independent public receipt lookup confirmed the adapter deployment at block 77,348,702. Public writes remain disabled. Aave supply and withdrawal await a verified Sentinel adapter. [Spark deployment receipt](https://www.okx.com/web3/explorer/xlayer/tx/0x8c381210f2e9f3b11dc53888a0ccdeb67b0908c48ad39ae0ceb08d65a05f5db7)

## Browser and build verification

- All 174 frontend tests, 23 strategy SDK tests, TypeScript and the design-token check passed. The production webpack build generated 31 static pages. The default cold Turbopack build encountered a sandbox restriction on its worker port. Webpack reported optional wallet connector dependency warnings.
- WebKit exercised the seven-step journey, management branches, grant controls and funding gates. Coverage included invalid over-allocation, normalization, Back, saving and restoring a local draft, and discard confirmation. The rendered product review covered twelve route and environment combinations at desktop and mobile widths. All 24 views had a heading, zero horizontal overflow and no application-error screen.
- Browser interaction checks used the actual local production build with external requests blocked. The live RPC checks above ran separately. The localhost preview responded over HTTP. This pass did not sign a wallet transaction or run the hosted release suite. The previous private-fork strategy gate is recorded at the frontend baseline commit.
- The production Turbopack bundle scan during implementation found zero unexplained 32-byte values and zero OKX credential names in browser chunks. A separate negative check detected an injected credential-name marker. This scan predates the final Spark deployment link.

## Visual evidence

The Builder gallery covers each of its seven steps at 360, 390, 768 and 1440 pixels in light and dark. Populated examples use a hypothetical planning budget. The fresh Builder images show the empty state. Venue screenshots retain their displayed snapshot and block labels.

[Fresh Builder](shots/builder-fresh-light-1440.jpg) · [Asset allocation](shots/builder-step1-light-1440.jpg) · [Mobile strategy selection](shots/builder-step2-dark-390.jpg) · [Review](shots/builder-step5-light-1440.jpg) · [Agent permissions](shots/agent-light-1440.jpg) · [Mobile documentation search](shots/docs-search-light-390.jpg) · [Mainnet Earn](shots/earn-mainnet-1440.jpg) · [Complete gallery](shots)
