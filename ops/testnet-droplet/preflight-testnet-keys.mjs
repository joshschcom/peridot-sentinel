#!/usr/bin/env node
/**
 * Peridot Sentinel — Testnet (1952) Key Isolation & Gas Preflight Check
 *
 * Read-only safety gate to run BEFORE starting any hosted testnet daemon on
 * `sentinel-testnet-runner-01`. Takes PUBLIC addresses only — never reads,
 * accepts, or prints private keys.
 *
 * Fails CLOSED (exit 1) if:
 *   - Any argument resembles a 32-byte private key
 *   - Any address is invalid, zero, or deployer === operator
 *   - Either RPC fails to respond, errors, or returns the wrong eth_chainId
 *   - Any testnet signer has balance > 0 OR nonce > 0 (latest or pending) on
 *     X Layer Mainnet (chainId 196)
 *   - Any testnet signer has balance === 0 OR balance < --min-testnet-gas-wei
 *     on X Layer Testnet (chainId 1952)
 *
 * Usage:
 *   node ops/testnet-droplet/preflight-testnet-keys.mjs \
 *     --deployer=0x8C1741a53d5FB97D74C1d105b0fbFbb4740d5D67 \
 *     --operator=0x2c7E78e47deBC84eFac28D336f98d54b4c1FCE88
 */

const MAINNET_CHAIN_ID = 196n;
const TESTNET_CHAIN_ID = 1952n;

const DEFAULT_MAINNET_RPC = "https://rpc.xlayer.tech";
const DEFAULT_TESTNET_RPC = "https://testrpc.xlayer.tech";
const DEFAULT_DEPLOYER = "0x8C1741a53d5FB97D74C1d105b0fbFbb4740d5D67";
const DEFAULT_OPERATOR = "0x2c7E78e47deBC84eFac28D336f98d54b4c1FCE88";
const DEFAULT_MIN_TESTNET_GAS_WEI = 1_000_000_000_000_000n; // 0.001 test-OKB
const DEFAULT_TIMEOUT_MS = 15_000;

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const PRIVATE_KEY_RE = /(?:^|=|:)(?:0x)?[0-9a-fA-F]{64}$/;

const HELP = `Usage: node ops/testnet-droplet/preflight-testnet-keys.mjs [options]

Read-only dual-network key isolation check (public addresses ONLY; never pass private keys).

Options:
  --deployer=0x...             Testnet deployer/refresher address (default: ${DEFAULT_DEPLOYER})
  --operator=0x...             Testnet revocable operator address (default: ${DEFAULT_OPERATOR})
  --extra=label:0x...          Optional additional testnet signer to check (repeatable)
  --min-testnet-gas-wei=WEI    Minimum required test-OKB gas on 1952 (default: ${DEFAULT_MIN_TESTNET_GAS_WEI} = 0.001 OKB)
  --mainnet-rpc=URL            X Layer Mainnet (196) HTTPS RPC (default: ${DEFAULT_MAINNET_RPC})
  --testnet-rpc=URL            X Layer Testnet (1952) HTTPS RPC (default: ${DEFAULT_TESTNET_RPC})
  --timeout-ms=MS              Per-RPC request timeout in ms (default: ${DEFAULT_TIMEOUT_MS})
  --json                       Emit machine-readable JSON output
  --help                       Show this help text
`;

function rejectPrivateKeyArgs(argv) {
  for (const arg of argv) {
    if (PRIVATE_KEY_RE.test(arg)) {
      throw new Error(
        "REFUSED: an argument resembles a 32-byte private key. Pass PUBLIC addresses only (0x + 40 hex chars)."
      );
    }
  }
}

function validateAddress(value, label) {
  if (typeof value !== "string" || !ADDRESS_RE.test(value)) {
    throw new Error(`Invalid EVM address for ${label}: expected 0x + 40 hex characters.`);
  }
  if (value.toLowerCase() === ZERO_ADDRESS) {
    throw new Error(`Zero address is forbidden for ${label}.`);
  }
  return value;
}

function validateHttpsRpc(urlText, label) {
  let parsed;
  try {
    parsed = new URL(urlText);
  } catch {
    throw new Error(`Malformed URL for ${label}.`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`${label} must use https:// (got ${parsed.protocol}).`);
  }
  return parsed.href;
}

function parseArgs(argv) {
  rejectPrivateKeyArgs(argv);

  if (argv.includes("--help") || argv.includes("-h")) {
    return { help: true };
  }

  let deployer = DEFAULT_DEPLOYER;
  let operator = DEFAULT_OPERATOR;
  let mainnetRpc = DEFAULT_MAINNET_RPC;
  let testnetRpc = DEFAULT_TESTNET_RPC;
  let minTestnetGasWei = DEFAULT_MIN_TESTNET_GAS_WEI;
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  let jsonOutput = false;
  const extras = [];

  for (const arg of argv) {
    if (arg === "--json") {
      jsonOutput = true;
    } else if (arg.startsWith("--deployer=")) {
      deployer = arg.slice("--deployer=".length);
    } else if (arg.startsWith("--operator=")) {
      operator = arg.slice("--operator=".length);
    } else if (arg.startsWith("--mainnet-rpc=")) {
      mainnetRpc = arg.slice("--mainnet-rpc=".length);
    } else if (arg.startsWith("--testnet-rpc=")) {
      testnetRpc = arg.slice("--testnet-rpc=".length);
    } else if (arg.startsWith("--min-testnet-gas-wei=")) {
      const raw = arg.slice("--min-testnet-gas-wei=".length);
      if (!/^[0-9]+$/.test(raw)) {
        throw new Error("--min-testnet-gas-wei must be a non-negative integer in wei.");
      }
      minTestnetGasWei = BigInt(raw);
    } else if (arg.startsWith("--timeout-ms=")) {
      const raw = arg.slice("--timeout-ms=".length);
      if (!/^[0-9]+$/.test(raw) || Number(raw) < 1000 || Number(raw) > 120_000) {
        throw new Error("--timeout-ms must be an integer between 1000 and 120000.");
      }
      timeoutMs = Number(raw);
    } else if (arg.startsWith("--extra=")) {
      const spec = arg.slice("--extra=".length);
      const colonIdx = spec.indexOf(":");
      if (colonIdx <= 0) {
        throw new Error("--extra must use format label:0x<40-hex-address>.");
      }
      const label = spec.slice(0, colonIdx).trim();
      const addr = spec.slice(colonIdx + 1).trim();
      if (!/^[a-zA-Z0-9_-]{1,32}$/.test(label)) {
        throw new Error(`Invalid --extra label "${label}".`);
      }
      extras.push({ label, address: validateAddress(addr, `extra:${label}`) });
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  deployer = validateAddress(deployer, "deployer");
  operator = validateAddress(operator, "operator");
  if (deployer.toLowerCase() === operator.toLowerCase()) {
    throw new Error(
      "SECURITY VIOLATION: deployer and operator addresses MUST be distinct (never reuse deployer/owner as automation operator)."
    );
  }

  mainnetRpc = validateHttpsRpc(mainnetRpc, "mainnet-rpc");
  testnetRpc = validateHttpsRpc(testnetRpc, "testnet-rpc");

  const signers = [
    { label: "deployer", address: deployer },
    { label: "operator", address: operator },
    ...extras,
  ];

  return {
    help: false,
    signers,
    mainnetRpc,
    testnetRpc,
    minTestnetGasWei,
    timeoutMs,
    jsonOutput,
  };
}

let rpcSeq = 1;
async function rpcCall(rpcUrl, method, params, timeoutMs) {
  const id = rpcSeq++;
  const response = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`RPC HTTP ${response.status} from ${rpcUrl} on ${method}`);
  }
  const body = await response.json();
  if (body?.error) {
    throw new Error(`RPC error from ${rpcUrl} on ${method}: ${body.error.message ?? JSON.stringify(body.error)}`);
  }
  if (typeof body?.result !== "string" || !/^0x[0-9a-fA-F]+$/.test(body.result)) {
    throw new Error(`Invalid hex result from ${rpcUrl} on ${method}`);
  }
  return BigInt(body.result);
}

function formatEther(wei) {
  const whole = wei / 1_000_000_000_000_000_000n;
  const frac = (wei % 1_000_000_000_000_000_000n).toString().padStart(18, "0").slice(0, 6);
  return `${whole}.${frac}`;
}

async function verifyChainId(rpcUrl, expectedChainId, label, timeoutMs) {
  const actual = await rpcCall(rpcUrl, "eth_chainId", [], timeoutMs);
  if (actual !== expectedChainId) {
    throw new Error(
      `${label} RPC ${rpcUrl} returned chainId ${actual}, expected ${expectedChainId}. Refusing to continue.`
    );
  }
  return actual;
}

async function checkSigner(signer, opts) {
  const [
    mainnetBalanceLatest,
    mainnetBalancePending,
    mainnetNonceLatest,
    mainnetNoncePending,
    testnetBalanceLatest,
    testnetNonceLatest,
  ] = await Promise.all([
    rpcCall(opts.mainnetRpc, "eth_getBalance", [signer.address, "latest"], opts.timeoutMs),
    rpcCall(opts.mainnetRpc, "eth_getBalance", [signer.address, "pending"], opts.timeoutMs),
    rpcCall(opts.mainnetRpc, "eth_getTransactionCount", [signer.address, "latest"], opts.timeoutMs),
    rpcCall(opts.mainnetRpc, "eth_getTransactionCount", [signer.address, "pending"], opts.timeoutMs),
    rpcCall(opts.testnetRpc, "eth_getBalance", [signer.address, "latest"], opts.timeoutMs),
    rpcCall(opts.testnetRpc, "eth_getTransactionCount", [signer.address, "latest"], opts.timeoutMs),
  ]);

  const reasons = [];

  if (mainnetBalanceLatest > 0n || mainnetBalancePending > 0n) {
    reasons.push(
      `MAINNET_FUNDS_DETECTED: signer has non-zero balance on X Layer Mainnet 196 (latest=${formatEther(mainnetBalanceLatest)} OKB, pending=${formatEther(mainnetBalancePending)} OKB)`
    );
  }
  if (mainnetNonceLatest > 0n || mainnetNoncePending > 0n) {
    reasons.push(
      `MAINNET_ACTIVITY_DETECTED: signer has non-zero nonce on X Layer Mainnet 196 (latest=${mainnetNonceLatest}, pending=${mainnetNoncePending})`
    );
  }
  if (testnetBalanceLatest === 0n) {
    reasons.push("TESTNET_GAS_EMPTY: signer has 0 test-OKB on X Layer Testnet 1952");
  } else if (testnetBalanceLatest < opts.minTestnetGasWei) {
    reasons.push(
      `TESTNET_GAS_LOW: signer has ${formatEther(testnetBalanceLatest)} test-OKB on 1952 (< minimum ${formatEther(opts.minTestnetGasWei)} test-OKB)`
    );
  }

  return {
    label: signer.label,
    address: signer.address,
    pass: reasons.length === 0,
    mainnet196: {
      balanceLatestWei: mainnetBalanceLatest.toString(),
      balancePendingWei: mainnetBalancePending.toString(),
      balanceLatestOkb: formatEther(mainnetBalanceLatest),
      nonceLatest: mainnetNonceLatest.toString(),
      noncePending: mainnetNoncePending.toString(),
    },
    testnet1952: {
      balanceLatestWei: testnetBalanceLatest.toString(),
      balanceLatestOkb: formatEther(testnetBalanceLatest),
      nonceLatest: testnetNonceLatest.toString(),
    },
    reasons,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(HELP);
    return;
  }

  const checkedAt = new Date().toISOString();

  // Fail closed unless both RPC endpoints confirm their exact expected chain IDs.
  const [mainnetChainId, testnetChainId] = await Promise.all([
    verifyChainId(opts.mainnetRpc, MAINNET_CHAIN_ID, "Mainnet", opts.timeoutMs),
    verifyChainId(opts.testnetRpc, TESTNET_CHAIN_ID, "Testnet", opts.timeoutMs),
  ]);

  const results = await Promise.all(opts.signers.map((signer) => checkSigner(signer, opts)));
  const allPassed = results.every((r) => r.pass);

  const report = {
    checkedAt,
    pass: allPassed,
    minTestnetGasWei: opts.minTestnetGasWei.toString(),
    rpcs: {
      mainnet: { url: opts.mainnetRpc, chainId: Number(mainnetChainId) },
      testnet: { url: opts.testnetRpc, chainId: Number(testnetChainId) },
    },
    signers: results,
  };

  if (opts.jsonOutput) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`[preflight-testnet-keys] ${checkedAt}`);
    console.log(`  Mainnet RPC (196):  ${opts.mainnetRpc} [verified chainId=${mainnetChainId}]`);
    console.log(`  Testnet RPC (1952): ${opts.testnetRpc} [verified chainId=${testnetChainId}]`);
    console.log(`  Min 1952 gas floor: ${formatEther(opts.minTestnetGasWei)} test-OKB (${opts.minTestnetGasWei} wei)`);
    console.log("");
    for (const r of results) {
      const badge = r.pass ? "PASS" : "FAIL";
      console.log(`  [${badge}] ${r.label} (${r.address})`);
      console.log(
        `         Mainnet 196 : balance=${r.mainnet196.balanceLatestOkb} OKB (pending=${formatEther(BigInt(r.mainnet196.balancePendingWei))}), nonce=${r.mainnet196.nonceLatest} (pending=${r.mainnet196.noncePending})`
      );
      console.log(
        `         Testnet 1952: balance=${r.testnet1952.balanceLatestOkb} test-OKB, nonce=${r.testnet1952.nonceLatest}`
      );
      for (const reason of r.reasons) {
        console.log(`         REASON: ${reason}`);
      }
    }
    console.log("");
    if (allPassed) {
      console.log("RESULT: PASS — All testnet signers are isolated from Mainnet 196 (0 balance, 0 nonce) and funded for gas on Testnet 1952.");
    } else {
      console.error("RESULT: FAIL CLOSED — Do NOT place keys on this droplet or start services until every failure above is resolved.");
    }
  }

  if (!allPassed) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`[preflight-testnet-keys] FATAL (fail closed): ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
