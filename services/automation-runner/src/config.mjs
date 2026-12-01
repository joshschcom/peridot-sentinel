import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAddress, isAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

export const MAINNET_CHAIN_ID = 196;
export const TESTNET_CHAIN_ID = 1952;
export const LOCAL_TEST_CHAIN_ID = 31337;

export const FORBIDDEN_DEPLOYER_OWNER = getAddress('0x8C1741a53d5FB97D74C1d105b0fbFbb4740d5D67');

export const OFFICIAL_TESTNET_RPCS = Object.freeze([
  'https://testrpc.xlayer.tech',
  'https://xlayertestrpc.okx.com'
]);

export const OFFICIAL_TESTNET_RPC_HOSTS = Object.freeze([
  'testrpc.xlayer.tech',
  'xlayertestrpc.okx.com'
]);

export const LOOPBACK_HOSTS = Object.freeze(['127.0.0.1', 'localhost', '[::1]', '::1']);

export const ORACLE_MAX_AGE_SEC = 86400;
export const POLICY_MAX_SLIPPAGE_BPS = 100;
export const DEFAULT_MAX_GAS_PRICE_WEI = 1_000_000_000n; // 1 gwei
export const DEFAULT_MAX_FEE_WEI = 1_000_000_000_000_000n; // 0.001 OKB
export const DEFAULT_LEASE_TTL_MS = 60_000;
export const DEFAULT_MAX_RETRIES = 3;

export const V1_REPAY_BIT = 1 << 3; // REPAY = 3 -> bitmask 8
export const V2_SWAP_OP = 5;

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SERVICE_ROOT = fileURLToPath(new URL('../', import.meta.url));

/**
 * Hard chain isolation guard.
 * Allows X Layer Testnet (1952) and optionally local Anvil test chain (31337)
 * ONLY when allowLocalTest is explicitly true.
 * ALWAYS refuses X Layer Mainnet (196).
 */
export function assertAllowedChainId(chainId, { allowLocalTest = false } = {}) {
  const numeric = Number(chainId);
  if (!Number.isSafeInteger(numeric)) {
    throw new Error(`UNSUPPORTED_CHAIN: invalid chainId ${String(chainId)}`);
  }
  if (numeric === MAINNET_CHAIN_ID) {
    throw new Error(
      'MAINNET_FORBIDDEN: chainId 196 (X Layer Mainnet) is strictly refused by Peridot Automation Runner'
    );
  }
  if (numeric === TESTNET_CHAIN_ID) {
    return TESTNET_CHAIN_ID;
  }
  if (numeric === LOCAL_TEST_CHAIN_ID && allowLocalTest === true) {
    return LOCAL_TEST_CHAIN_ID;
  }
  throw new Error(
    `UNSUPPORTED_CHAIN: chainId ${numeric} is not permitted (allowed: 1952${allowLocalTest ? ', 31337' : ''})`
  );
}

export function assertAllowedRpcUrl(rpcUrl, chainId, { allowLocalTest = false } = {}) {
  const checkedChainId = assertAllowedChainId(chainId, { allowLocalTest });
  let parsed;
  try {
    parsed = new URL(rpcUrl);
  } catch {
    throw new Error(`INVALID_RPC_URL: malformed URL`);
  }
  if (checkedChainId === TESTNET_CHAIN_ID) {
    if (parsed.protocol !== 'https:' || !OFFICIAL_TESTNET_RPC_HOSTS.includes(parsed.hostname)) {
      throw new Error(
        `UNTRUSTED_TESTNET_RPC: chain 1952 requires official HTTPS RPC (${OFFICIAL_TESTNET_RPC_HOSTS.join(', ')})`
      );
    }
    return parsed.href;
  }
  if (!LOOPBACK_HOSTS.includes(parsed.hostname)) {
    throw new Error('UNTRUSTED_LOCAL_RPC: local test chain 31337 requires loopback RPC');
  }
  return parsed.href;
}

export function assertLoopbackHost(host) {
  if (!LOOPBACK_HOSTS.includes(host)) {
    throw new Error(`UNSAFE_HTTP_BIND: read-only API must bind to loopback (got ${host})`);
  }
  return host;
}

export function assertAllowedOperatorAddress(address, accountOwner = null) {
  if (!address || !isAddress(address)) {
    throw new Error('INVALID_OPERATOR_ADDRESS: expected valid EVM address');
  }
  const normalized = getAddress(address);
  if (normalized === FORBIDDEN_DEPLOYER_OWNER) {
    throw new Error(
      'FORBIDDEN_OPERATOR_IDENTITY: deployer/owner address cannot be used as automation operator'
    );
  }
  if (accountOwner && isAddress(accountOwner) && normalized === getAddress(accountOwner)) {
    throw new Error(
      'FORBIDDEN_OPERATOR_IDENTITY: Sentinel account owner cannot be used as automation operator'
    );
  }
  return normalized;
}

/**
 * Loads the dedicated testnet-only operator signer from RUNNER_OPERATOR_KEY_FILE
 * (strictly requiring mode 0600/0400 with zero group/world permissions) or
 * KEEPER_TESTNET_OPERATOR_KEY fallback. Never prints or includes key material in errors.
 */
export function loadOperatorSigner({
  keyFile,
  envKey,
  expectedAddress = null,
  chainId = TESTNET_CHAIN_ID,
  allowLocalTest = false
} = {}) {
  assertAllowedChainId(chainId, { allowLocalTest });
  let rawKey = null;

  if (keyFile) {
    const stat = statSync(keyFile);
    if (!stat.isFile()) {
      throw new Error('KEY_FILE_INVALID: operator key path is not a regular file');
    }
    if ((stat.mode & 0o077) !== 0) {
      throw new Error(
        'KEY_FILE_PERMISSIONS_UNSAFE: RUNNER_OPERATOR_KEY_FILE must have mode 0600 or 0400 (no group/other bits)'
      );
    }
    rawKey = readFileSync(keyFile, 'utf8').trim();
  } else if (envKey) {
    rawKey = String(envKey).trim();
  } else {
    return null;
  }

  if (!/^0x[0-9a-fA-F]{64}$/.test(rawKey)) {
    throw new Error('INVALID_OPERATOR_KEY: key must be a 32-byte 0x-prefixed hex private key');
  }

  const account = privateKeyToAccount(rawKey);
  const address = assertAllowedOperatorAddress(account.address);

  if (expectedAddress && getAddress(expectedAddress) !== address) {
    throw new Error('OPERATOR_KEY_MISMATCH: loaded key does not match configured operator address');
  }

  return Object.freeze({
    address,
    account
  });
}

function readJson(relativePath) {
  return JSON.parse(readFileSync(resolve(REPO_ROOT, relativePath), 'utf8'));
}

export function loadTestnetManifests() {
  const v1 = readJson('packages/chain-config/deployments/1952.json');
  const v2 = readJson('packages/chain-config/expansion/deployments/1952.json');
  const v2Abis = {
    SentinelAccountV2: readJson('packages/chain-config/expansion/abi/SentinelAccountV2.json'),
    SentinelAccountFactoryV2: readJson('packages/chain-config/expansion/abi/SentinelAccountFactoryV2.json'),
    SinglePoolSwapAdapter: readJson('packages/chain-config/expansion/abi/SinglePoolSwapAdapter.json'),
    ExecutionPolicy: readJson('packages/chain-config/expansion/abi/ExecutionPolicy.json')
  };
  if (v1.chainId !== TESTNET_CHAIN_ID || v2.chainId !== TESTNET_CHAIN_ID) {
    throw new Error('MANIFEST_CHAIN_MISMATCH: expected X Layer Testnet 1952 manifests');
  }
  return Object.freeze({ v1, v2, v2Abis });
}

function parseInteger(raw, fallback, min, max, name) {
  const value = raw === undefined || raw === '' ? fallback : Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`INVALID_CONFIG: ${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function parseBigInt(raw, fallback, min, name) {
  const value = raw === undefined || raw === '' ? fallback : BigInt(raw);
  if (value < min) {
    throw new Error(`INVALID_CONFIG: ${name} must be >= ${min}`);
  }
  return value;
}

export function loadRunnerConfig(env = process.env, argv = []) {
  const allowLocalTest = env.RUNNER_ALLOW_LOCAL_TEST === '1';
  const chainId = assertAllowedChainId(env.RUNNER_CHAIN_ID ?? TESTNET_CHAIN_ID, { allowLocalTest });

  const defaultPrimary = chainId === TESTNET_CHAIN_ID ? OFFICIAL_TESTNET_RPCS[0] : 'http://127.0.0.1:8545';
  const defaultWitness = chainId === TESTNET_CHAIN_ID ? OFFICIAL_TESTNET_RPCS[1] : null;

  const primaryRpcUrl = assertAllowedRpcUrl(env.RUNNER_RPC_PRIMARY ?? defaultPrimary, chainId, { allowLocalTest });
  const witnessRpcUrl =
    env.RUNNER_RPC_WITNESS === 'none'
      ? null
      : env.RUNNER_RPC_WITNESS
        ? assertAllowedRpcUrl(env.RUNNER_RPC_WITNESS, chainId, { allowLocalTest })
        : defaultWitness
          ? assertAllowedRpcUrl(defaultWitness, chainId, { allowLocalTest })
          : null;

  const host = assertLoopbackHost(env.RUNNER_HOST ?? '127.0.0.1');
  const port = parseInteger(env.RUNNER_PORT, 8788, 0, 65535, 'RUNNER_PORT');
  const tickMs = parseInteger(env.RUNNER_TICK_MS, 5000, 100, 3_600_000, 'RUNNER_TICK_MS');
  const maxRetries = parseInteger(env.RUNNER_MAX_RETRIES, DEFAULT_MAX_RETRIES, 0, 3, 'RUNNER_MAX_RETRIES');
  const leaseTtlMs = parseInteger(env.RUNNER_LEASE_TTL_MS, DEFAULT_LEASE_TTL_MS, 1000, 600_000, 'RUNNER_LEASE_TTL_MS');
  const maxGasPriceWei = parseBigInt(env.RUNNER_MAX_GAS_PRICE_WEI, DEFAULT_MAX_GAS_PRICE_WEI, 1n, 'RUNNER_MAX_GAS_PRICE_WEI');
  const maxFeeWei = parseBigInt(env.RUNNER_MAX_FEE_WEI, DEFAULT_MAX_FEE_WEI, 1n, 'RUNNER_MAX_FEE_WEI');
  const oracleMaxAgeSec = parseInteger(env.RUNNER_ORACLE_MAX_AGE_SEC, ORACLE_MAX_AGE_SEC, 60, ORACLE_MAX_AGE_SEC, 'RUNNER_ORACLE_MAX_AGE_SEC');
  const policyMaxSlippageBps = parseInteger(
    env.RUNNER_POLICY_MAX_SLIPPAGE_BPS,
    POLICY_MAX_SLIPPAGE_BPS,
    1,
    POLICY_MAX_SLIPPAGE_BPS,
    'RUNNER_POLICY_MAX_SLIPPAGE_BPS'
  );

  const execute = argv.includes('--execute') || env.RUNNER_EXECUTE === '1';
  const stateDir = resolve(env.RUNNER_STATE_DIR ?? resolve(SERVICE_ROOT, '.state'));

  const expectedOperator = env.RUNNER_OPERATOR_ADDRESS
    ? assertAllowedOperatorAddress(env.RUNNER_OPERATOR_ADDRESS)
    : null;

  const signer = loadOperatorSigner({
    keyFile: env.RUNNER_OPERATOR_KEY_FILE || null,
    envKey: env.KEEPER_TESTNET_OPERATOR_KEY || null,
    expectedAddress: expectedOperator,
    chainId,
    allowLocalTest
  });

  if (execute && !signer) {
    throw new Error(
      'OPERATOR_KEY_REQUIRED: --execute requires RUNNER_OPERATOR_KEY_FILE or KEEPER_TESTNET_OPERATOR_KEY'
    );
  }

  return Object.freeze({
    chainId,
    allowLocalTest,
    primaryRpcUrl,
    witnessRpcUrl,
    host,
    port,
    tickMs,
    maxRetries,
    leaseTtlMs,
    maxGasPriceWei,
    maxFeeWei,
    oracleMaxAgeSec,
    policyMaxSlippageBps,
    execute,
    stateDir,
    operatorAddress: signer?.address ?? expectedOperator,
    signer
  });
}
