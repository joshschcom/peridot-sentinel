#!/usr/bin/env bash
# Peridot Sentinel — Idempotent Ubuntu 24.04 Bootstrap for sentinel-testnet-runner-01
# Scope: X Layer Testnet (1952) ONLY — DigitalOcean Basic 1 vCPU / 2 GB RAM / 50 GB SSD (fra1)
#
# What this script does:
#   1. Installs Node.js 22 (NodeSource), Caddy (official apt repo), UFW, jq, unattended-upgrades.
#   2. Configures UFW to allow ONLY 22/tcp, 80/tcp, 443/tcp (8788 and 8789 stay loopback-only).
#   3. Creates unprivileged system user `peridot` with nologin shell.
#   4. Creates mode-0700 /etc/peridot (keys + campaigns) and /var/lib/peridot-runner (SQLite state),
#      plus mode-0750 /etc/peridot-config (non-secret control.env).
#   5. Installs bounded journald retention (/etc/systemd/journald.conf.d/peridot.conf).
#   6. Installs systemd units + Caddyfile.template + Caddy env drop-in.
#   7. Builds workspace dependencies if the repo checkout is present at REPO_DIR.
#   8. Validates bash/node/Caddy/systemd syntax WITHOUT starting or enabling services.
#
# Safety invariant:
#   NEVER starts peridot-control, peridot-runner, peridot-refresher, or caddy until
#   keys are placed with mode 0600 and `preflight-testnet-keys.mjs` exits 0.

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="${PERIDOT_REPO_DIR:-/opt/peridot-xlayer}"
APP_ORIGIN_DEFAULT="${SENTINEL_RUNNER_APP_ORIGIN:-https://peridot-sentinel-testnet.vercel.app}"

log() {
  printf '[bootstrap] %s\n' "$*"
}

fail() {
  printf '[bootstrap] ERROR: %s\n' "$*" >&2
  exit 1
}

# ---------------------------------------------------------------------------
# 1. Pre-checks (root + Ubuntu 24.04)
# ---------------------------------------------------------------------------
if [[ "${EUID}" -ne 0 ]]; then
  fail "Run this script as root (e.g. sudo bash ops/testnet-droplet/bootstrap.sh)."
fi

if [[ ! -r /etc/os-release ]]; then
  fail "/etc/os-release not found; Ubuntu 24.04 LTS is required."
fi

# shellcheck disable=SC1091
source /etc/os-release
if [[ "${ID:-}" != "ubuntu" || "${VERSION_ID:-}" != "24.04" ]]; then
  log "WARNING: Expected Ubuntu 24.04 LTS, detected ${PRETTY_NAME:-unknown}. Proceeding cautiously."
fi

export DEBIAN_FRONTEND=noninteractive

# ---------------------------------------------------------------------------
# 2. Base packages
# ---------------------------------------------------------------------------
log "Installing base OS packages..."
apt-get update -y
apt-get install -y --no-install-recommends \
  curl \
  ca-certificates \
  gnupg \
  ufw \
  jq \
  debian-keyring \
  debian-archive-keyring \
  apt-transport-https \
  unattended-upgrades

# ---------------------------------------------------------------------------
# 3. Node.js 22.x (NodeSource; Ubuntu 24.04 apt ships Node 18 which lacks node:sqlite)
# ---------------------------------------------------------------------------
need_node=1
if command -v node >/dev/null 2>&1; then
  node_major="$(node -p 'process.versions.node.split(".")[0]')"
  node_minor="$(node -p 'process.versions.node.split(".")[1]')"
  if [[ "${node_major}" -gt 22 ]] || [[ "${node_major}" -eq 22 && "${node_minor}" -ge 13 ]]; then
    log "Node.js $(node -v) already satisfies >= 22.13.0."
    need_node=0
  fi
fi

if [[ "${need_node}" -eq 1 ]]; then
  log "Installing Node.js 22.x from NodeSource..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
  log "Installed Node.js $(node -v)."
fi

node_major="$(node -p 'process.versions.node.split(".")[0]')"
node_minor="$(node -p 'process.versions.node.split(".")[1]')"
if [[ "${node_major}" -lt 22 ]] || [[ "${node_major}" -eq 22 && "${node_minor}" -lt 13 ]]; then
  fail "Node.js >= 22.13.0 is required for node:sqlite (found $(node -v))."
fi

# ---------------------------------------------------------------------------
# 4. Caddy (official apt repo) — do NOT start until configured
# ---------------------------------------------------------------------------
if ! command -v caddy >/dev/null 2>&1; then
  log "Installing Caddy from official apt repository..."
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
    > /etc/apt/sources.list.d/caddy-stable.list
  chmod 0644 /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
  log "Installed $(caddy version)."
else
  log "Caddy already installed: $(caddy version)."
fi

# Keep Caddy stopped if operator has not yet provisioned /etc/caddy/peridot-caddy.env
if [[ ! -f /etc/caddy/peridot-caddy.env ]]; then
  systemctl stop caddy.service 2>/dev/null || true
  systemctl disable caddy.service 2>/dev/null || true
fi

# ---------------------------------------------------------------------------
# 5. UFW firewall: 22/tcp, 80/tcp, 443/tcp ONLY (8788 & 8789 stay 127.0.0.1)
# ---------------------------------------------------------------------------
log "Configuring UFW firewall (22/tcp, 80/tcp, 443/tcp ONLY)..."
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp comment 'SSH'
ufw allow 80/tcp comment 'Caddy HTTP ACME and HTTPS redirect'
ufw allow 443/tcp comment 'Caddy HTTPS reverse proxy'
ufw --force enable
ufw status verbose

# ---------------------------------------------------------------------------
# 6. Dedicated unprivileged system user & strict directory permissions
# ---------------------------------------------------------------------------
if ! id -u peridot >/dev/null 2>&1; then
  log "Creating system user 'peridot'..."
  useradd \
    --system \
    --no-create-home \
    --home-dir /var/lib/peridot-runner \
    --shell /usr/sbin/nologin \
    peridot
else
  log "System user 'peridot' already exists."
fi

log "Configuring /etc/peridot (0700), /etc/peridot-config (0750), and /var/lib/peridot-runner (0700)..."
install -d -m 0700 -o peridot -g peridot /etc/peridot
install -d -m 0700 -o peridot -g peridot /etc/peridot/campaigns
install -d -m 0750 -o root -g peridot /etc/peridot-config
install -d -m 0700 -o peridot -g peridot /var/lib/peridot-runner
install -d -m 0700 -o peridot -g peridot /var/lib/peridot-runner/control
install -d -m 0700 -o peridot -g peridot /var/lib/peridot-runner/automation

if [[ ! -f /etc/peridot-config/control.env ]]; then
  cat > /etc/peridot-config/control.env <<EOF
# Non-secret config for peridot-control.service (ZERO signing keys)
SENTINEL_RUNNER_APP_ORIGIN=${APP_ORIGIN_DEFAULT}
EOF
  chown root:peridot /etc/peridot-config/control.env
  chmod 0640 /etc/peridot-config/control.env
  log "Created /etc/peridot-config/control.env (0640 root:peridot)."
else
  log "Preserving existing /etc/peridot-config/control.env."
fi

# ---------------------------------------------------------------------------
# 7. Journald retention caps (200M / 14 days)
# ---------------------------------------------------------------------------
log "Installing journald retention drop-in..."
install -d -m 0755 -o root -g root /etc/systemd/journald.conf.d
install -m 0644 -o root -g root \
  "${SCRIPT_DIR}/systemd/journald-peridot.conf" \
  /etc/systemd/journald.conf.d/peridot.conf
systemctl restart systemd-journald

# ---------------------------------------------------------------------------
# 8. Systemd units (install only — DO NOT enable or start yet)
# ---------------------------------------------------------------------------
log "Installing Peridot systemd units (not starting yet)..."
for unit in \
  peridot-control.service \
  peridot-runner.service \
  peridot-refresher.service \
  peridot-refresher.timer; do
  install -m 0644 -o root -g root \
    "${SCRIPT_DIR}/systemd/${unit}" \
    "/etc/systemd/system/${unit}"
done

# ---------------------------------------------------------------------------
# 9. Caddyfile template + systemd EnvironmentFile drop-in
# ---------------------------------------------------------------------------
log "Installing Caddyfile.template and systemd EnvironmentFile drop-in..."
install -d -m 0755 -o root -g root /etc/caddy
install -m 0644 -o root -g root \
  "${SCRIPT_DIR}/Caddyfile.template" \
  /etc/caddy/Caddyfile.template

install -d -m 0755 -o root -g root /etc/systemd/system/caddy.service.d
cat > /etc/systemd/system/caddy.service.d/peridot-env.conf <<'EOF'
[Service]
EnvironmentFile=/etc/caddy/peridot-caddy.env
EOF
chmod 0644 /etc/systemd/system/caddy.service.d/peridot-env.conf

if [[ ! -f /etc/caddy/peridot-caddy.env.example ]]; then
  cat > /etc/caddy/peridot-caddy.env.example <<EOF
# Copy to /etc/caddy/peridot-caddy.env (chmod 0600, chown root:root) and fill real values.
SENTINEL_RUNNER_DOMAIN=testnet-runner.example.com
SENTINEL_RUNNER_APP_ORIGIN=${APP_ORIGIN_DEFAULT}
# Generate with: openssl rand -hex 32
SENTINEL_RUNNER_TOKEN=REPLACE_WITH_64_HEX_CHAR_SECRET
ACME_EMAIL=ops@example.com
EOF
  chown root:root /etc/caddy/peridot-caddy.env.example
  chmod 0600 /etc/caddy/peridot-caddy.env.example
fi

systemctl daemon-reload

# ---------------------------------------------------------------------------
# 10. Install Node workspace dependencies & build @peridot/chain-config if repo present
# ---------------------------------------------------------------------------
if [[ -f "${REPO_DIR}/package.json" ]]; then
  log "Installing pinned Node dependencies in ${REPO_DIR}..."
  (
    cd "${REPO_DIR}"
    npm ci
    npm run build -w @peridot/chain-config
  )
  if [[ -f "${REPO_DIR}/ops/price-refresher/package.json" ]]; then
    log "Installing ops/price-refresher dependencies..."
    npm --prefix "${REPO_DIR}/ops/price-refresher" install --omit=dev
  fi
  chown -R root:peridot "${REPO_DIR}"
  chmod -R g+rX,o-w "${REPO_DIR}"
else
  log "NOTE: ${REPO_DIR}/package.json not found yet. Transfer repository to ${REPO_DIR}, then re-run bootstrap.sh."
fi

# ---------------------------------------------------------------------------
# 11. Syntax validation (without starting any service)
# ---------------------------------------------------------------------------
log "Validating script, Caddyfile, and systemd unit syntax..."

node --check "${SCRIPT_DIR}/preflight-testnet-keys.mjs"

if [[ -f "${REPO_DIR}/services/runner/cli.mjs" ]]; then
  node --check "${REPO_DIR}/services/runner/cli.mjs"
fi
if [[ -f "${REPO_DIR}/services/automation-runner/src/cli.mjs" ]]; then
  node --check "${REPO_DIR}/services/automation-runner/src/cli.mjs"
fi
if [[ -f "${REPO_DIR}/ops/price-refresher/refresh.mjs" ]]; then
  node --check "${REPO_DIR}/ops/price-refresher/refresh.mjs"
fi

# Validate Caddyfile.template with synthetic validation-only env vars in a subshell.
(
  export SENTINEL_RUNNER_DOMAIN="testnet-runner.example.com"
  export SENTINEL_RUNNER_APP_ORIGIN="${APP_ORIGIN_DEFAULT}"
  export SENTINEL_RUNNER_TOKEN="0000000000000000000000000000000000000000000000000000000000000000"
  export ACME_EMAIL="ops@example.com"
  caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile.template >/dev/null
)
log "Caddyfile.template syntax validated OK."

systemd-analyze verify \
  /etc/systemd/system/peridot-control.service \
  /etc/systemd/system/peridot-runner.service \
  /etc/systemd/system/peridot-refresher.service \
  /etc/systemd/system/peridot-refresher.timer
log "Systemd units verified OK."

cat <<EOF

===============================================================================
Bootstrap complete — NO services were started (fail-closed by design).

Required manual steps before starting any service:
  1. Place mode-0600 testnet-ONLY keys (owned by peridot:peridot):
       - /etc/peridot/d9-operator.key  (revocable operator 0x2c7E...CE88)
       - /etc/peridot/deployer.key     (testnet oracle owner 0x8C17...5D67)
  2. Copy active judge campaign manifest:
       - /etc/peridot/campaigns/judge-02.json (0640 root:peridot or 0600 peridot:peridot)
  3. Run the dual-network key isolation preflight check (MUST exit 0):
       node ${REPO_DIR}/ops/testnet-droplet/preflight-testnet-keys.mjs
  4. Configure /etc/caddy/peridot-caddy.env (chmod 0600, root:root) and install:
       cp /etc/caddy/Caddyfile.template /etc/caddy/Caddyfile
       set -a && source /etc/caddy/peridot-caddy.env && set +a
       caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile
  5. Enable & start services (see docs/TESTNET_DROPLET_DEPLOYMENT.md):
       systemctl enable --now peridot-control.service peridot-runner.service peridot-refresher.timer caddy.service
===============================================================================
EOF
