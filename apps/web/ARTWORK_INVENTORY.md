# Peridot Sentinel artwork inventory

The release uses 19 founder-approved studio renders. Each is a 960 × 800 RGBA WebP with a transparent background. Fourteen separate renders identify the fourteen Discover families. Seven of the eight foundation subjects have a matching studio render. The cross-network funding globe retains its dedicated light and dark illustrations. Landing and Portfolio introduction keep their established composition and six-by-five artwork frames.

## Shipped assets and future replacements

The approved files retain their published URLs under `apps/web/public/art/candidates/<basename>.webp`. The directory name dates from creative review. The browser composites each approved image on the current light or dark surface. Every published basename appears in the tables below.

For an independently lit replacement, deliver a **2400 × 2000 RGBA PNG master** and **1920 × 1600 alpha WebPs** for light and dark, ideally below 220 KB per web file. Keep the object and contact shadow inside the central 80% of the **6:5 landscape** frame. Deliver each pair to `apps/web/public/art/<key>-light.webp` and `apps/web/public/art/<key>-dark.webp`, substituting the exact key listed below. Keep editable masters outside the web bundle.

The shared component at `apps/web/src/components/art/art.tsx` first resolves an installed theme-specific AVIF, WebP or PNG, in that order. Next it checks the approved transparent WebP assigned to the slot. Foundation slots also support their original theme-specific SVG. A slot without an available file renders its own typeset subject inside the same frame.

## Discover strategy families

Every family appears in the Discover grid and on its own `/discover/<key>` detail route. Reusing the same object on a card and its detail identifies the same strategy. Eight current products and six upcoming products have distinct approved images. Product surfaces that use the same underlying financial concept are identified in the next table.

| Family and final file key | Approved WebP basename | Typeset fallback |
| --- | --- | --- |
| Everyday Savings · `everyday-savings` | `savings` | Reserve |
| Passive Income · `passive-income` | `lending` | Income |
| Balanced Portfolio · `balanced-portfolio` | `portfolio` | Balance |
| Stay Balanced · `stay-balanced` | `automation` | Rebalance |
| Sentinel Signals · `alpha-hunter` | `alpha` | Research |
| Debt Protection · `debt-protection` | `protection` | Debt cover |
| Smart Yield · `smart-yield` | `yield` | Yield |
| Custom Strategy · `custom-strategy` | `studio` | Your rules |
| Monthly Investor · `monthly-investor` | `monthly-investor` | Monthly |
| Auto-Compound · `auto-compound` | `auto-compound` | Reinvest |
| Take Profit · `take-profit` | `take-profit` | Trim gains |
| Market Protection · `market-protection` | `market-protection` | Risk limits |
| Liquidity Income · `liquidity-income` | `liquidity-income` | Liquidity |
| Leveraged Growth · `leveraged-growth` | `leveraged-growth` | Leverage |

The six upcoming motifs, in table order, are a desk calendar, ascending metal coil, stop collar on a measuring post, glass orb beneath a metal arch, paired glass reservoirs, and a counterweighted lever. The published status labels still come from the catalogue. Docs and Evidence use intentional type treatments. The cross-network globe is the remaining illustrated foundation subject.

## Product placements and reuse

| Final product file key | Approved WebP / direction | Placements |
| --- | --- | --- |
| `product-portfolio` | `portfolio` · orbital glass disc | Builder asset-selection empty preview, Hold choice, manual-management choice and preview, review summary artwork. Also identifies the Balanced Portfolio family. |
| `product-automation` | `automation` · intersecting metal rings | Builder automation preferences, deterministic management choice and preview, testnet Strategies empty-state art. Also identifies Stay Balanced. |
| `product-alpha` | `alpha` · optical lens | Builder Sentinel Signals and the Sentinel Signals family. |
| `product-protection` | `protection` · machined shield | Builder protection preferences and Studio circuit tile. Also identifies Debt Protection. |
| `product-savings` | `savings` · stacked glass and metal discs | Earn Spark Savings, Builder vault choice and Studio vault tile. Also identifies Everyday Savings. |
| `product-lending` | `lending` · counterbalanced beam | Earn Aave V3, testnet Earn heading, Builder lending choice and Studio market tile. Also identifies Passive Income. |
| `product-trading` | `trading` · twisted metal ribbon | Mainnet Trade, within the expandable Uniswap V3 pool reference. The primary amount and quote controls stay clear. |
| `product-studio` | `studio` · glass and metal architectural frame | Studio strategy tile, strategy workshop and Builder custom-strategy choice. Also identifies Custom Strategy. |
| `product-connect` | `connect` · two interlocking links | Sentinel Connect, Builder external-AI choice and preview, connected-wallet funding choice. |
| `product-intelligence` | `intelligence` · concentric optical assembly | Agent settings, Builder hosted AI choice and preview. |
| `product-banking` | `banking` · brushed card with a glass support | Builder bank funding option. Capability text identifies availability independently of the picture. |
| `product-activation` | `activation` · orbital assembly surrounding a core | Builder step 7 activation review, next to the readiness checklist. |
| `product-yield` | `yield` · paired glass prisms on a balance | Available for future yield-specific product placement. Smart Yield uses this render through its family key. |
| `product-docs` | Type treatment “Guide” | Desktop Docs index heading. Individual documentation pages remain text-led. Commission an original glass folio with a single machined edge. |
| `product-evidence` | Type treatment “Receipts” | Desktop Evidence heading. Commission an orderly stack of thin archival plates on a dark glass support. |

Amber, green and red interface states come from the application's status system. A sculpture does not communicate a confirmed transaction, a guaranteed yield or a verified publication.

## Founder-approved foundation

The four landing features use four different approved renders. The existing section order, alternating image placement, hero phone and labelled example portfolio remain intact. Each foundation slot retains its original Fable-authored, 960 × 800 light and dark illustrations in `apps/web/public/art/<key>-{light,dark}.svg`.

| Foundation key | Release artwork | Placements |
| --- | --- | --- |
| `automation` | `automation.webp` · orbital rings | Landing automation feature and Portfolio introduction’s Automate tile. |
| `strategies` | `portfolio.webp` · orbital allocation disc | Landing Discover feature, Portfolio introduction’s Invest tile and generic published strategy artwork. |
| `protection` | `protection.webp` · shield | Landing control feature, Portfolio introduction’s Protect tile and published debt-protection details. |
| `liquidity` | `trading.webp` · ribbon | Published trading and legacy restricted-swap details. |
| `vaults` | `savings.webp` · stacked discs | Retained foundation slot. Current savings surfaces use their product slot. |
| `studio` | `studio.webp` · glass structure | Landing creation feature. Product and workshop surfaces use their own slots. |
| `connect` | `connect.webp` · linked forms | Retained foundation slot. Connection and management surfaces use product slots. |
| `multichain` | `multichain-light.svg` and `multichain-dark.svg` · globe | Retired from Builder funding. A future dedicated global-network render uses `multichain-light.webp` and `multichain-dark.webp` in the dimensions specified above. |

## Interface graphics and excluded references

- The landing hero phone and its example Portfolio screen are rendered as HTML and CSS. Their visible balances and allocation bar remain part of the labelled example.
- The Portfolio introduction uses a labelled illustrative allocation ring. The Builder uses the shared `AllocationDonut` for current plan weights and unallocated reserve. Weight bars, automation summaries, funding previews, policy diagrams and the activation timeline remain UI generated from their corresponding state.
- Borrow keeps the collateral, debt and risk preview as UI. Trade puts its optional sculpture inside the expandable pool reference. Neither page masks a quote or risk figure with an illustration.
- Navigation marks, status icons, help triggers, token glyphs, chips and disclosure chevrons are interface symbols. The wallet chooser can display wallet-announced data-URI icons. These are separate from commissioned sculpture artwork.
- The installed PWA uses `apps/web/public/icons/sentinel-192.png`, `sentinel-512.png` and `sentinel-maskable-512.png`. These square identity assets keep their own dimensions and maskable safe area.
- The reference-board HTML and URL files in the founder's handoff provide visual direction only. Use original geometry, neutral studio lighting and materials appropriate to the named subject. Final commission and publication approval belong to the founder and creative lead.
