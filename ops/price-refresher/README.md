# Testnet price refresher (DigitalOcean)

_DECISIONS D26. Maintained by Ops & Release Verification._

The public testnet demo reads four shared mock prices: two for the v2 swap venue (`mWOKB`, `mUSDC`) and two for the v1 market (`MockCollateral`, `MockDebt`). Each active judge campaign (`judge-01`, `judge-02`, ...) also deploys its own dedicated `mockOracle` with two mock prices (`jWOKB`, `jUSDC`). Every mock price expires after **24 hours**. Once expired, swaps are refused with `QuoteExpired` and new borrows are denied.

`refresh.mjs` keeps them fresh. Every 6 hours it checks their age; any price older than 12 hours is re-set to the **same value already on chain**.

## Scope of the script
- It runs on **X Layer testnet 1952 only**. Mainnet is impossible: it refuses any other chain ID, and the key is testnet-only.
- It calls only `setPrice(asset, <current on-chain price>)` on explicitly allowlisted `(oracle, asset)` pairs.
- Optional campaign manifests (`--campaigns=...` or `PERIDOT_CAMPAIGN_MANIFESTS=...`) and optional explicit allowlist files (`--allowlist=...` or `PERIDOT_PRICE_ALLOWLIST=...`) are strictly validated for `chainId === 1952`, pinned deployer `0x8C17…5D67`, valid EVM addresses, and grant expiry (expired campaigns are automatically skipped unless `--include-expired` is passed).
- It refuses if the key isn't the oracle owner `0x8C17…5D67`, if an oracle's owner changed, if a price is zero, or if gas is above 1 gwei.
- Each refresh costs about `0.000001` test OKB. The deployer holds about `0.19` test OKB, which lasts for years.

**Why the server holds the deployer key.** The oracles' owner is immutable, so a narrower key isn't possible. The deployer also owns the other testnet demo contracts. If the server were compromised, someone could disrupt the **testnet** demo, but they could not touch mainnet or any real funds. Keep the server minimal: SSH-key login only and nothing else running.

## One-time setup on a fresh Ubuntu droplet (founder)
Run as root on the droplet (Note: Ubuntu 24.04 default `apt` ships Node 18; install **Node 22 from NodeSource** so `node >= 20` is satisfied):

```sh
apt-get update && apt-get install -y curl ca-certificates gnupg
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
node -v   # must be >= v20 (e.g. v22.x)
useradd --system --create-home --home-dir /opt/peridot-refresher --shell /usr/sbin/nologin peridot
mkdir -p /etc/peridot/campaigns && chmod 700 /etc/peridot
```

From your Mac, in the repository root, copy the refresher files (and active judge campaign manifest once `judge-02` is created):

```sh
scp ops/price-refresher/refresh.mjs ops/price-refresher/package.json root@<droplet-ip>:/opt/peridot-refresher/
# Optional: include the active judge campaign manifest (replace judge-02 on each renewal)
scp deployments/session7/1952/judge-02/manifest.json root@<droplet-ip>:/etc/peridot/campaigns/judge-02.json
```

Back on the droplet, as root:

```sh
cd /opt/peridot-refresher && npm install --omit=dev && chown -R peridot:peridot /opt/peridot-refresher
( umask 077 && : > /etc/peridot/deployer.key ) && nano /etc/peridot/deployer.key
#   paste the TESTNET deployer key (the contents of $PERIDOT_KEY_DIR/deployer.key on your Mac), save
chown -R peridot:peridot /etc/peridot
chmod 700 /etc/peridot /etc/peridot/campaigns
chmod 600 /etc/peridot/deployer.key
chmod 644 /etc/peridot/campaigns/*.json 2>/dev/null || true
```

Install the service and timer, still as root:

```sh
cat > /etc/systemd/system/peridot-refresher.service <<'EOF'
[Unit]
Description=Peridot testnet mock-price refresher (chain 1952)
After=network-online.target
[Service]
Type=oneshot
User=peridot
WorkingDirectory=/opt/peridot-refresher
Environment=PERIDOT_TESTNET_KEY_FILE=/etc/peridot/deployer.key
# Uncomment/update after creating judge-02 (or later judge-0N campaigns):
# Environment=PERIDOT_CAMPAIGN_MANIFESTS=/etc/peridot/campaigns/judge-02.json
ExecStart=/usr/bin/node /opt/peridot-refresher/refresh.mjs
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
EOF
cat > /etc/systemd/system/peridot-refresher.timer <<'EOF'
[Unit]
Description=Run the Peridot testnet price refresher every 6 hours
[Timer]
OnBootSec=2min
OnUnitActiveSec=6h
Persistent=true
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload && systemctl enable --now peridot-refresher.timer
systemctl start peridot-refresher.service && journalctl -u peridot-refresher -n 20 --no-pager
```

The last command should print four lines with ages (plus two lines for `jWOKB`/`jUSDC` when `PERIDOT_CAMPAIGN_MANIFESTS` is configured and unexpired). Any price that was due also prints a `refreshed … tx 0x…` line.

## Checking & Testing
- **Unit tests (offline):** `node --test ops/price-refresher/refresh.test.mjs`
- **From anywhere, read-only (shared + judge campaign):**
  ```sh
  node ops/price-refresher/refresh.mjs --check --campaigns=deployments/session7/1952/judge-01/manifest.json
  ```
- **On the droplet:**
  - `systemctl list-timers peridot-refresher.timer` shows the next run.
  - `journalctl -u peridot-refresher` shows the history. Only transaction hashes are logged, never the key.
- **Rotating to a new judge campaign (`judge-02`, `judge-03`, ...):**
  Copy the new `manifest.json` to `/etc/peridot/campaigns/judge-0N.json`, update `PERIDOT_CAMPAIGN_MANIFESTS` in `/etc/systemd/system/peridot-refresher.service`, then run `systemctl daemon-reload && systemctl start peridot-refresher.service`.
- **Turning it off after judging:** `systemctl disable --now peridot-refresher.timer`. Then delete `/etc/peridot/deployer.key`, or destroy the droplet.
