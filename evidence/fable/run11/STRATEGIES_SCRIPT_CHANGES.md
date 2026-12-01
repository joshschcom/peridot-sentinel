# Run 11: script changes for the Strategies restructure

Author: Fable 5.2 (claude-fable-5-2), 2026-12-01. Line numbers are in the files as committed with this note.

The Strategies page is now one route with three views chosen by the URL:

- `/strategies`: the management default (My strategies, compact emergency stop, agent activity).
- `/strategies?create=1&step=1|2|3|4|import`: the wizard. `[data-testid="strategy-builder"]` is its root and carries `data-step`.
- `/strategies?market=<id>`: the Manage view. The manual operator tools are inside `<details id="rules" data-testid="manage-advanced">`.

`/strategies#create` and `/strategies#import` are rewritten to the wizard URL on mount. A `?template=` or `?published=` link without `step` opens at step 4.

No assertion was removed or weakened. Two were added in `chain-checks.mjs` (lines 644 and 667) and one block in `hosted-checks.mjs`.

## What was run

- `hosted-checks.mjs` on port 3310: all checks passed (`logs/hosted-checks-2.log`).
- `chain-checks.mjs testnet-live` with `ONLY_PATHS='strategies|sentinel'` on port 3310: all checks passed, both wallets, 1440 and 390 (run by the Strategies worker with the final script).
- A Playwright replay of the navigation of `strategy-gate.mjs` and `e2e-fork-strategy.mjs` up to the visible sign button, with a watch-only wallet: passed. Nothing was signed.
- NOT run: `strategy-gate.mjs`, `e2e-fork-strategy.mjs`, `e2e-local.mjs`. They need a fork or local chain and a signing wallet.

## Every change

| File | Line | Old | New | Reason |
|---|---|---|---|---|
| `chain-checks.mjs` | 182–189 | The broken-deployment block started with the options read | Click `create-strategy`, wait for `strategy-builder[data-step="1"]`, local `toStep` helper | The builder is the wizard behind the page's create entry |
| `chain-checks.mjs` | 193, 196 | Per option: click, then counts | `toStep("1")` before the click, `toStep("4")` after | The option is on step 1; the operator field and notice are on step 4 |
| `chain-checks.mjs` | 608–611 | `create-strategy` href `=== "#create"` | `=== "/strategies?create=1"`. The h1 assertion is unchanged | New entry URL |
| `chain-checks.mjs` | 612 | The autonomy regex on `main` ran after the modes | Same assertion, on the Manage view text | Order only |
| `chain-checks.mjs` | 613–637 | The demo-owner and empty-wallet block ran last | Same block, moved up, preceded (614–616) by opening `manage-advanced` if closed | The manual tool is behind the Advanced disclosure. All assertions unchanged |
| `chain-checks.mjs` | 638 | Manage screenshot at the end | Same screenshot name, taken before leaving the Manage view | Order only |
| `chain-checks.mjs` | 639–644 | `active` counted on the same page | Click `strategies-all`, wait for `data-view="home"`, count `active-strategies` there. New assertion: h1 "Strategies", no builder, no overflow | "My strategies" is the default page. `builder.active === 1` is unchanged |
| `chain-checks.mjs` | 645–654 | None | Click `create-strategy`, `toStep` helper, assert the wizard opens on step 1 without overflow, `toStep("3")` | The modes are step 3 |
| `chain-checks.mjs` | 655–665 | Modes, `#connect`, `#hosted` assertions | Unchanged text, run on step 3 | Location only |
| `chain-checks.mjs` | 666–667 | None | The same autonomy regex on the wizard's `main` text | Added coverage |
| `chain-checks.mjs` | 668 | `active: await page.locator('[data-testid="active-strategies"]').count()` | `active: activeLists` | The value is counted on the default page (line 643) |
| `chain-checks.mjs` | 677, 679 | v2 template review: click option, fill operator | `toStep("1")` before the option click, `toStep("4")` before the operator fill | Step locations |
| `chain-checks.mjs` | 691 | Import text read directly | `toStep("import")` first | The import form is its own wizard view |
| `chain-checks.mjs` | 693 | None | `shot(… "strategies-create-" …)` | Evidence shot of the wizard |
| `hosted-checks.mjs` | 238–240 | `strategy-builder` count `=== 1` and `strategy-sign` count `=== 0` on `/strategies` | Default page: `create-strategy` href `/strategies?create=1`, builder count 0, sign count 0 | The default page is the short view |
| `hosted-checks.mjs` | 246–262 | None | After the default-page screenshot: click `create-strategy`; assert `create=1`, exactly one builder, zero sign; Continue to steps 2, 3, 4, asserting the step and zero sign each time; no overflow or page errors; one wizard screenshot | The "one builder, no sign before a review" check moved to the wizard |
| `e2e-local.mjs` | 443–452 | None | `goManage()`: `go(policyPath)`, open `manage-advanced` if closed, wait for `automation` | The manual tool is behind the disclosure |
| `e2e-local.mjs` | 464, 491, 586 | `await go(policyPath);` | `await goManage();` | Same |
| `strategy-gate.mjs` | 340–350 | None | `toStep(page, step)` helper | Shared helper |
| `strategy-gate.mjs` | 353 | goto `/strategies?template=${profile}` | goto `/strategies?create=1&step=1&template=${profile}` | Start where the template options are visible |
| `strategy-gate.mjs` | 356 | None | `await toStep(page, "4");` before waiting for the review | The review is step 4 |
| `strategy-gate.mjs` | 368–370 | None | `await toStep(page, "import");` at the start of `importText` | The import form is its own view; a valid import lands on step 4 |
| `strategy-gate.mjs` | 444 | None | `await toStep(page, "4");` at the start of `buildReview` | Adopt/Revoke, the operator and the plan are step 4 |
| `strategy-gate.mjs` | 572–573, 579 | None | A comment, and `await toStep(page, "1");` before the option wait in `unverifiedOffersNothing` | These deep links open at step 4; the option is on step 1. The URLs are unchanged, because other pages hand them out |
| `strategy-gate.mjs` | 588 | None | `await toStep(page, "4");` before the "adoption is not offered" notice | The notice is on step 4 |
| `e2e-fork-strategy.mjs` | 63–72 | None | `toStep(step)` helper | Shared helper |
| `e2e-fork-strategy.mjs` | 75 | goto `/strategies?template=${profile}` | goto `/strategies?create=1&step=1&template=${profile}` | The option is visible on step 1 |
| `e2e-fork-strategy.mjs` | 78 | None | `await toStep("2");` at the end of `open()` | Callers fill the limits next |
| `e2e-fork-strategy.mjs` | 87 | None | `await toStep("4");` at the start of `buildReview` | The review is step 4 |
| `shots-strategy-first.mjs` | 26–28 | None | Two pages added: `strategies-create` (step 1) and `strategies-review` (step 4) | The existing `strategies` entry is unchanged |

## Known open points

- `chain-checks.mjs` stops on `/connect` at about line 797: it clicks `connect-llm` → `llm-reasoning` summary, which is now inside a closed disclosure. The fix (the script opens the technical disclosures on Connect before reading) is not made yet.
- Old anchors that still work through the on-mount redirect: `/strategies#create` in `sentinel-overview.tsx`, `trade.tsx`, `studio.tsx`, `strategy-active.tsx`; `/strategies?template=<profile>#create` in `discover.tsx`; `publicationHref` in `lib/strategy-registry.ts`. `chain-checks.mjs` asserts the Studio and Discover hrefs exactly, so they are left as they are.
- `connect.tsx:149` links to `/strategies#rules`, which has no target without `?market=`.
