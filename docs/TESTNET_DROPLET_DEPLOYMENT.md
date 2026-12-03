# Peridot Sentinel — Hosted Testnet (`1952`) DigitalOcean Droplet Deployment Runbook

**Target Host:** `sentinel-testnet-runner-01` (dedicated DigitalOcean Droplet)  
**Target Network:** X Layer Testnet (`chainId: 1952`) **ONLY** — X Layer Mainnet (`196`) is hard-refused at every layer.  
**Related Specs:** [RUNNER_ARCHITECTURE_RECONCILIATION.md](./RUNNER_ARCHITECTURE_RECONCILIATION.md), [MAINNET_PRODUCT_RELEASE_AND_SEPARATION.md](./MAINNET_PRODUCT_RELEASE_AND_SEPARATION.md)

---

## 1. Droplet Sizing & Resource Confirmation

| Attribute | Recommended Specification | Rationale & Expected Footprint |
|---|---|---|
| **Hostname** | `sentinel-testnet-runner-01` | Dedicated single-purpose Testnet `1952` host (never shared with Mainnet or other apps) |
| **OS Image** | Ubuntu 24.04 LTS (x64) | Systemd 255 hardening (`ProtectSystem=strict`, `InaccessiblePaths`), Node 22 via NodeSource |
| **Plan** | Basic — Regular CPU | **1 vCPU / 2 GB RAM / 50 GB SSD** — well-sized with > 6x memory headroom |
| **Region** | Frankfurt (`fra1`) | Low-latency EU region with reliable reachability to Vercel & X Layer Testnet RPCs |

### Expected Steady-State Resource Budget
- `peridot-control.service` (`services/runner`, Node 22 + SQLite WAL): **~70–90 MB RSS** (`MemoryMax=512M`)
- `peridot-runner.service` (`services/automation-runner`, Node 22 + SQLite WAL): **~70–95 MB RSS** (`MemoryMax=512M`)
- `caddy.service` (HTTPS TLS reverse proxy): **~25–40 MB RSS**
- `peridot-refresher.service` (6-hour oneshot, runs ~5 seconds): **~45 MB peak** (`MemoryMax=256M`)
- **Total expected steady-state RSS: < 250 MB** (out of 2,048 MB RAM).
- **Disk usage:** ~250 MB repo + `node_modules`, journald capped at `200M` / `14 days` (`journald-peridot.conf`), SQLite WAL < 10 MB (< 3 GB total of 50 GB SSD).

---

## 2. Service Topology & Privilege Boundaries

```
Internet (HTTPS 443 / HTTP 80->443 redirect ONLY via UFW)
  │
  ▼
Caddy (/etc/caddy/Caddyfile, automatic Let's Encrypt TLS, Cache-Control: no-store)
  ├── GET  /v1/status     ──▶ 127.0.0.1:8789  peridot-control.service   (ZERO keys, InaccessiblePaths=/etc/peridot)
  ├── POST /v1/control    ──▶ 127.0.0.1:8789  peridot-control.service   (Exact Origin + JSON <=16KB + EIP-191 sig)
  ├── GET  /v1/health     ──▶ 127.0.0.1:8788  peridot-runner.service    (Aggregate health only)
  ├── GET  /v1/jobs       ──▶ 127.0.0.1:8788  peridot-runner.service    (Requires Authorization: Bearer <TOKEN>)
  ├── GET  /v1/decisions  ──▶ 127.0.0.1:8788  peridot-runner.service    (Requires Authorization: Bearer <TOKEN>)
  ├── GET  /v1/activity   ──▶ 127.0.0.1:8788  peridot-runner.service    (Requires Authorization: Bearer <TOKEN>)
  └── Everything else     ──▶ 404 / 403 fail-closed JSON

Timer (every 6h, no listening port):
  peridot-refresher.timer ──▶ peridot-refresher.service (/etc/peridot/deployer.key, 1952 mock prices only)
```

### Strict Key & Route Isolation Invariants
1. **Zero-key control plane (`peridot-control.service`, `127.0.0.1:8789`):** Runs with `InaccessiblePaths=/etc/peridot /var/lib/peridot-runner/automation`. Has zero transaction client and cannot read either key file at the OS mount-namespace level.
2. **Sole bounded execution & nonce plane (`peridot-runner.service`, `127.0.0.1:8788`):** Runs with `RUNNER_CHAIN_ID=1952`, pinned `RUNNER_OPERATOR_ADDRESS=0x2c7E78e47deBC84eFac28D336f98d54b4c1FCE88`, mode-`0600` `/etc/peridot/d9-operator.key`, and `InaccessiblePaths=-/etc/peridot/deployer.key`. Never run `services/keeper/` concurrently.
3. **Price refresher (`peridot-refresher.service` + `.timer`):** Runs oneshot every 6 hours with mode-`0600` `/etc/peridot/deployer.key` (`0x8C17…5D67`) and `InaccessiblePaths=-/etc/peridot/d9-operator.key /var/lib/peridot-runner`. Calls only `setPrice(asset, <unchanged on-chain price>)` on chain `1952`.
4. **Caddy reverse-proxy auth model (aligned with `apps/web` `c17e147`):**
   - `SENTINEL_RUNNER_URL` (Vercel `/api/runner/status` & `/api/runner/control`) and `SENTINEL_AUTOMATION_RUNNER_URL` (Vercel `/api/runner/health`) share the same HTTPS proxy origin via path-based routing, keeping both `8788` and `8789` strictly loopback-only.
   - `GET /v1/status` and `GET /v1/health` return ONLY aggregate non-sensitive telemetry (chainId, heartbeatAt, job/enrollment counts, rpcHeadBlock — zero addresses or keys) and accept plain HTTPS `GET` from Vercel serverless route handlers.
   - `POST /v1/control` requires exact `Origin: https://peridot-sentinel-testnet.vercel.app`, `Content-Type: application/json`, body `<= 16 KB`, and origin-bound, single-use EIP-191 wallet signature verification inside `web-control.mjs`.
   - `GET /v1/jobs`, `GET /v1/decisions`, and `GET /v1/activity` expose job schedules, account/operator addresses, and decision audit logs and **strictly require** `Authorization: Bearer <SENTINEL_RUNNER_TOKEN>` (`403` otherwise). Caddy strips `Authorization` before proxying upstream and scrubs it from structured logs.
   - **Optional full-site Bearer lock:** Once `apps/web/src/lib/runner-upstream.ts` attaches `Authorization: Bearer ${process.env.SENTINEL_RUNNER_TOKEN}` to all outbound fetches, uncomment the `@site_unauthorized` block in `/etc/caddy/Caddyfile` and reload Caddy.

---

## 3. Step-by-Step Deployment Procedure (Founder)

> **Safety Rule:** NEVER touch, resize, reboot, or reuse SSH keys from any existing DigitalOcean droplets. Always provision `sentinel-testnet-runner-01` as a brand-new, isolated droplet with its own dedicated SSH keypair.

### Step 1 — Generate a Dedicated SSH Key on Your Mac
```sh
ssh-keygen -t ed25519 \
  -f ~/.ssh/sentinel_testnet_runner_01 \
  -C "sentinel-testnet-runner-01"
chmod 600 ~/.ssh/sentinel_testnet_runner_01
chmod 644 ~/.ssh/sentinel_testnet_runner_01.pub
cat ~/.ssh/sentinel_testnet_runner_01.pub
```

### Step 2 — Provision the Droplet & DNS Record (DigitalOcean Console)
1. In the DigitalOcean Console, click **Create → Droplets** (do **not** modify any existing droplet).
2. Select:
   - **Region:** Frankfurt (`fra1`)
   - **Image:** Ubuntu 24.04 (LTS) x64
   - **Size:** Basic → Regular → **2 GB / 1 CPU / 50 GB SSD**
   - **Authentication:** SSH Key → **New SSH Key** → paste `~/.ssh/sentinel_testnet_runner_01.pub` (disable password auth).
   - **Hostname:** `sentinel-testnet-runner-01`
3. Note the new droplet's public IPv4 address (`<DROPLET_IP>`).
4. Create a DNS **`A` record** pointing your dedicated subdomain (e.g. `testnet-runner.<your-domain>`) to `<DROPLET_IP>` with DNS-only / grey-cloud routing so Caddy can complete Let's Encrypt HTTP-01 TLS issuance directly on ports `80`/`443`.
5. Verify DNS propagation before starting Caddy:
   ```sh
   dig +short A testnet-runner.<your-domain>
   ```

### Step 3 — Transfer Repository & Run Idempotent Bootstrap
From your Mac (inside `/Users/joshua/Peridot/OKX/peridot-xlayer`):
```sh
# Option A: transfer the exact verified local workspace (excludes local build/state/secrets)
rsync -avz --delete \
  --exclude '.git' \
  --exclude 'node_modules' \
  --exclude 'apps/web/.next' \
  --exclude '.state' \
  --exclude '*.key' \
  --exclude '.env*' \
  -e "ssh -i ~/.ssh/sentinel_testnet_runner_01" \
  ./ root@<DROPLET_IP>:/opt/peridot-xlayer/
```

SSH into the droplet and run `bootstrap.sh`:
```sh
ssh -i ~/.ssh/sentinel_testnet_runner_01 root@<DROPLET_IP>
sudo bash /opt/peridot-xlayer/ops/testnet-droplet/bootstrap.sh
```
`bootstrap.sh` installs Node 22, Caddy, UFW (`22/tcp`, `80/tcp`, `443/tcp` ONLY), creates user `peridot`, creates mode-`0700` `/etc/peridot` and `/var/lib/peridot-runner`, applies journald caps, installs all systemd units and `Caddyfile.template`, builds `@peridot/chain-config`, and validates syntax — **without starting any service**.

### Step 4 — Mandatory Dual-Network Key Isolation Preflight (Fail-Closed Gate)
Run `preflight-testnet-keys.mjs` **before** placing any key material on the droplet. It takes **public addresses only** and fails closed (`exit 1`) if either signer has `balance > 0` or `nonce > 0` on X Layer Mainnet (`196`), or lacks test-OKB gas on X Layer Testnet (`1952`):

```sh
node /opt/peridot-xlayer/ops/testnet-droplet/preflight-testnet-keys.mjs \
  --deployer=0x8C1741a53d5FB97D74C1d105b0fbFbb4740d5D67 \
  --operator=0x2c7E78e47deBC84eFac28D336f98d54b4c1FCE88
```
- **Required result:** `RESULT: PASS` and exit code `0`.
- If this command exits `1`, **STOP immediately**. Do not copy keys onto the droplet until the failure is resolved.

### Step 5 — Place Testnet-Only Keys (`0600`) & Active Campaign Manifest
Still on the droplet as `root`:
```sh
# 1. Place the revocable Testnet 1952 operator key (0x2c7E...CE88)
( umask 077 && : > /etc/peridot/d9-operator.key )
nano /etc/peridot/d9-operator.key   # paste 0x-prefixed 64-hex key, save

# 2. Place the Testnet 1952 oracle deployer key (0x8C17...5D67)
( umask 077 && : > /etc/peridot/deployer.key )
nano /etc/peridot/deployer.key      # paste 0x-prefixed 64-hex key, save

# 3. Copy the active judge campaign manifest (from repo checkout)
install -m 0640 -o root -g peridot \
  /opt/peridot-xlayer/deployments/session7/1952/judge-02/manifest.json \
  /etc/peridot/campaigns/judge-02.json

# 4. Enforce strict ownership & permissions
chown peridot:peridot /etc/peridot /etc/peridot/campaigns /etc/peridot/d9-operator.key /etc/peridot/deployer.key
chmod 0700 /etc/peridot /etc/peridot/campaigns
chmod 0600 /etc/peridot/d9-operator.key /etc/peridot/deployer.key

# Verify exact permissions (must be 600 peridot:peridot for both keys)
stat -c '%a %U:%G %n' /etc/peridot /etc/peridot/d9-operator.key /etc/peridot/deployer.key /etc/peridot/campaigns/judge-02.json
```

### Step 6 — Configure Caddy Environment & Reverse Proxy
Generate a strong 256-bit bearer token and configure `/etc/caddy/peridot-caddy.env`:
```sh
RUNNER_TOKEN="$(openssl rand -hex 32)"
printf 'SAVE THIS TOKEN IN TESTNET VERCEL (SENTINEL_RUNNER_TOKEN): %s\n' "${RUNNER_TOKEN}"

( umask 077 && cat > /etc/caddy/peridot-caddy.env <<EOF
SENTINEL_RUNNER_DOMAIN=testnet-runner.<your-domain>
SENTINEL_RUNNER_APP_ORIGIN=https://peridot-sentinel-testnet.vercel.app
SENTINEL_RUNNER_TOKEN=${RUNNER_TOKEN}
ACME_EMAIL=<ops-email@your-domain>
EOF
)
chown root:root /etc/caddy/peridot-caddy.env
chmod 0600 /etc/caddy/peridot-caddy.env

# Confirm /etc/peridot-config/control.env matches the exact Testnet Vercel origin
cat /etc/peridot-config/control.env

# Install active Caddyfile and validate with real env
cp /etc/caddy/Caddyfile.template /etc/caddy/Caddyfile
(
  set -a
  source /etc/caddy/peridot-caddy.env
  set +a
  caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile
)
```

### Step 7 — Start Services & Verify Price Refresher
```sh
# 1. Start the zero-key control plane, bounded execution plane, 6-hour refresher timer, and Caddy
systemctl enable --now \
  peridot-control.service \
  peridot-runner.service \
  peridot-refresher.timer \
  caddy.service

# 2. Trigger one immediate refresher run and inspect output (expect 4 shared + 2 judge-02 lines)
systemctl start peridot-refresher.service
journalctl -u peridot-refresher -n 25 --no-pager

# 3. Check all service states & timers
systemctl status --no-pager peridot-control.service peridot-runner.service caddy.service
systemctl list-timers peridot-refresher.timer --no-pager
```

### Step 8 — Local & Public HTTPS Health + Hardening Verification
On the droplet:
```sh
# Confirm 8788 and 8789 are bound STRICTLY to 127.0.0.1 (never 0.0.0.0 or [::])
ss -tlnp | grep -E ':(80|443|8788|8789)\b'

# Confirm UFW exposes ONLY 22, 80, 443
ufw status numbered

# Loopback checks
curl -fsS http://127.0.0.1:8789/v1/status | jq
curl -fsS http://127.0.0.1:8788/v1/health | jq
```

From your Mac (verifying TLS, route allowlist, `Cache-Control: no-store`, and bearer enforcement):
```sh
DOMAIN="testnet-runner.<your-domain>"
TOKEN="<your-64-hex-char-SENTINEL_RUNNER_TOKEN>"

# 1. Public aggregate telemetry (used by Vercel /api/runner/status and /api/runner/health) -> 200
curl -i -s "https://${DOMAIN}/v1/status"
curl -i -s "https://${DOMAIN}/v1/health"

# 2. Audit/job endpoints WITHOUT bearer token -> MUST return 403 + Cache-Control: no-store
curl -i -s "https://${DOMAIN}/v1/jobs"
curl -i -s "https://${DOMAIN}/v1/decisions?limit=5"

# 3. Audit/job endpoints WITH bearer token -> MUST return 200 + Cache-Control: no-store
curl -fsS -H "Authorization: Bearer ${TOKEN}" "https://${DOMAIN}/v1/jobs" | jq
curl -fsS -H "Authorization: Bearer ${TOKEN}" "https://${DOMAIN}/v1/decisions?limit=5" | jq

# 4. Non-allowlisted path -> MUST return 404
curl -i -s "https://${DOMAIN}/v1/unknown"

# 5. Control endpoint with wrong Origin -> MUST return 403
curl -i -s -X POST -H "Content-Type: application/json" -H "Origin: https://evil.example" \
  -d '{"action":"challenge"}' "https://${DOMAIN}/v1/control"

# 6. Confirm private ports are unreachable externally (must time out / fail)
curl -m 3 "http://<DROPLET_IP>:8788/v1/health" || echo "GOOD: 8788 blocked"
curl -m 3 "http://<DROPLET_IP>:8789/v1/status" || echo "GOOD: 8789 blocked"
```

---

## 4. Exact Vercel Environment Variables (Strict Testnet / Mainnet Separation)

### Testnet Vercel Project (`https://peridot-sentinel-testnet.vercel.app`) — Production Env
Configure **all** of these as **server-side** environment variables (only `NEXT_PUBLIC_PERIDOT_ENV_LOCK` is public):

| Variable | Value | Scope / Purpose |
|---|---|---|
| `NEXT_PUBLIC_PERIDOT_ENV_LOCK` | `testnet` | Locks UI & browser storage namespace to `peridot-1952:*` |
| `SENTINEL_DEPLOYMENT_ENV` | `testnet` | Server-side environment guard |
| `SENTINEL_RUNNER_URL` | `https://testnet-runner.<your-domain>` | Zero-key control plane origin (`/v1/status` & `/v1/control` → `127.0.0.1:8789`) |
| `SENTINEL_AUTOMATION_RUNNER_URL` | `https://testnet-runner.<your-domain>` | Bounded execution runner origin (`/v1/health` → `127.0.0.1:8788`) |
| `SENTINEL_RUNNER_STATUS_ENABLED` | `true` | Enables live `/api/runner/status` & `/api/runner/health` reporting |
| `SENTINEL_RUNNER_WEB_CONTROL` | `1` | Enables signed EIP-191 owner controls at `/api/runner/control` |
| `SENTINEL_RUNNER_APP_ORIGIN` | `https://peridot-sentinel-testnet.vercel.app` | Exact origin matched by Vercel, Caddy, and `web-control.mjs` |
| `SENTINEL_RUNNER_TOKEN` | `<64-hex-char secret>` | **Server-only** (NEVER `NEXT_PUBLIC_*`); matches `/etc/caddy/peridot-caddy.env` for authenticated audit access and future full-site bearer lock |

### Mainnet Vercel Project (`https://peridot-sentinel.vercel.app`) — HARD SEPARATION REMINDER
> **CRITICAL:** The Mainnet Vercel project MUST **NEVER** point at `sentinel-testnet-runner-01`.
> - Keep `NEXT_PUBLIC_PERIDOT_ENV_LOCK=mainnet` and `SENTINEL_DEPLOYMENT_ENV=mainnet`.
> - Leave `SENTINEL_RUNNER_URL`, `SENTINEL_AUTOMATION_RUNNER_URL`, `SENTINEL_RUNNER_STATUS_ENABLED`, `SENTINEL_RUNNER_WEB_CONTROL`, `SENTINEL_RUNNER_APP_ORIGIN`, and `SENTINEL_RUNNER_TOKEN` **UNSET**.
> - Verify after every deploy that `GET https://peridot-sentinel.vercel.app/api/runner/status` returns `{"state":"disabled","ownerControls":false}` and `POST /api/runner/control` returns `503`.

---

## 5. 9-Point Hosted Automation Live Acceptance Checklist (`1952`)

Run all 9 checks against the live Testnet Vercel app (`https://peridot-sentinel-testnet.vercel.app`) and `sentinel-testnet-runner-01` before declaring hosted automation live. Record tx hashes, block numbers, and JSON snapshots as release evidence.

| # | Acceptance Check | Verification Action | Required Pass Criteria |
|---|---|---|---|
| **1** | **Enrollment** | From Testnet Vercel UI, connect owner wallet, request challenge (`POST /api/runner/control`), sign origin-bound EIP-191 message, and confirm enrollment. Also register the bounded execution job on `peridot-runner` via CLI (`register-job --kind=v2-bounded-swap` or `v1-auto-repay`). | `peridot-control` returns `status: "monitoring"` with valid `portfolioHash`; `GET /v1/jobs` (with Bearer token) lists the job in `state: "active"` on `chainId: 1952`. |
| **2** | **Heartbeat** | Query `GET https://peridot-sentinel-testnet.vercel.app/api/runner/status` and `/api/runner/health` twice, ~20 seconds apart. | Both return HTTP `200`, `chainId: 1952`, advancing `heartbeatAt` timestamps, and non-null `rpcHeadBlock`. UI displays fresh live heartbeat (not stale/disabled). |
| **3** | **Scheduled Evaluation** | **Close the browser completely** and wait >= 2 job intervals. Query `GET /v1/decisions?jobId=<id>&limit=10` (with Bearer token). | At least 2 new scheduled evaluation rows appear with timestamps strictly after browser close and advancing `blockNumber`. |
| **4** | **Genuine No-Op** | Observe a scheduled tick when the on-chain trigger is NOT satisfied (e.g., healthy LTV or condition unmet). | Decision record logs genuine `no-action` / `no-op` with on-chain observed state, `txHash: null`, and zero broadcast transactions. |
| **5** | **Headless Authorized Transaction** | With browser still closed, an active bounded grant for operator `0x2c7E…CE88`, fresh mock oracle prices, and a satisfied deterministic trigger, wait for the next scheduled tick. | `peridot-runner` passes pre-sign checks (chain `1952`, `operator !== owner()`, fresh oracle, `eth_call` simulation, gas `<= 1 gwei`, dual-RPC nonce parity), persists `pending_txs`, and broadcasts a signed legacy tx (`value: 0`). |
| **6** | **Confirmed Receipt** | Inspect `GET /v1/decisions?jobId=<id>&limit=5` and verify the tx hash on X Layer Testnet RPC/explorer. | Transaction mined with `receiptStatus: "success"`, non-null `txHash` & `blockNumber`, and accurate `beforeAfter` balance/budget deltas within granted limits. |
| **7** | **Owner Revocation** | Re-open browser with owner wallet and execute on-chain `revokeGrant` (or `revokeAllOperators`) on the Sentinel account. | Revocation transaction confirms on X Layer Testnet `1952` (`status: 1`). |
| **8** | **Runner Halt** | Wait 1–2 evaluation ticks after revocation confirmation, then check `GET /v1/jobs` and `GET /v1/decisions`. | `peridot-runner` automatically transitions `job.state` to `"revoked"`, records a decision citing revoked on-chain authority, and stops scheduling further executions (never extends grants). |
| **9** | **Post-Revocation Rejection** | Wait >= 2 additional intervals and confirm zero new broadcasts; verify on-chain that any operator call for the revoked grant reverts. | Zero new operator txs broadcast; on-chain `eth_call` from `0x2c7E…CE88` reverts with unauthorized/revoked operator error (`OperatorNotAuthorized` / equivalent). |

---

## 6. Judge Campaign Rolling Renewal & Recovery Procedures

### Rolling Renewal (`judge-02` → `judge-03` / `judge-0N`)
Mock prices expire after 24 hours; `peridot-refresher.timer` refreshes any quote older than 12 hours every 6 hours. When rotating to a new campaign:
```sh
# 1. Copy the new campaign manifest from Mac to the droplet
scp -i ~/.ssh/sentinel_testnet_runner_01 \
  deployments/session7/1952/judge-03/manifest.json \
  root@<DROPLET_IP>:/etc/peridot/campaigns/judge-03.json

# 2. On the droplet: fix permissions & point peridot-refresher.service at the new manifest
ssh -i ~/.ssh/sentinel_testnet_runner_01 root@<DROPLET_IP> <<'EOF'
chown root:peridot /etc/peridot/campaigns/judge-03.json
chmod 0640 /etc/peridot/campaigns/judge-03.json
sed -i 's|judge-02\.json|judge-03.json|g' /etc/systemd/system/peridot-refresher.service
systemctl daemon-reload
systemctl start peridot-refresher.service
journalctl -u peridot-refresher -n 20 --no-pager
EOF
```
Confirm the journal output prints all **4 shared** feeds plus **`jWOKB (judge-03)`** and **`jUSDC (judge-03)`** with fresh ages (expired campaigns are automatically skipped by `refresh.mjs`).

### Crash, Restart & Stuck-Transaction Recovery
- **Normal restart / crash recovery:** Both `peridot-control.service` and `peridot-runner.service` use SQLite WAL + `Restart=on-failure` (`RestartSec=5`, `TimeoutStopSec=30`). On startup, `peridot-runner.service` automatically reconciles any entry in `pending_txs` against both `testrpc.xlayer.tech` and `xlayertestrpc.okx.com` before evaluating or signing any new transaction.
- **Inspecting a `paused-after-revert` job:**
  ```sh
  sudo -u peridot RUNNER_CHAIN_ID=1952 RUNNER_STATE_DIR=/var/lib/peridot-runner/automation \
    node /opt/peridot-xlayer/services/automation-runner/src/cli.mjs status
  ```
  Investigate the revert reason in `recentDecisions` before resuming (`resume-job --id=<jobId>`). Never blindly resume a reverting job.
- **Emergency stop (immediate halt of all testnet signing):**
  ```sh
  systemctl stop peridot-runner.service peridot-refresher.timer
  ```
  Remember: stopping the droplet halts local polling/execution, but revoking on-chain financial authority always requires the owner's confirmed `revokeGrant` / `revokeAllOperators` transaction on chain `1952`.
- **Post-hackathon decommission:**
  ```sh
  systemctl disable --now peridot-control.service peridot-runner.service peridot-refresher.timer caddy.service
  shred -u /etc/peridot/d9-operator.key /etc/peridot/deployer.key /etc/caddy/peridot-caddy.env
  ```
  Then destroy `sentinel-testnet-runner-01` in the DigitalOcean Console and remove the DNS `A` record.
