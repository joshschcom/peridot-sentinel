# Run 10: premium redesign, milestone 1

Author: Fable 5.2 (claude-fable-5-2), 2026-11-30. Branch `frontend/premium-redesign`, based on `f377e76`. Not pushed, not deployed.

To review locally: `npm run build -w @peridot/web`, then `cd apps/web && npx next start -p 3310`, and open `http://127.0.0.1:3310`. I stopped my own server before finishing.

## Summary

- The shell, the landing page, the Portfolio overview and Trade are redesigned. Strategies, Discover, Studio and Connect are untouched apart from the new shell and one moved table.
- Two new routes hold the moved technical content: `/evidence` and `/docs`.
- Eight original art objects exist in light and dark under `apps/web/public/art/`. Four are used on the landing page. `ART_BRIEF.md` describes the external renders that would replace them.
- Unit tests, typecheck, token check, build and `hosted-checks.mjs` pass. I did not run the fork gates. I edited `chain-checks.mjs` without being able to run it.
- No protected logic changed. One logic request for Gemini is at the end.

Visible words in `<main>` at 1440 px, no wallet (`logs/word-counts.json`):

| Page | Deployed `main` | This branch | Change |
|---|---|---|---|
| `/` | 1,504 | 284 | −81% |
| `/portfolio` | 371 | 163 | −56% |
| `/trade` | 962 | 267 | −72% |

The deployed app is `main`, which predates Gemini's selector and judge section. Against `f377e76` the landing page reduction is larger.

## Before and after

All paths are under `evidence/fable/run10/`.

- **Before:** `before/hosted-*` is the deployed `main`; `before/local-*` is a local build of `f377e76`.
- **After:** `after/local-*`. Every after shot also has a first-screen crop ending in `-fold.png`.

| Surface | Before | After |
|---|---|---|
| Landing, desktop light | `before/local-landing-1440-light.png` | `after/local-landing-1440-light.png` |
| Landing, desktop dark | `before/local-landing-1440-dark.png` | `after/local-landing-1440-dark.png` |
| Landing, mobile light | `before/local-landing-390-light.png` | `after/local-landing-390-light.png` |
| Landing, mobile dark | `before/local-landing-390-dark.png` | `after/local-landing-390-dark.png` |
| Portfolio, fresh user, desktop light | `before/local-portfolio-1440-light.png` | `after/local-portfolio-1440-light.png` |
| Portfolio, fresh user, desktop dark | `before/local-portfolio-1440-dark.png` | `after/local-portfolio-1440-dark.png` |
| Portfolio, fresh user, mobile light | `before/local-portfolio-390-light.png` | `after/local-portfolio-390-light.png` |
| Portfolio, fresh user, mobile dark | `before/local-portfolio-390-dark.png` | `after/local-portfolio-390-dark.png` |
| Portfolio, connected demo owner, desktop light | `before/local-portfolio-connected-1440-light.png` | `after/local-portfolio-connected-1440-light.png` |
| Portfolio, connected demo owner, mobile dark | `before/local-portfolio-connected-390-dark.png` | `after/local-portfolio-connected-390-dark.png` |
| Portfolio, mainnet, desktop light | `before/local-portfolio-mainnet-1440-light.png` | `after/local-portfolio-mainnet-1440-light.png` |
| Trade, desktop light | `before/local-trade-1440-light.png` | `after/local-trade-1440-light.png` |
| Trade, desktop dark | `before/local-trade-1440-dark.png` | `after/local-trade-1440-dark.png` |
| Trade, mobile light | `before/local-trade-390-light.png` | `after/local-trade-390-light.png` |
| Trade, mobile dark | `before/local-trade-390-dark.png` | `after/local-trade-390-dark.png` |
| Trade, mainnet, desktop dark | `before/local-trade-mainnet-1440-dark.png` | `after/local-trade-mainnet-1440-dark.png` |
| Trade, testnet RPC unreachable | `before/local-trade-rpc-down-1440-light.png` | `after/local-trade-rpc-down-1440-light.png` |
| Portfolio, testnet RPC unreachable | `before/local-portfolio-rpc-down-1440-light.png` | `after/local-portfolio-rpc-down-1440-light.png` |
| Shell (top bar, More, tab bar) | any `before/local-strategies-*` | any `after/local-strategies-*` or `after/local-discover-*` |

Coverage of both sets:

- The landing page, Portfolio and Trade at 1440, 768, 390 and 360 px, light and dark.
- Strategies, Discover, Studio, Connect, Activity, Markets and Circuits at 1440 and 390 px, light and dark. The after set adds Evidence and Docs.
- States (local sets only): fresh user without a wallet, connected demo owner (watch-only test wallet with a public address), testnet, mainnet, testnet RPC unreachable.
- Interaction shots (after only): the More menu open on desktop (`after/local-shell-more-menu-1440-*.png`), the More sheet on phones (`after/local-shell-more-sheet-390-*.png`), the Trade details row open (`after/local-trade-details-*.png`), an account's details open (`after/local-portfolio-account-details-1440-light.png`), and the manual dark theme on a light system (`after/local-landing-manual-dark-on-light-system-1440.png`).
- Not covered: expired permissions and a failed financial transaction. Both need a signing wallet on a fork.

The before set shows one existing defect: the landing page overflowed horizontally at 768 px (160 px on `f377e76`, 76 px on the deployed app). The after set has no overflow at any width.

## Files

### Created

| File | What it is |
|---|---|
| `apps/web/src/app/(app)/evidence/page.tsx` | Route `/evidence` |
| `apps/web/src/app/(app)/docs/page.tsx` | Route `/docs` |
| `apps/web/src/components/pages/evidence.tsx` | Evidence page: judge guide, status list, swap records, mainnet pilot card, limits |
| `apps/web/src/components/pages/evidence-swap.tsx` | Hides the testnet swap records in the Mainnet view |
| `apps/web/src/components/pages/v2-evidence.tsx` | The v2 deployment check card, demo account card and receipts, moved out of `trade.tsx` unchanged |
| `apps/web/src/components/pages/docs.tsx` | Docs page: authorisation, accounts, your own AI, references |
| `apps/web/src/components/pages/strategy-budgets.tsx` | The per-grant budget table, moved from Portfolio to Strategies |
| `apps/web/src/components/art/art.tsx` | The one art component. It picks AVIF, WebP, PNG or SVG by what is on disk |
| `apps/web/public/art/*.svg` | 16 files: `automation`, `strategies`, `protection`, `liquidity`, `vaults`, `studio`, `connect`, `multichain`, each `-light` and `-dark` |
| `apps/web/scripts/build-art.mjs` | Generates the 16 SVGs |
| `apps/web/scripts/art-preview.mjs` | Contact sheet of the art, for review |
| `apps/web/scripts/r10-shots.mjs` | Before and after screenshots |
| `apps/web/scripts/r10-words.mjs` | Word counts |
| `apps/web/scripts/r10-dryrun.mjs` | Dry run of the edited `chain-checks.mjs` DOM reads against a running build |
| `evidence/fable/run10/**` | This report, `ART_BRIEF.md`, screenshots, logs, hosted-check output |

### Modified

| File | Change |
|---|---|
| `apps/web/src/app/globals.css` | Tokens, type scale, layout and theme-art helpers |
| `apps/web/src/app/page.tsx` | New landing page. Its mainnet status line is derived from `mainnetStatusSummary`, so it follows the committed OKX switches |
| `apps/web/src/components/landing/hero-preview.tsx` | Rewritten as a phone mockup. The component name `HeroPreview` is kept |
| `apps/web/src/components/shell/app-shell.tsx` | Top bar, More menu, tab bar, app footer. The exports `AppShell`, `SubNav` and `NAV_GROUPS` are kept |
| `apps/web/src/components/shell/environment-switcher.tsx` | New optional `labels` prop for short names in the top bar. Behaviour unchanged |
| `apps/web/src/components/shell/wallet-button.tsx` | New optional `prominent` prop for the Portfolio welcome. Behaviour unchanged |
| `apps/web/src/components/ui/icons.tsx` | Three icons added. The Peridot mark is monochrome |
| `apps/web/src/components/domain/mainnet-pilot.tsx` | Added `MainnetPilotNotice`, a compact form of the same disclosure. The disclosure strings moved into one constant and the text is identical |
| `apps/web/src/components/pages/trade.tsx` | Swap widget. `MainnetTrade`, `LocalTrade` and `TestnetTrade` rebuilt |
| `apps/web/src/components/pages/okx-quote.tsx` | Restyled, with a new `variant` prop. Request, texts and data attributes unchanged |
| `apps/web/src/components/pages/sentinel-overview.tsx` | Portfolio overview rebuilt. `WithdrawSheet` and `CreateAccounts` logic unchanged |
| `apps/web/src/components/pages/portfolio.tsx` | Positions table unboxed. Rows and scope text unchanged |
| `apps/web/src/components/pages/strategy-active.tsx` | Compact mode drops the eyebrow, the description and the block ranges |
| `apps/web/src/components/pages/strategies.tsx` | Renders the moved budget table after the active strategies |
| `apps/web/src/lib/brand.ts` | `headline` and `supporting` set to the spec §7 copy |
| `apps/web/scripts/hosted-checks.mjs`, `apps/web/scripts/chain-checks.mjs` | Locators, listed below |
| `docs/coordination/MILESTONE_LOG.md` | One appended entry |

### Deleted

No file was deleted. Components removed from inside files:

- `Budgets`: moved to `strategy-budgets.tsx`.
- `HowItWorks`: text moved to `/docs`.
- `JudgeQuickStart`, `StatusList`, `LimitList`, `Flow`, `Step`: moved to Evidence and Docs.
- `Pillar`, `Benefit`: dropped as duplicated copy.
- `VenueQuote`: became the widget.
- The side-rail components (`RailItem`, `RailNav`, `NavGroups`): replaced by the top bar.

## Design system

Colours live only in `globals.css`. `npm run check:tokens` still forbids hex colours, gradients, shadows and default palette classes in `src/`.

| Group | Tokens (light / dark) |
|---|---|
| Surfaces | `bg` `#ffffff` / `#0a0a0a`, `subtle` `#f6f6f6` / `#111111`, `surface` `#ffffff` / `#141414`, `raised` `#f1f1f1` / `#1c1c1c` |
| Lines | `line` `#ebebeb` / `#222222`, `line-strong` `#d2d2d2` / `#3a3a3a` |
| Text | `fg` `#0a0a0a` / `#fafafa`, `muted` `#5a5a5a` / `#a6a6a6`, `faint` `#707070` / `#8a8a8a` |
| State | `success`, `danger`, `warning` and their soft backgrounds, unchanged. Green and red mark financial and execution states only |
| Device | `device` `#0a0a0a` / `#2b2b2b`, the phone bezel |

The greys are now neutral; they were slightly warm. The Peridot mark is monochrome.

| Type class | Size | Use |
|---|---|---|
| `.display` | 48 to 104 px, weight 600, tracking −0.055em | Landing headline |
| `.headline` | 36 to 68 px, tracking −0.045em | Section headlines, the Portfolio welcome |
| `.title` | 26 to 32 px | Page titles |
| `.figure` | 44 to 72 px, tabular digits | The balance |
| `.lede` | 18 to 22 px, muted | One supporting sentence |
| `.section-title` | 18 px | Section headings inside app pages, with no eyebrow |

| Layout | Value |
|---|---|
| Page width | 1152 px (`.page`, `max-w-page`) |
| Narrow width | 704 px (`max-w-narrow`), used by Docs |
| Widget width | 440 px (`max-w-widget`), used by Trade |
| Section rhythm | 80 to 144 px between marketing sections (`.section-y`) |
| Radii | control 14 px, card 20 px, widget 28 px, tile 32 px |

Theme: system detection and the manual toggle work as before. Art ships as a light and a dark file per subject, and `.only-light` and `.only-dark` show the one that matches either choice.

Navigation:

- **Top bar, from 1280 px:** Portfolio, Strategies, Discover, Trade, Studio, More.
- **More:** Connect, Activity, Docs, Evidence, then Earn, Borrow and Circuits in a quieter group.
- **Below 1280 px:** a tab bar with Portfolio, Strategies, Discover, Trade and More.
- **Controls:** the environment selector, theme toggle and wallet button stay in the header at every width. On phones the selector has its own row.
- **Footer:** the network pill and the standing caveat sit in a footer on every app page.

## Where moved content lives

| Content | Was on | Now on |
|---|---|---|
| Judge quick start (mainnet, testnet, roadmap cards) | Landing | `/evidence#judge-guide`. Linked from the landing header, hero, status row and footer, and from the footer of every app page |
| Status list ("What is real today") | Landing | `/evidence#status` |
| "What works today" and "Limits you should know" | Landing | `/evidence#limits` |
| "How authorisation works" (define, compile, enforce) | Landing | `/docs#authorisation` |
| "Bring your own AI" three-step flow | Landing | `/docs#ai`. The recorded LLM session stays on Connect |
| Pillars, benefits, Studio product list | Landing | Dropped as duplicated copy. The four sections carry the ideas |
| v2 deployment check card | Trade | `/evidence#swap`. Trade still runs the check and shows its result in the widget's details |
| Demo v2 account card (address, exposure, operators) | Trade | `/evidence#swap`. The widget shows the idle balance, and lists operators and grants in its details |
| Public receipts by kind | Trade | `/evidence#swap`, linked from Trade as "Receipts and verification" |
| Mock-venue explanation | Trade notice | A short label under the widget. The full text is on `/evidence#swap` |
| "Not in this app yet" list | Trade card | Trade, collapsed under the widget |
| Mainnet pilot availability card (matrix, pinned specification, circuits) | Portfolio and Trade, mainnet | `/evidence#mainnet-pilot`. Portfolio and Trade show the compact notice with the same disclosure text and a link |
| Per-grant budgets table | Portfolio | Strategies, under the active strategies |
| "How a Sentinel account works" | Portfolio | `/docs#accounts` |
| Account policy, auto-repay and loan-to-value meter | Portfolio, always open | Portfolio, under each account's "Limits, policy and automation" |
| Rail footer caveat (testnet and mainnet variants) | Side rail | App footer, next to the network pill |
| "About and evidence" rail link | Side rail | Evidence in More, plus the footer links |

Disclosures still visible at the decision point:

- **Landing:** the availability pill, "Mainnet is read-only", the status row and the six-part disclosure line.
- **Portfolio:** "Sentinel accounts, net of debt, at mock test prices. Test tokens have no real value." under the figure; the position scope note; the emergency stop, always on the overview.
- **Trade:** "Testnet · mock venue" beside the title, "Estimate at the mock price · not an OKX quote" under the output, the policy line, the mock label under the widget, and "This page signs nothing" under the action.
- **Mainnet:** Gemini's banner on every page, the active network in the selector, and the closed-pilot notice on Portfolio and Trade.

## Changed test locators

### `hosted-checks.mjs` (run, passes)

| Old | New | Reason |
|---|---|---|
| Headline `"Put your portfolio on autopilot."` | `"Your finances. On autopilot."` | Spec §7 headline |
| `cta-create` with href `/strategies#create` | `cta-start` with href `/portfolio` | The primary call to action is "Get started" |
| `ROUTES` without the new pages | `/evidence` and `/docs` added | New routes get the same generic checks |
| No Evidence assertions | On `/evidence`: `v2-deployment` is `ok`; the receipts include `operator-swap`, `mined-denial` and `simulated-denial`; the judge guide and the pilot card exist; the mock-venue label is visible | The records moved there from Trade |

Every other assertion is unchanged and passes. That includes the Trade labels, the v2 states, the fail-closed RPC cases and the six disclosures.

### `chain-checks.mjs` (edited, NOT run; it needs anvil on 18545)

| Old | New | Reason |
|---|---|---|
| `D23.headline` `"Put your portfolio on autopilot."` | `"Your finances. On autopilot."` | Spec §7 |
| No check of the supporting sentence | `landing.supporting === "Invest, automate and create strategies. On your terms."` | Spec §7. One assertion added |
| `cta-create`, text `"Create a strategy"`, href `/strategies#create` | `cta-start`, text `"Get started"`, href `/portfolio` | Spec §7 |
| `[data-testid="pillars"] h3` starting with Automate, Discover, Build (three) | `[data-testid="landing-section"]`, read as `data-section` and `h2`: automation "Let your AI do the work.", discovery "Find your strategy.", creation "Build something of your own.", control "Always your rules." | Spec §7 sections A to D |
| `aside [data-nav]`; groups personal, finance, builders, then `about` | `[data-testid="app-header"] [data-nav]` after opening More; groups primary, more, markets | Spec §8. The rail is gone |
| Group headings `aside [data-nav-group] h2`: "Personal,Finance,Builders" | `aria-label` of each `[data-nav-group]`: "Primary,More,Markets" | The groups have no visible heading now |
| Tab bar: portfolio, strategies, discover, activity, more | portfolio, strategies, discover, trade, more | Spec §8 phone order |
| More sheet: finance, builders, about, with Trade as a link saying "In development" | More sheet: studio, connect, activity, docs, evidence, earn, borrow, circuits, all links. The Trade tab is asserted as a link with `data-nav-status="development"` | Trade moved to the tab bar, which has no room for the chip. The desktop bar still shows "In development", and that assertion is unchanged |
| Borrow active: `aside nav [data-nav="borrow"][aria-current="page"]` | Open More, then `[data-testid="more-menu"] [data-nav="borrow"][aria-current="page"]` | Borrow sits in More |
| Receipts read on `/trade` | The script checks that Trade links to `/evidence#swap` and has no receipts, opens `/evidence`, checks that its `v2-deployment` is `ok`, and reads the same receipts with the same assertions | Receipts moved |
| `ROUTES` | `/evidence` and `/docs` added | New routes |

No assertion was deleted. These Trade assertions are unchanged, because the widget keeps the elements and attributes: `v2-deployment`; `v2-account` (block, balances, operator count, grants); `v2-quote`; the three label texts; the one-input-no-button rule; `trade-not-yet`.

### Fork gates likely affected (Claude's to run)

- **`chain-checks.mjs`, every mode.** It now visits `/evidence` and `/docs`, and `testnet-live` uses the new locators above. This is the highest risk, because I could not run it.
- **`screenshots.mjs` and `shots-strategy-first.mjs`.** They use test ids that still exist: `portfolio-summary`, `portfolio-v2`, `portfolio-recent`, `sentinel-account`, `withdraw-open`, `okx-quote*`, `other-network*`. Their pictures change.
- **`e2e-local.mjs`.** `create-account-*`, `sentinel-account` and `withdraw-open` are still on `/portfolio` and visible without opening anything.
- **`e2e-local-v2.mjs`, `e2e-fork-v2.mjs`, `strategy-gate.mjs`.** The owner flows on `/trade` and the `portfolio-v2-owner` rows are unchanged. Strategies has one more table.

## Results

| Check | Result |
|---|---|
| `npm test -w @peridot/web` | 149 of 149 pass (`logs/unit-tests.log`) |
| `tsc --noEmit` | Pass |
| `npm run check:tokens` | Pass |
| `npm run build -w @peridot/web` | Pass (`logs/build-final.log`) |
| `hosted-checks.mjs` on `http://127.0.0.1:3310` with `NEXT_DIR=.next` | All checks passed on the final build (`logs/hosted-checks-final.log`, `hosted-checks/hosted-checks.json`) |
| After screenshots | 80 page captures on the final build, each with a first-screen crop, plus 8 interaction shots. No overflow, page error or failed capture (`after/local-shots.json`). Four state shots were captured in a second pass, because their files were missing after the first |
| `r10-dryrun.mjs` on `http://127.0.0.1:3310` | Pass (`logs/chain-checks-dryrun.log`). It repeats the DOM reads of the edited `chain-checks.mjs` locators against the running build. It checks selectors only and does not replace the script |
| Fork gates | Not run by me |

The local build has no OKX credentials, so the indicative quote shows "Not available right now" in my screenshots. With credentials it shows one line, "1 WOKB ≈ … USDC".

## Visual critique

I opened the screenshots after each build and made two refinement passes.

**Pass 1, first build to second build.**

- The hero tile was short and cropped the phone at the status rows. The tile is now 640 px tall on desktop and the phone is wider.
- The supporting sentence broke after "On". Its measure is wider, so it sits on one line.
- The art was four ad-hoc scenes on grey studio floors. I replaced them with the approved collection of eight, on transparent backgrounds.
- Portfolio's welcome had a picture beside it. The art direction keeps Portfolio restrained, so I removed the picture and centred the welcome on one action.
- On phones the "You receive (estimate)" label wrapped and the balance was truncated. I shortened both.
- The owner-account section sat too close to the widget. It now starts after a rule and a 96 px gap, below the first screen.

**Pass 2, second build to final build.**

- The active-strategies card on Portfolio carried a four-line block-range caveat. The overview now keeps the one-sentence caveat and links to the ranges.
- The account-creation card lost two sentences of description.
- On phones the Portfolio action row wrapped to an orphaned "Trade" button. It is now one full-width primary and three equal buttons.
- The glass globe and glass sphere were invisible on the light tile. The light variant now draws darker meridians and outlines.
- The building-block stack ran off the top of its frame and painted blocks in the wrong order. It is rebuilt on a grid and painted back to front.

**Against spec §4 and §18.**

| Question | Answer |
|---|---|
| Glowing cards, gradients or shadows in the UI? | None. The only gradients are material shading inside the art files |
| Too many boxes or badges? | Landing and Trade: no. Portfolio's top third: no. Portfolio's lower half: still too many, see below |
| Walls of text? | Landing and Trade: no. The emergency-stop cards and the "Other networks" card on Portfolio are still text-heavy |
| One obvious primary action? | Landing: Get started. Portfolio without a wallet: Connect wallet. Portfolio with accounts: Create strategy. Trade: Swap with a strategy |
| Premium consumer product or engineering dashboard? | Landing and Trade read as a consumer product. Portfolio reads as one above the positions table and as a dashboard below it |
| Equal in light and dark? | Yes on the four surfaces. The dark phone bezel is low-contrast against its tile |
| Horizontal overflow at 360? | None on any captured page |

**What I would still improve.**

1. **Portfolio, lower half.** The v2 position rows, the two emergency-stop cards and "Other networks" are existing components shared with other pages and with the check scripts. Each needs its own redesign: asset rows instead of a table, one compact stop control, and the mainnet lookup behind a single row.
2. **Trade, owner flows.** When the deployment's switches are on, "Your Sentinel v2 accounts" still follows the widget. Tabs ("Swap", "Account", "Vault") would be cleaner. I did not build them, because the e2e scripts click those controls directly and I cannot run them.
3. **Hero phone.** The lower third of the screen is empty at desktop size. One more row or a bottom action would fill it.
4. **Art.** The SVGs are consistent and shippable, but flat next to a real render: no true reflections and no refraction. The glass blocks on the light tile read as white, not clear. `ART_BRIEF.md` covers the renders.
5. **Top bar between 768 and 1279 px.** The app uses the tab bar there, because the navigation, the selector and the wallet do not fit in one row. A condensed top bar for small laptops is worth a pass.
6. **Untouched pages.** Strategies, Discover, Studio, Connect, Activity, Markets and Circuits keep their old card-heavy bodies inside the new shell. The contrast is visible, and it is the next milestone.

## Open questions for the founder

1. **Peridot mark colour.** I made the gem monochrome, because the spec keeps green for financial states. Do you want the peridot green back on the mark?
2. **Earn, Borrow and Circuits.** The approved navigation lists none of them. I put them under More in a quieter group, and Earn and Borrow are also Portfolio actions. Is that the right home?
3. **"Get started" target.** It opens Portfolio, where a new visitor gets one action: connect a wallet. The old primary action opened the strategy builder. Which do you prefer?
4. **Trade action.** The app cannot sign a swap from the owner's wallet, so the widget's action is "Swap with a strategy" and leads to Strategies. Is that acceptable until an owner swap exists, or should the button be disabled with a reason?
5. **"In development" on Trade.** The top bar still shows the chip. It is honest, since the page only quotes, but it is the one badge in the navigation. Keep it, or state the status on the page only?
6. **Evidence size.** `evidence/fable/run10` is 129 MB, nearly all PNG. The before set alone is 70 MB. Should Claude keep them in git, or store them elsewhere before pushing?

## Requests for Gemini

1. **Owner swap (logic, not blocking).** Spec §12 asks for a "Review swap" button. The app has no owner-signed swap: `v2-owner.tsx` creates accounts and grants only. I need a swap plan for the owner (exact input, minimum output from the execution policy, the pinned adapter) with its write gate. With it, the widget's action can open a review and sign.
2. **Nothing else.** I changed no behaviour in `environment.ts`, `use-environment.tsx`, `status.tsx`, `use-wallet.ts`, `errors.ts`, `okx-switches.ts`, `okx-route.ts` or `api/**`. Three neighbouring files gained an optional prop or one additive component, described under "Modified".

## What I was unsure about

- **`chain-checks.mjs`.** I did not execute it. The edits are syntax-checked, and `apps/web/scripts/r10-dryrun.mjs` repeats their DOM reads against the running build and passes. Two things are new behaviour in that script: the More menu must be opened before its items exist in the DOM, and the script navigates to `/evidence` in the middle of its Trade block.
- **Public testnet RPC.** Some captures logged a console error from `testrpc.xlayer.tech`: a response without CORS headers, which looks like rate limiting. The app's retries recovered each time, and no capture recorded a page error.
- **The art component in client pages.** `Art` reads the art folder at build time, so it is a server component. Discover, Strategies and Studio are client components, so their server page files will have to pass `<Art />` in.
- **Budget table on Strategies.** I moved it there so that "usable right now" keeps a home. `strategy-gate.mjs` reads that page and I could not run it.

## Pass 3 (2026-11-30): Portfolio lower half, Trade below the widget, Judge guide removed

Scope from Claude: tighten the lower half of Portfolio and the area under the Trade widget, and, by founder directive, delete the Judge guide. Logic is unchanged. Shots are JPEG, in `pass3/` (2.5 MB in total).

### What changed

**Portfolio**

| Area | Before pass 3 | Now |
|---|---|---|
| Active strategies | A bordered card with a header | A heading and quiet rows; the block-range caveat stays one sentence with a link |
| Positions | A six-column bordered table that scrolled sideways on phones | Two-column rows: market and holder on the left, what is held and what is owed on the right. No sideways scroll |
| v2 lending row | `collateral shares 1000000000000000000 · debt 0 (raw units)` | "Collateral supplied · no debt". The exact raw numbers are in the row's `title` and `data-shares` / `data-debt` attributes. I did not format them as amounts, because the page does not know the scale of those units |
| v2 footnotes | Two sentences each | One line each |
| Scope note under Positions | Three sentences | One line. The rest is in its `title` |
| Note under the stats row | A paragraph | "What this includes", collapsed |
| Recent activity while loading | An empty grey box | One line with a spinner, "Reading recent activity from the chain…", next to "All activity" |
| An account while its market loads | A tall grey block | One line with a spinner, "Reading account…" |
| Emergency stop | Two large red cards | One group with one row per account: the scope line and the button are always visible. v1 keeps "Stop all automation" and its confirmation read; v2 keeps "Revoke all operators". What the stop does, the provenance, the block ranges and the extra-address field are behind "What this does and what it may miss" |
| Accounts | Cards with large figures | Rows separated by a rule; the net value is the only large number, the four other figures are small. All three account actions are secondary buttons, so "Create strategy" is the one primary on the page |
| Create a Sentinel account | A card with primary buttons | A short list with secondary buttons |
| Other networks | A full card with inputs and the consent text | One row with "Open lookup". The row says "Nothing is sent until you open this and press Look up." Opening it shows the same form, with the full consent text next to the button. The mainnet Portfolio, where this lookup is the page, still opens it by default |

**Trade**

| Area | Before pass 3 | Now |
|---|---|---|
| Mock disclosure | Three lines under the widget | One line: "Mock swap on testnet; real Uniswap v3 verified on mainnet fork". The full scope label is behind its disclosure. "Sentinel v2 · testnet · mock venue" stays beside the title |
| OKX indicative price | A bordered card with two paragraphs and a button | Three lines under a rule: the label with "Mainnet · information only", the price with its observation time or "Not available right now. No number is shown.", and "Informational, not an offer, does not affect testnet swaps." The reason, the longer explanation and "Ask again" are behind that last line |
| Your Sentinel v2 accounts | A heading, a sentence and a verification card | A small muted heading and one status row, "Deployment verified", with the check's detail behind it. It opens by itself when the check fails |

The full Strategies page keeps the large emergency-stop card: `EmergencyStop` and `V2EmergencyStop` gained a `compact` option that only Portfolio uses.

### Judge guide removed (founder directive)

Removed:

- the "Judge guide" link in the landing top bar;
- the link in the hero line, which now reads "Mainnet is read-only.";
- the "For reviewers" block of the landing status row, which now has two items (testnet and mainnet);
- the "Judge guide" entry in the landing footer's Resources column;
- the "Judge guide" link in the app footer on every page;
- the Judge guide section of `/evidence` (the three mainnet, testnet and roadmap cards) and its entry in that page's section links.

The More menu never had a Judge guide entry.

What I found with "judge" in its name, and what I did:

| Item | What it is | Action |
|---|---|---|
| `components/pages/judge-campaign.tsx`, `lib/judge.ts`, `services/chain/judge.ts` | The prepared public testnet campaign on Connect: its addresses, its two grants re-read live from the chain, and its activity snapshot. Product evidence that `chain-checks.mjs` verifies against the chain | Kept. Title changed from "Judge campaign judge-01" to "Prepared campaign judge-01". Anchor `#judge` renamed to `#campaign` |
| `JudgeWalkthrough` in `connect.tsx` | The steps and commands to reproduce the Connect demonstration, taken from `docs/JUDGE_DEMO.md`. `chain-checks.mjs` compares them with that file | Kept. Eyebrow "For reviewers" is now "Reproduce it", the title says "prepared campaign", and the anchor `#judge-steps` is now `#campaign-steps` |
| Two link texts on Connect | "The prepared judge campaign", "judge campaign walkthrough" | Reworded to "prepared campaign" |
| `mainnet-pilot.tsx`, one sentence | "…or the judge walkthrough? Switch to Testnet (1952)…" | Reworded to "reproduction walkthrough". Wording only |

Still visible on Connect, because they are identifiers from files I do not own:

- the campaign id `judge-01`, which comes from the campaign manifest;
- the file paths `docs/JUDGE_DEMO.md` and `deployments/session7/1952/judge-01/…`;
- the server name `services/judge-connect`, and any step title or command in the walkthrough that the guide itself words with "judge".

Renaming those needs Claude (the document) and the contracts owner (the manifest and the service). Say if you want Connect's walkthrough removed as well; I kept it because it is how the Connect result is reproduced.

### Locator changes in pass 3

**`hosted-checks.mjs` (run, passes)**

| Old | New | Reason |
|---|---|---|
| On `/evidence`: `[data-testid="judge-guide"]` exists once | Removed from that assertion | Founder directive |
| No such check | On every route: the page text has no "Judge guide", there is no `judge-guide` or `judge-guide-link` element, and no link whose `href` contains "judge" | Asserts the absence the founder asked for |

**`chain-checks.mjs` (development run on `portfolio|trade|evidence` passes; see below)**

| Old | New | Reason |
|---|---|---|
| Other networks: the consent text is read straight from the section | The helper first records the closed state (no input, no consent text, no lookup button, and the line "Nothing is sent until you open this and press Look up"), clicks `other-networks-open`, then reads the consent text as before. The assertion now also requires that closed state | The lookup is one row until it is opened |
| Trade: `inventory-backed mock swap venue` must be in the visible text of `<main>` | It is read from `[data-testid="trade-label"] [data-testid="trade-scope-detail"]` (`textContent`). The other two labels are still required in the visible text | The scope label is behind the one-line label's disclosure |
| No such check | Landing: the body has no "Judge guide" and no link whose `href` contains "judge" | Founder directive. Not exercised by my development run, which skips `/` |

No other locator changed. These stayed as they were and still pass: `portfolio` rows and their text, `portfolio-scope`, `portfolio-v2`, `portfolio-summary`, `portfolio-onboarding`, `portfolio-stop`, `emergency-stop*`, `v2-emergency-stop`, `v2-stop-*`, `v2-verify`, `okx-quote*`, `trade-not-yet`.

`screenshots.mjs` is unchanged. Its lookup flow runs with an example scenario in the URL, and the lookup starts open in that case. I did not run it.

### Results on the final pass-3 build

| Check | Result |
|---|---|
| `npm test -w @peridot/web` | 149 of 149 pass |
| `tsc --noEmit` | Pass |
| `npm run check:tokens` | Pass |
| `npm run build -w @peridot/web` | Pass (`logs/build-pass3.log`) |
| `hosted-checks.mjs` on `http://127.0.0.1:3310` with `NEXT_DIR=.next` | All checks passed (`logs/hosted-checks-pass3.log`) |
| `chain-checks.mjs testnet-live` with `ONLY_PATHS='portfolio|trade|evidence'` on 3310 | All checks passed (`logs/chain-checks-pass3-dev.log`). A development run, not evidence |
| `r10-dryrun.mjs` | Pass |
| Pass-3 shots | 12 captures, no overflow or page error, plus 2 opened-disclosure shots. The 12 were taken one build earlier than the final one; the only change after them is the account loading line, which they do not show |

### Pass-3 shots

All under `evidence/fable/run10/pass3/`, at 1440 and 390 px, light and dark:

- `pass3-portfolio-connected-{1440,390}-{light,dark}.jpg`
- `pass3-trade-{1440,390}-{light,dark}.jpg`
- `pass3-landing-{1440,390}-{light,dark}.jpg`
- `pass3-portfolio-stop-and-lookup-open-1440-light.jpg`: the stop details and the lookup, both opened
- `pass3-trade-disclosures-open-390-dark.jpg`: the mock label and the OKX block, both opened

### Still open after pass 3

- **Emergency stop is one group, not one button.** Each account's stop is its own transaction sequence with its own confirmation, so merging them into a single button would be a logic change. They now sit in one group, one row each.
- **v2 lending row.** It says "Collateral supplied · no debt" in words. Showing an amount needs the decimals of the v2 lending shares from the contracts side.
- **Active strategies caveat.** The one-sentence amber caveat about unread blocks is still on the overview, because it qualifies what "active" means.
- **Trade tabs.** "Your Sentinel v2 accounts" is quiet and below the first screen, but still on the page. Tabs remain the cleaner answer and need the e2e scripts changed.
