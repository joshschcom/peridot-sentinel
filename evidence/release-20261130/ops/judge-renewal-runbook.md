# Peridot Sentinel — Ongoing Judge Campaign Renewal Runbook (Testnet 1952)

_Maintained by Lead C (Operations & Release Verification). Applies to `judge-02`, `judge-03`, and all subsequent renewals — never assumes Dec 7 is the final judging date._

---

## 1. Why Recurring Renewal Is Required
1. **7-day grant lifetime:** `services/judge-demo/setup.mjs` (line 162) hardcodes both the v1 `autoRepay` grant and v2 `swapExactIn` grant expiry to `block.timestamp + 7 * 86400` (exactly **7 days**).
2. **Fresh owner & unconsumed grants:** Every campaign (`judge-01`, `judge-02`, `judge-03`, ...) requires a fresh EOA (`nonce === 0`, no contract code) so judges never inherit expired or already-consumed grants.
3. **24-hour mock oracle lifetime:** Each campaign deploys its own dedicated `mockOracle` (`jWOKB`, `jUSDC`, `maxAge = 86,400s`), separate from the 4 shared public demo feeds (`mWOKB`, `mUSDC`, `MockCollateral`, `MockDebt`). Both the shared feeds AND the active campaign's dedicated oracle must stay fresh (< 24h) for `repayReady: true` and `swapReady: true`.

---

## 2. Rolling Cadence Schedule (Never Assumes Dec 7 Is Final)
Renew at **T-24 hours before the current campaign's grant expiry** so there is always a live, verified campaign with >= 24h overlap:

| Campaign | Recommended Creation Window (UTC) | Grant Expiry (+7 days) | Covers |
|---|---|---|---|
| `judge-01` (current) | Created 2026-11-26 16:50 UTC | `2026-12-03 16:50:32 UTC` | Pre-freeze baseline |
| `judge-02` | **2026-12-01 18:00 – 2026-12-02 12:00 UTC** | `2026-12-08 18:00 – 2026-12-09 12:00 UTC` | Dec 2 freeze through Dec 7–8 judging |
| `judge-03` | **2026-12-07 18:00 – 2026-12-08 12:00 UTC** | `2026-12-14 18:00 – 2026-12-15 12:00 UTC` | Extended judging / finalist demos (Dec 8–14) |
| `judge-0N` | **Every 6 days** (T-24h before `judge-0(N-1)` expiry) | `creation + 7 days` | Rolling coverage for as long as judging continues |

---

## 3. Capacity & Resource Inventory
- **Deployer test-OKB budget (`0x8C1741a53d5FB97D74C1d105b0fbFbb4740d5D67`):**
  - Cost per campaign: **~0.00630 test OKB** (`0.006` judge funding + `0.0001` D9 minimum top-up + `~0.0002` deployer setup gas at `~0.02 gwei`).
  - Balance at 2026-11-30 baseline (block `47,581,652`): **0.19254 test OKB** (~30 campaigns of headroom).
  - Top up if deployer balance drops below `0.03` test OKB via https://web3.okx.com/xlayer/faucet/xlayerfaucet.
- **Unused Studio slider caps (`services/judge-demo/setup.mjs` lines 10, 34–41):**
  - `tiers.A` has **13** caps (`6350` used by `judge-01`; next: `6400`, `6450`, `6550`, ..., `7000`).
  - `tiers.B` has **11** caps (`4850` used by `judge-01`; next: `4900`, `4950`, `5050`, `5100`, `4750`, ..., `4500`).
  - **10 sequential campaigns (`judge-02` through `judge-11`, ~60+ days of rolling coverage)** are supported out of the box before additional unused bps values need to be appended to `tiers.B`.
- **D9 Operator (`0x2c7E78e47deBC84eFac28D336f98d54b4c1FCE88`):**
  - Balance: **0.20008 test OKB**.
  - **NOT required** for `setup`, `verify`, or `refresh` (`SENTINEL_OPERATOR_KEY` stays offline unless executing an operator demo tx).

---

## 4. Exact Renewal Procedure (`judge-0N`, e.g. `judge-02`)
Run from the repository root (`/Users/joshua/Peridot/OKX/peridot-xlayer`). Keys live strictly in `$PERIDOT_KEY_DIR` outside the repo (`chmod 600`) and are NEVER printed or committed.

### Step 1 — Generate a Fresh Testnet Judge EOA (`nonce === 0`)
```sh
CAMPAIGN="judge-02"   # increment to judge-03, judge-04, ...
( umask 077 && node --input-type=module -e '
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { writeFileSync } from "node:fs";
const key = generatePrivateKey();
const addr = privateKeyToAccount(key).address;
writeFileSync(process.env.OUT_FILE, key + "\n", { mode: 0o600, flag: "wx" });
console.log("JUDGE_OWNER=" + addr);
' OUT_FILE="$PERIDOT_KEY_DIR/${CAMPAIGN}.key" )
```
Confirm `nonce === 0` and empty code on chain 1952 (read-only):
```sh
cast nonce --rpc-url https://testrpc.xlayer.tech "$JUDGE_OWNER"
cast code --rpc-url https://testrpc.xlayer.tech "$JUDGE_OWNER"
```

### Step 2 — Provision the Campaign (49 Testnet Txs, ~0.0063 test OKB)
```sh
JUDGE_OWNER="$JUDGE_OWNER" \
JUDGE_OWNER_KEY="$(cat "$PERIDOT_KEY_DIR/${CAMPAIGN}.key")" \
PERIDOT_TESTNET_KEY="$(cat "$PERIDOT_KEY_DIR/deployer.key")" \
  node services/judge-demo/run.mjs testnet setup "$CAMPAIGN"
```
This writes `deployments/session7/1952/${CAMPAIGN}/manifest.json`, `journal.json`, and `readiness.json`.

### Step 3 — Independent Keyless Dual-RPC Verification
```sh
node services/judge-demo/verify.mjs testnet "$CAMPAIGN"
```
Confirm output shows `"repayReady": true`, `"swapReady": true`, and `"verifiedReceipts": 49` on BOTH `https://testrpc.xlayer.tech` and `https://xlayertestrpc.okx.com`.

### Step 4 — Keyless MCP Simulation Check
```sh
node services/judge-connect/client.mjs testnet "$CAMPAIGN" simulate
```
Confirm simulated swap returns `19.99 jUSDC`, simulated auto-repay returns `2 mUSD`, and simulated unauthorized borrow returns `OperatorNotAuthorized()`. Both grants remain unconsumed.

### Step 5 — Capture Initial Campaign Activity Snapshot
```sh
node services/indexer/refresh.mjs --judge="$CAMPAIGN" \
  --output="evidence/release-20261130/ops/${CAMPAIGN}-activity-preview.json"
```
(When ready to commit the campaign snapshot, a coordinator runs `--judge="$CAMPAIGN" --publish`.)

### Step 6 — Wire the Active Campaign Into the DigitalOcean Price Refresher
Copy the new campaign manifest to the droplet and update `PERIDOT_CAMPAIGN_MANIFESTS` in `/etc/systemd/system/peridot-refresher.service`:
```sh
# From Mac:
scp "deployments/session7/1952/${CAMPAIGN}/manifest.json" \
  "root@<droplet-ip>:/etc/peridot/campaigns/${CAMPAIGN}.json"

# On droplet (as root):
chown peridot:peridot "/etc/peridot/campaigns/${CAMPAIGN}.json"
chmod 644 "/etc/peridot/campaigns/${CAMPAIGN}.json"
# Update Environment=PERIDOT_CAMPAIGN_MANIFESTS=/etc/peridot/campaigns/judge-02.json
systemctl daemon-reload
systemctl start peridot-refresher.service
journalctl -u peridot-refresher -n 20 --no-pager
```
Verify remotely from any machine (read-only, no key needed):
```sh
node ops/price-refresher/refresh.mjs --check \
  --campaigns="deployments/session7/1952/${CAMPAIGN}/manifest.json"
```
Notice that `refresh.mjs` has a built-in **expiry guard**: once a previous campaign's grant expires, `refresh.mjs` automatically skips its oracle feeds without failing or wasting gas. Still, rotate `PERIDOT_CAMPAIGN_MANIFESTS` cleanly on each renewal so only the current campaign is listed.

---

## 5. Emergency / Manual Single-Campaign Oracle Refresh
If the droplet is temporarily offline and a live walkthrough is imminent within 24 hours:
```sh
PERIDOT_TESTNET_KEY="$(cat "$PERIDOT_KEY_DIR/deployer.key")" \
  node services/judge-demo/run.mjs testnet refresh "$CAMPAIGN"
node services/judge-demo/verify.mjs testnet "$CAMPAIGN"
```

---

## 6. Post-Judging Decommissioning
Once all judging and follow-up demos have concluded:
1. On the droplet: `systemctl disable --now peridot-refresher.timer`
2. Shred/remove `/etc/peridot/deployer.key` (or destroy the droplet).
3. Archive final `verified.json` and activity snapshots under `evidence/`.
