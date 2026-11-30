// Keeps the public testnet (1952) demo's mock prices fresh (timestamps only). Testnet only. (DECISIONS D26)
//
// It does exactly one kind of thing: for explicitly allowlisted (oracle, asset) pairs on chain 1952,
// if the on-chain quote is older than REFRESH_AFTER, it calls setPrice(asset, <the price already on chain>)
// from the pinned oracle owner. Values never change.
// It refuses to run on any chain but 1952, refuses if the signer is not the pinned owner, caps gas at 1 gwei,
// and skips expired judge campaigns unless --include-expired is explicitly passed.
//
//   PERIDOT_TESTNET_KEY_FILE=/etc/peridot/deployer.key node refresh.mjs                          # 4 shared public feeds
//   PERIDOT_TESTNET_KEY_FILE=/etc/peridot/deployer.key \
//     PERIDOT_CAMPAIGN_MANIFESTS=deployments/session7/1952/judge-02/manifest.json \
//     node refresh.mjs                                                                         # shared + active campaign
//   node refresh.mjs --check --campaigns=deployments/session7/1952/judge-01/manifest.json      # read-only check
//   node refresh.mjs --check --allowlist=/etc/peridot/extra-pairs.json                         # explicit allowlist file
//
// The key is read from a file (mode 600) and never printed. Output: one line per pair, transaction hashes only.
import { readFileSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createPublicClient, createWalletClient, http, parseAbi, defineChain, formatGwei, getAddress, isAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";

export const CHAIN_ID = 1952;
export const RPCS = ["https://testrpc.xlayer.tech", "https://xlayertestrpc.okx.com"];
export const OWNER = "0x8C1741a53d5FB97D74C1d105b0fbFbb4740d5D67";
export const SHARED_PAIRS = Object.freeze([
  { name: "mWOKB (v2 swap venue)", oracle: "0x0386eA8906A1CB9Fa34C7a4A2433F5CEAB5210c8", asset: "0x3a5F909912c4adbEE8776264E6b9faD130321b26", source: "shared" },
  { name: "mUSDC (v2 swap venue)", oracle: "0x0386eA8906A1CB9Fa34C7a4A2433F5CEAB5210c8", asset: "0x3A6cb8BEdc251C37dc8258a27575127990A67E95", source: "shared" },
  { name: "MockCollateral (v1 market)", oracle: "0x2257293155CF9a52590BA289E599F9Adf297ac57", asset: "0xe1dA369f92596c3c10c353E200c05343C9F19c92", source: "shared" },
  { name: "MockDebt (v1 market)", oracle: "0x2257293155CF9a52590BA289E599F9Adf297ac57", asset: "0x0D5042F66e5D3Cb3CF3ce708F82208707e2B0dd9", source: "shared" },
]);
export const MAX_GAS_PRICE = 1_000_000_000n; // 1 gwei; testnet normally charges about 0.02

const CAMPAIGN_RE = /^[a-z][a-z0-9-]{0,39}$/;
const abi = parseAbi([
  "function quotes(address) view returns (uint192 price, uint64 updatedAt)",
  "function owner() view returns (address)",
  "function setPrice(address asset, uint256 priceWad)",
]);
const chain = defineChain({ id: CHAIN_ID, name: "X Layer testnet", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: RPCS } } });
const log = (line) => console.log(`${new Date().toISOString()} ${line}`);

export function validateChainId(actualChainId) {
  if (Number(actualChainId) !== CHAIN_ID) {
    throw Error(`refusing non-testnet chainId ${actualChainId}; only X Layer testnet (${CHAIN_ID}) is permitted`);
  }
}

function requireAddress(value, label) {
  if (typeof value !== "string" || !isAddress(value)) {
    throw Error(`invalid EVM address for ${label}`);
  }
  return getAddress(value);
}

function parseOptionalUnix(value, label) {
  if (value === undefined || value === null) return null;
  const text = String(value);
  if (!/^(?:0|[1-9][0-9]{0,18})$/.test(text)) {
    throw Error(`invalid unix timestamp for ${label}`);
  }
  return BigInt(text);
}

/**
 * Parse a judge campaign manifest (deployments/session7/1952/<campaign>/manifest.json)
 * and return its dedicated (mockOracle, jWOKB/jUSDC) pairs, enforcing chain 1952, pinned owner,
 * and grant expiry guard.
 */
export function parseCampaignManifest(manifest, { nowSeconds = BigInt(Math.floor(Date.now() / 1000)), includeExpired = false } = {}) {
  if (!manifest || typeof manifest !== "object") throw Error("campaign manifest must be a JSON object");
  validateChainId(manifest.chainId);
  if (manifest.profile !== "public-testnet") throw Error(`campaign manifest profile must be "public-testnet"`);
  if (typeof manifest.campaign !== "string" || !CAMPAIGN_RE.test(manifest.campaign)) {
    throw Error("invalid campaign slug in manifest");
  }
  const deployer = requireAddress(manifest.deployer, `${manifest.campaign}.deployer`);
  if (deployer.toLowerCase() !== OWNER.toLowerCase()) {
    throw Error(`campaign ${manifest.campaign} deployer ${deployer} does not match pinned oracle owner ${OWNER}`);
  }
  const oracle = requireAddress(manifest.contracts?.mockOracle, `${manifest.campaign}.contracts.mockOracle`);
  const mockWokb = requireAddress(manifest.contracts?.mockWokb, `${manifest.campaign}.contracts.mockWokb`);
  const mockUsdc = requireAddress(manifest.contracts?.mockUsdc, `${manifest.campaign}.contracts.mockUsdc`);
  const swapExpiry = parseOptionalUnix(manifest.grants?.swap?.expiry, `${manifest.campaign}.grants.swap.expiry`);

  if (swapExpiry !== null && swapExpiry <= nowSeconds && !includeExpired) {
    return {
      campaign: manifest.campaign,
      skippedExpired: true,
      expiry: swapExpiry,
      pairs: [],
    };
  }

  return {
    campaign: manifest.campaign,
    skippedExpired: false,
    expiry: swapExpiry,
    pairs: [
      { name: `jWOKB (${manifest.campaign})`, oracle, asset: mockWokb, source: `campaign:${manifest.campaign}`, expiresAt: swapExpiry },
      { name: `jUSDC (${manifest.campaign})`, oracle, asset: mockUsdc, source: `campaign:${manifest.campaign}`, expiresAt: swapExpiry },
    ],
  };
}

/**
 * Parse an explicit JSON allowlist file:
 * { "chainId": 1952, "pairs": [{ "name": "...", "oracle": "0x...", "asset": "0x...", "expiresAt": 1796800000 }] }
 */
export function parseAllowlist(data, { nowSeconds = BigInt(Math.floor(Date.now() / 1000)), includeExpired = false } = {}) {
  if (!data || typeof data !== "object") throw Error("allowlist must be a JSON object");
  validateChainId(data.chainId);
  if (!Array.isArray(data.pairs)) throw Error("allowlist must contain a pairs array");
  const active = [];
  const skipped = [];
  for (const [idx, entry] of data.pairs.entries()) {
    if (!entry || typeof entry !== "object") throw Error(`allowlist.pairs[${idx}] must be an object`);
    if (typeof entry.name !== "string" || entry.name.trim().length === 0 || entry.name.length > 80) {
      throw Error(`allowlist.pairs[${idx}].name must be a non-empty string`);
    }
    const oracle = requireAddress(entry.oracle, `allowlist.pairs[${idx}].oracle`);
    const asset = requireAddress(entry.asset, `allowlist.pairs[${idx}].asset`);
    const expiresAt = parseOptionalUnix(entry.expiresAt, `allowlist.pairs[${idx}].expiresAt`);
    if (expiresAt !== null && expiresAt <= nowSeconds && !includeExpired) {
      skipped.push({ name: entry.name.trim(), oracle, asset, expiresAt });
      continue;
    }
    active.push({ name: entry.name.trim(), oracle, asset, source: "allowlist", expiresAt });
  }
  return { pairs: active, skipped };
}

export function loadAllowlistedPairs({
  campaignPaths = [],
  allowlistPath = null,
  nowSeconds = BigInt(Math.floor(Date.now() / 1000)),
  includeExpired = false,
} = {}) {
  const combined = [...SHARED_PAIRS];
  const skipped = [];

  for (const filePath of campaignPaths) {
    const manifest = JSON.parse(readFileSync(filePath, "utf8"));
    const parsed = parseCampaignManifest(manifest, { nowSeconds, includeExpired });
    if (parsed.skippedExpired) {
      skipped.push({ kind: "campaign", name: parsed.campaign, expiry: parsed.expiry });
    } else {
      combined.push(...parsed.pairs);
    }
  }

  if (allowlistPath) {
    const data = JSON.parse(readFileSync(allowlistPath, "utf8"));
    const parsed = parseAllowlist(data, { nowSeconds, includeExpired });
    combined.push(...parsed.pairs);
    for (const item of parsed.skipped) {
      skipped.push({ kind: "allowlist", name: item.name, expiry: item.expiresAt });
    }
  }

  // Deduplicate by (oracle, asset) while preserving order
  const seen = new Set();
  const pairs = [];
  for (const pair of combined) {
    const key = `${pair.oracle.toLowerCase()}:${pair.asset.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push(pair);
  }
  return { pairs, skipped };
}

export function selectDuePairs(observations, refreshAfterSeconds) {
  const due = [];
  for (const obs of observations) {
    if (obs.price === 0n) throw Error(`${obs.name} has no price on chain; refusing to invent one`);
    if (obs.age >= refreshAfterSeconds) due.push(obs);
  }
  return due;
}

function parseCliArgs(argv, env) {
  const checkOnly = argv.includes("--check");
  const includeExpired = argv.includes("--include-expired");
  const campaignFlag = argv.find((a) => a.startsWith("--campaigns="))?.slice("--campaigns=".length) ?? env.PERIDOT_CAMPAIGN_MANIFESTS ?? "";
  const campaignPaths = campaignFlag.split(",").map((s) => s.trim()).filter(Boolean);
  const allowlistPath = argv.find((a) => a.startsWith("--allowlist="))?.slice("--allowlist=".length) ?? env.PERIDOT_PRICE_ALLOWLIST ?? null;
  const refreshAfter = BigInt(env.REFRESH_AFTER_SECONDS ?? 12 * 3600);
  return { checkOnly, includeExpired, campaignPaths, allowlistPath: allowlistPath || null, refreshAfter };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2), process.env);
  let client = null;
  for (const url of RPCS) {
    const candidate = createPublicClient({ chain, transport: http(url, { timeout: 15_000, retryCount: 2 }) });
    try {
      const id = await candidate.getChainId();
      if (id === CHAIN_ID) {
        client = candidate;
        break;
      }
    } catch {}
  }
  if (!client) throw Error("no X Layer testnet (1952) RPC reachable");
  validateChainId(await client.getChainId());

  const block = await client.getBlock({ blockTag: "latest" });
  const { pairs, skipped } = loadAllowlistedPairs({
    campaignPaths: opts.campaignPaths,
    allowlistPath: opts.allowlistPath,
    nowSeconds: block.timestamp,
    includeExpired: opts.includeExpired,
  });

  for (const item of skipped) {
    const iso = item.expiry !== null ? new Date(Number(item.expiry) * 1000).toISOString() : "unknown";
    log(`skipped expired ${item.kind} ${item.name} (expired at ${iso})`);
  }

  const observations = [];
  for (const pair of pairs) {
    const [price, updatedAt] = await client.readContract({ address: pair.oracle, abi, functionName: "quotes", args: [pair.asset] });
    const age = block.timestamp - BigInt(updatedAt);
    log(`${pair.name}: price ${price} age ${age}s${age >= opts.refreshAfter ? " -> due" : ""}`);
    observations.push({ ...pair, price, updatedAt: BigInt(updatedAt), age });
  }
  const due = selectDuePairs(observations, opts.refreshAfter);
  if (opts.checkOnly || due.length === 0) return;

  const file = process.env.PERIDOT_TESTNET_KEY_FILE;
  if (!file) throw Error("set PERIDOT_TESTNET_KEY_FILE");
  const mode = statSync(file).mode & 0o777;
  if (mode & 0o077) throw Error("the key file must not be readable by group or others (chmod 600)");
  let key = readFileSync(file, "utf8").trim();
  if (!key.startsWith("0x")) key = `0x${key}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw Error("the key file does not hold one 32-byte hex key");
  const account = privateKeyToAccount(key);
  key = null;
  if (account.address.toLowerCase() !== OWNER.toLowerCase()) throw Error("the key is not the pinned testnet oracle owner");
  const wallet = createWalletClient({ account, chain, transport: http(client.transport.url) });

  for (const pair of due) {
    const owner = await client.readContract({ address: pair.oracle, abi, functionName: "owner" });
    if (owner.toLowerCase() !== OWNER.toLowerCase()) throw Error(`${pair.name}: oracle owner changed; refusing`);
    const gasPrice = await client.getGasPrice();
    if (gasPrice > MAX_GAS_PRICE) throw Error(`gas price ${formatGwei(gasPrice)} gwei is above the 1 gwei cap; not sending`);
    const hash = await wallet.writeContract({ address: pair.oracle, abi, functionName: "setPrice", args: [pair.asset, pair.price], gas: 80_000n });
    const receipt = await client.waitForTransactionReceipt({ hash, timeout: 120_000 });
    log(`${pair.name}: refreshed at unchanged price, tx ${hash} status ${receipt.status}`);
    if (receipt.status !== "success") throw Error(`${pair.name}: refresh reverted`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    log(`ERROR ${String(error?.shortMessage ?? error?.message ?? error).split("\n")[0]}`);
    process.exit(1);
  });
}
