# Hosted product acceptance

Run from `apps/web` with the workspace dependencies installed. Supply the release commit that Gemini expects both hosts to serve. The full run opens a fresh Chromium context for each scenario, network, theme and viewport. It uses public reads, browser-local drafts and a test wallet that can only reject connection. No account or signing key is needed.

```sh
npx --no-install playwright install chromium
node scripts/product-acceptance.mjs --expect-sha <release-commit> --out /tmp/sentinel-acceptance
```

The defaults target the two published Sentinel hosts. Use `--mainnet https://…` and `--testnet https://…` for alternative locked deployments. To reproduce one matrix cell, add `--network mainnet --width 390 --theme dark`. The available viewports are 1440×900, 390×844 and 360×560. `--executable /absolute/path/to/chromium` selects an installed browser.

The JSON report includes each host’s build metadata, expected commit, result, interrupted checkpoints and error details. Screenshots accompany browser failures and selected milestones. The runner rechecks the live commit after the browser matrix. Exit 0 means every requested check passed, 1 means an assertion failed and 2 means infrastructure prevented completion.

Coverage includes asset selection, removal, split and edited allocation, validation, all seven Builder steps, autosave and reload, a natural-language draft preview and explicit adoption, a Discover strategy applied to a compatible asset, restored device plans, guide dismissal, cross-origin draft isolation, navigation, wallet chooser dismissal, simulated provider rejection, gated Trade/Earn/Borrow, agent preferences, Docs search, manifest icons, and a service-worker-controlled offline navigation and reconnect. Mobile cases use emulated Android viewports. Installed-wallet returns, physical device installation and signed transaction flows need separate device evidence.

### Recorded HTTP verification

When a machine can fetch public files but cannot launch Chromium, `--recorded-preflight DIR` validates captured response bodies and records the browser matrix as blocked. Create `DIR/capture.json` with the two origins and the UTC capture time in the following shape.

```json
{"origins":{"mainnet":"https://peridot-sentinel.vercel.app","testnet":"https://peridot-sentinel-ubhj.vercel.app"},"capturedAt":"2026-01-01T10:00:00Z"}
```

For each origin save the successful HTTPS responses using these filenames. Replace `NETWORK` with `mainnet` or `testnet`.

| URL path | Local filename |
| --- | --- |
| /api/build | NETWORK-build.body |
| /manifest.webmanifest | NETWORK-manifest.body |
| /sw.js | NETWORK-sw.body |
| /icons/sentinel-192.png | NETWORK-sentinel-192.png |
| /icons/sentinel-512.png | NETWORK-sentinel-512.png |

Run `node scripts/product-acceptance.mjs --expect-sha <release-commit> --recorded-preflight DIR --out /tmp/sentinel-http`. Captured responses do not authorize a live browser run.
