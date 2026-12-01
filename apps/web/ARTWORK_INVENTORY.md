# Peridot Sentinel artwork inventory

The founder-approved landing page and Portfolio introduction retain their established compositions. The shared server component at `apps/web/src/components/art/art.tsx` now resolves each consumer strategy and product independently. The 19 studio candidates are original review assets, pending founder approval. All 19 were inspected as 960 × 800 RGBA WebP files. Fourteen different candidates now serve the fourteen current and upcoming family pages. The existing eight SVG subjects remain available. No third-party reference photograph or commercial stock render is included in the application.

## Production delivery

All subject keys in the tables below have a stable **6:5 landscape** frame. Deliver the master as a **2400 × 2000 RGBA PNG**, with the object and contact shadow inside the central 80%. Deliver production light and dark **1920 × 1600 alpha WebP** files, ideally below 220 KB per file. Use the same geometry, camera and crop for both, with lighting appropriate to each canvas. An AVIF or PNG at the same basename is also accepted.

For **each exact key** below, the two production destinations are `apps/web/public/art/<key>-light.webp` and `apps/web/public/art/<key>-dark.webp`. Store the editable master outside the web bundle. For example, the Aave product key resolves to `apps/web/public/art/product-lending-light.webp` and `apps/web/public/art/product-lending-dark.webp`.

The resolver checks a theme's dedicated AVIF, WebP and PNG in that order. Product and family slots then look for their named transparent WebP at `apps/web/public/art/candidates/<candidate>.webp`. The current candidates are 960 × 800 RGBA display files. The browser composites each single source on the active theme's tile. A slot awaiting an image renders its own typeset subject within the same frame. Foundation slots retain their original per-theme SVG fallback. A missing slot never requests a nonexistent file.

## Discover strategy families

Every family appears in the Discover grid and on its own `/discover/<key>` detail route. Reusing the same object on a card and its detail identifies the same strategy. Eight current products and six upcoming products have different primary candidates. Product surfaces that use the same underlying financial concept are identified in the next table.

| Family and final file key | Candidate basename | Treatment while awaiting a render |
| --- | --- | --- |
| Everyday Savings · `everyday-savings` | `savings` | Reserve |
| Passive Income · `passive-income` | `lending` | Income |
| Balanced Portfolio · `balanced-portfolio` | `portfolio` | Balance |
| Stay Balanced · `stay-balanced` | `automation` | Rebalance |
| Alpha Hunter · `alpha-hunter` | `alpha` | Research |
| Debt Protection · `debt-protection` | `protection` | Debt cover |
| Smart Yield · `smart-yield` | `yield` | Yield |
| Custom Strategy · `custom-strategy` | `studio` | Your rules |
| Monthly Investor · `monthly-investor` | `monthly-investor` | Monthly |
| Auto-Compound · `auto-compound` | `auto-compound` | Reinvest |
| Take Profit · `take-profit` | `take-profit` | Trim gains |
| Market Protection · `market-protection` | `market-protection` | Risk limits |
| Liquidity Income · `liquidity-income` | `liquidity-income` | Liquidity |
| Leveraged Growth · `leveraged-growth` | `leveraged-growth` | Leverage |

The six upcoming candidate motifs, in table order, are a desk calendar, ascending metal coil, stop collar on a measuring post, glass orb beneath a metal arch, paired glass reservoirs, and a counterweighted lever. The published status labels still come from the catalogue. The currently missing product-specific originals are `product-docs` and `product-evidence`. The higher-resolution approved delivery pairs remain outstanding for all slots, including the 19 review images.

## Product placements and reuse

| Final product file key | Candidate / direction | Placements |
| --- | --- | --- |
| `product-portfolio` | `portfolio` · orbital glass disc | Builder asset-selection empty preview, Hold choice, manual-management choice and preview, review summary artwork. Also identifies the Balanced Portfolio family. |
| `product-automation` | `automation` · intersecting metal rings | Builder automation preferences, deterministic management choice and preview, testnet Strategies empty-state art. Also identifies Stay Balanced. |
| `product-alpha` | `alpha` · optical lens | Builder Alpha Hunting and the Alpha Hunter family. |
| `product-protection` | `protection` · machined shield | Builder protection preferences and Studio circuit tile. Also identifies Debt Protection. |
| `product-savings` | `savings` · stacked glass and metal discs | Earn Spark Savings, Builder vault choice and Studio vault tile. Also identifies Everyday Savings. |
| `product-lending` | `lending` · counterbalanced beam | Earn Aave V3, testnet Earn heading, Builder lending choice and Studio market tile. Also identifies Passive Income. |
| `product-trading` | `trading` · twisted metal ribbon | Mainnet Trade, within the expandable Uniswap V3 pool reference. The primary amount and quote controls stay clear. |
| `product-studio` | `studio` · glass and metal architectural frame | Studio strategy tile, strategy workshop and Builder custom-strategy choice. Also identifies Custom Strategy. |
| `product-connect` | `connect` · two interlocking links | Sentinel Connect, Builder external-AI choice and preview, connected-wallet funding choice. |
| `product-intelligence` | `intelligence` · concentric optical assembly | Agent settings, Builder hosted AI choice and preview. |
| `product-banking` | `banking` · brushed card with a glass support | Builder bank funding option. Capability text identifies availability independently of the picture. |
| `product-activation` | `activation` · orbital assembly surrounding a core | Builder step 7 activation review, next to the readiness checklist. |
| `product-yield` | `yield` · paired glass prisms on a balance | Available for future yield-specific product placement. Smart Yield uses the same candidate through its family key. |
| `product-docs` | Type treatment “Guide” | Desktop Docs index heading. Individual documentation pages remain text-led. Commission an original glass folio with a single machined edge. |
| `product-evidence` | Type treatment “Receipts” | Desktop Evidence heading. Commission an orderly stack of thin archival plates on a dark glass support. |

Amber, green and red interface states come from the application's status system. A sculpture does not communicate a confirmed transaction, a guaranteed yield or a verified publication.

## Founder-approved foundation

These existing pairs are original Fable-authored SVG illustrations, generated from primitives by `apps/web/scripts/build-art.mjs`. They are 960 × 800, with independently tuned light and dark shading. Each pair lives under `apps/web/public/art/<key>-{light,dark}.svg`. The eight high-resolution PNG masters and approved production WebP pairs specified above are still outstanding. Preserve the existing geometry and placement when substituting approved renders.

| Foundation key | Existing motif | Current reuse |
| --- | --- | --- |
| `automation` | Interlocking orbital rings | Landing automation feature and Portfolio introduction's Automate tile. |
| `strategies` | Modular blocks | Landing Discover feature, Portfolio introduction's Invest tile and generic published-strategy artwork. |
| `protection` | Metal shield | Landing control feature, Portfolio introduction's Protect tile and published or legacy debt-protection details. |
| `liquidity` | Flowing ribbon | Published trading and legacy restricted-swap strategy details. |
| `vaults` | Stacked discs | Retained foundation pair. Current product savings surfaces use their dedicated slot. |
| `studio` | Modular structure | Landing creation feature. Product and workshop surfaces use their dedicated slot. |
| `connect` | Linked objects | Retained foundation pair. Connect and management now have dedicated product placements. |
| `multichain` | Glass globe with orbit lines | Builder crypto-transfer funding choice. The original reference brief calls this subject “Global”. |

## Interface graphics and excluded references

- The landing hero phone and its example Portfolio screen are rendered as HTML and CSS. Their visible balances and allocation bar remain part of the labelled example.
- The Portfolio introduction uses a labelled illustrative allocation ring. The Builder uses the shared `AllocationDonut` for current plan weights and unallocated reserve. Weight bars, automation summaries, funding previews, policy diagrams and the activation timeline remain UI generated from their corresponding state.
- Borrow keeps the collateral, debt and risk preview as UI. Trade puts its optional sculpture inside the expandable pool reference. Neither page masks a quote or risk figure with an illustration.
- Navigation marks, status icons, help triggers, token glyphs, chips and disclosure chevrons are interface symbols. The wallet chooser can display wallet-announced data-URI icons. These are separate from commissioned sculpture artwork.
- The installed PWA uses `apps/web/public/icons/sentinel-192.png`, `sentinel-512.png` and `sentinel-maskable-512.png`. These square identity assets keep their own dimensions and maskable safe area.
- The reference-board HTML and URL files in the founder's handoff provide visual direction only. Use original geometry, neutral studio lighting and materials appropriate to the named subject. Final commission and publication approval belong to the founder and creative lead.
