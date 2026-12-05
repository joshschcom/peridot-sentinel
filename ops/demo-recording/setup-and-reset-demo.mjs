#!/usr/bin/env node
/**
 * Dedicated Testnet (1952) Demo Recording Account Setup, Verification & Reset Tool.
 *
 * Strictly X Layer Testnet (chainId 1952) ONLY. Hard-refuses Mainnet (196).
 * Reads keys ONLY from --key-dir (default: /Users/joshua/Peridot/OKX/.testnet-keys, outside Git).
 * Never prints or writes private keys.
 *
 * Usage:
 *   node ops/demo-recording/setup-and-reset-demo.mjs --setup-and-verify
 *   node ops/demo-recording/setup-and-reset-demo.mjs --reset
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  parseAbi,
  parseEther,
  parseUnits,
  stringToHex,
  zeroAddress,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  IsolatedControllerAbi,
  SentinelAccountAbi,
  SentinelAccountFactoryAbi,
} from "@peridot/chain-config";
import { readJobHistory } from "../../apps/web/src/lib/intelligence/job-history.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "packages/chain-config/deployments/1952.json"), "utf8"));
assert.equal(MANIFEST.chainId, 1952, "Refusing non-1952 manifest");

const args = process.argv.slice(2);
const VERIFY_LIFECYCLE = args.includes("--setup-and-verify");
const RESET_ONLY = args.includes("--reset");
if (!VERIFY_LIFECYCLE && !RESET_ONLY) {
  console.error("Specify --setup-and-verify or --reset");
  process.exit(1);
}

const KEY_DIR = args.find((a) => a.startsWith("--key-dir="))?.split("=")[1] || "/Users/joshua/Peridot/OKX/.testnet-keys";
const DROPLET_IP = "167.99.242.24";
const RUNNER_HTTPS = "https://167-99-242-24.sslip.io";
const APP_ORIGIN = "https://peridot-sentinel-testnet.vercel.app";
const SSH_KEY = path.join(KEY_DIR, "sentinel-testnet-runner-01_ed25519");
const KNOWN_HOSTS = path.join(KEY_DIR, "known_hosts");
const OPERATOR = "0x2c7E78e47deBC84eFac28D336f98d54b4c1FCE88";
const JOB_ID = "demo-video-01-auto-repay";
const PORTFOLIO_HASH = keccak256(stringToHex("peridot-demo-video-01-testnet-1952-v1"));

const MARKET = MANIFEST.markets[0];
const FACTORY = MANIFEST.contracts.SentinelAccountFactory;
const MCOL = MANIFEST.contracts.MockCollateral;
const MUSD = MANIFEST.contracts.MockDebt;
const ACCOUNT_POLICY_ID = MANIFEST.tapeout.circuits.find((c) => c.kind === "ACCOUNT").policyId;

const xlayerTestnet = {
  id: 1952,
  name: "X Layer Testnet",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: ["https://testrpc.xlayer.tech/terigon"] } },
};

const rpc1952 = createPublicClient({ chain: xlayerTestnet, transport: http("https://testrpc.xlayer.tech/terigon") });
const rpc1952Witness = createPublicClient({ chain: xlayerTestnet, transport: http("https://xlayertestrpc.okx.com") });
const rpc196 = createPublicClient({ transport: http("https://rpc.xlayer.tech") });

const mockErc20Abi = parseAbi([
  "function mint(address to, uint256 amount)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function balanceOf(address owner) view returns (uint256)",
]);
const pTokenAbi = parseAbi([
  "function borrowBalanceCurrent(address account) returns (uint256)",
  "function borrowBalanceStored(address account) view returns (uint256)",
  "function balanceOf(address owner) view returns (uint256)",
]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadOrCreateDemoKey() {
  const keyPath = path.join(KEY_DIR, "demo-video-01.key");
  const addrPath = path.join(KEY_DIR, "demo-video-01.address");
  if (!fs.existsSync(keyPath)) {
    const key = generatePrivateKey();
    const acct = privateKeyToAccount(key);
    fs.writeFileSync(keyPath, key + "\n", { mode: 0o600 });
    fs.chmodSync(keyPath, 0o600);
    fs.writeFileSync(addrPath, acct.address + "\n", { mode: 0o644 });
    return acct;
  }
  const key = fs.readFileSync(keyPath, "utf8").trim();
  const acct = privateKeyToAccount(key);
  if (!fs.existsSync(addrPath)) fs.writeFileSync(addrPath, acct.address + "\n", { mode: 0o644 });
  return acct;
}

function ssh(cmd) {
  return execFileSync(
    "ssh",
    ["-i", SSH_KEY, "-o", "StrictHostKeyChecking=accept-new", "-o", `UserKnownHostsFile=${KNOWN_HOSTS}`, `root@${DROPLET_IP}`, cmd],
    { encoding: "utf8", timeout: 30_000 },
  ).trim();
}

async function sendTx(walletClient, req) {
  const gasPrice = await rpc1952.getGasPrice();
  const hash = await walletClient.writeContract({ ...req, gasPrice, type: "legacy" });
  const receipt = await rpc1952.waitForTransactionReceipt({ hash });
  assert.equal(receipt.status, "success", `Tx reverted: ${req.functionName} ${hash}`);
  return { hash, blockNumber: receipt.blockNumber.toString() };
}

async function controlCall(ownerAcct, operation, account, extra = {}) {
  const chalRes = await fetch(`${RUNNER_HTTPS}/v1/control`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: APP_ORIGIN },
    body: JSON.stringify({ action: "challenge", operation, owner: ownerAcct.address, account, ...extra }),
  });
  const chal = await chalRes.json();
  assert.equal(chalRes.status, 200, `Challenge failed (${operation}): ${chalRes.status} ${JSON.stringify(chal)}`);
  const signature = await ownerAcct.signMessage({ message: chal.message });
  const confRes = await fetch(`${RUNNER_HTTPS}/v1/control`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: APP_ORIGIN },
    body: JSON.stringify({ action: "confirm", challengeId: chal.challengeId, signature }),
  });
  const conf = await confRes.json();
  assert.equal(confRes.status, 200, `Confirm failed (${operation}): ${confRes.status} ${JSON.stringify(conf)}`);
  return conf;
}

async function waitForControlDecision(ownerAcct, account, predicate, timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await controlCall(ownerAcct, "status", account);
    const validated = res.jobHistory ? readJobHistory(res.jobHistory, res.snapshot) : null;
    if (validated) {
      const hit = validated.decisions.find(predicate);
      if (hit) return { response: res, validated, hit };
    }
    await sleep(3000);
  }
  throw new Error("Timed out waiting for matching decision in owner-scoped jobHistory");
}

async function preparePristineState(demoAcct, deployerWallet) {
  const demoWallet = createWalletClient({ account: demoAcct, chain: xlayerTestnet, transport: http("https://testrpc.xlayer.tech/terigon") });

  // 0. Ensure demo-video-01 has 0 balance & 0 nonce on Mainnet 196 (fail-closed safety)
  const [m196Bal, m196Nonce] = await Promise.all([
    rpc196.getBalance({ address: demoAcct.address }),
    rpc196.getTransactionCount({ address: demoAcct.address }),
  ]);
  assert.equal(m196Bal, 0n, "demo-video-01 must have 0 balance on Mainnet 196");
  assert.equal(m196Nonce, 0, "demo-video-01 must have 0 nonce on Mainnet 196");

  // 1. Fund test-OKB gas on Testnet 1952 if < 0.015 OKB
  const gasBal = await rpc1952.getBalance({ address: demoAcct.address });
  if (gasBal < parseEther("0.015")) {
    const gasPrice = await rpc1952.getGasPrice();
    const hash = await deployerWallet.sendTransaction({
      to: demoAcct.address,
      value: parseEther("0.025"),
      gasPrice,
      type: "legacy",
    });
    const receipt = await rpc1952.waitForTransactionReceipt({ hash });
    assert.equal(receipt.status, "success");
    console.log("[prep] Funded demo-video-01 with 0.025 test-OKB:", hash);
  }

  // 2. Create or reuse v1 SentinelAccount on canonical market #0
  let sentinel = await rpc1952.readContract({
    address: FACTORY,
    abi: SentinelAccountFactoryAbi,
    functionName: "accountOf",
    args: [demoAcct.address, MARKET.controller],
  });
  let createTx = null;
  if (sentinel === zeroAddress) {
    createTx = await sendTx(demoWallet, {
      address: FACTORY,
      abi: SentinelAccountFactoryAbi,
      functionName: "createAccount",
      args: [MARKET.controller, ACCOUNT_POLICY_ID],
    });
    for (let i = 0; i < 6 && sentinel === zeroAddress; i++) {
      await sleep(2000);
      sentinel = await rpc1952.readContract({
        address: FACTORY,
        abi: SentinelAccountFactoryAbi,
        functionName: "accountOf",
        args: [demoAcct.address, MARKET.controller],
        blockNumber: BigInt(createTx.blockNumber),
      }).catch(() => zeroAddress);
    }
    assert.notEqual(sentinel, zeroAddress);
    console.log("[prep] Created SentinelAccount:", sentinel, createTx.hash);
  } else {
    console.log("[prep] Reusing SentinelAccount:", sentinel);
  }

  // 3. Ensure 100 mCOL supplied as collateral (at mock $1.60 = $160 collateral)
  const pColBal = await rpc1952.readContract({
    address: MARKET.collateralMarket,
    abi: pTokenAbi,
    functionName: "balanceOf",
    args: [sentinel],
  });
  if (pColBal < parseEther("90")) {
    const idleCol = await rpc1952.readContract({ address: MCOL, abi: mockErc20Abi, functionName: "balanceOf", args: [sentinel] });
    if (idleCol < parseEther("100")) {
      await sendTx(demoWallet, { address: MCOL, abi: mockErc20Abi, functionName: "mint", args: [demoAcct.address, parseEther("100") - idleCol] });
      await sendTx(demoWallet, { address: MCOL, abi: mockErc20Abi, functionName: "transfer", args: [sentinel, parseEther("100") - idleCol] });
    }
    await sendTx(demoWallet, { address: sentinel, abi: SentinelAccountAbi, functionName: "supply", args: [parseEther("100")] });
    await sendTx(demoWallet, { address: sentinel, abi: SentinelAccountAbi, functionName: "enterCollateral", args: [] });
    console.log("[prep] Supplied 100 mCOL collateral and enabled collateral");
  }

  // 4. Normalize debt to ~45 mUSD (6 decimals; LTV ~28.1% < 50% trigger) and idle mUSD to >= 30 mUSD
  const mUsd = (s) => parseUnits(s, 6);
  const debtNow = await rpc1952.readContract({
    address: MARKET.debtMarket,
    abi: pTokenAbi,
    functionName: "borrowBalanceStored",
    args: [sentinel],
  });
  if (debtNow < mUsd("40")) {
    const needBorrow = mUsd("45") - debtNow;
    await sendTx(demoWallet, { address: sentinel, abi: SentinelAccountAbi, functionName: "borrow", args: [needBorrow] });
    console.log("[prep] Borrowed to ~45 mUSD debt (healthy LTV ~28%)");
  } else if (debtNow > mUsd("55")) {
    const repayAmt = debtNow - mUsd("45");
    const idle = await rpc1952.readContract({ address: MUSD, abi: mockErc20Abi, functionName: "balanceOf", args: [sentinel] });
    if (idle < repayAmt) {
      await sendTx(demoWallet, { address: MUSD, abi: mockErc20Abi, functionName: "mint", args: [sentinel, repayAmt - idle] });
    }
    await sendTx(demoWallet, { address: sentinel, abi: SentinelAccountAbi, functionName: "repay", args: [repayAmt] });
    console.log("[prep] Repaid excess debt down to ~45 mUSD");
  }

  const idleMusd = await rpc1952.readContract({ address: MUSD, abi: mockErc20Abi, functionName: "balanceOf", args: [sentinel] });
  if (idleMusd < mUsd("35")) {
    await sendTx(demoWallet, { address: MUSD, abi: mockErc20Abi, functionName: "mint", args: [sentinel, mUsd("40") - idleMusd] });
    console.log("[prep] Topped up idle mUSD to 40 mUSD inside SentinelAccount");
  }

  // 5. Set autoRepayTriggerBps = 5000 (50.00%) and grant bounded 7-day REPAY permission (25 mUSD)
  await sendTx(demoWallet, { address: sentinel, abi: SentinelAccountAbi, functionName: "setAutoRepayTrigger", args: [5000] });
  const expiry = BigInt(Math.floor(Date.now() / 1000) + 7 * 86400);
  const grantTx = await sendTx(demoWallet, {
    address: sentinel,
    abi: SentinelAccountAbi,
    functionName: "setOperator",
    args: [OPERATOR, 8, mUsd("25"), expiry],
  });
  console.log("[prep] Granted 7-day 25 mUSD REPAY budget to operator:", grantTx.hash);

  // 6. Enroll in peridot-control (EIP-191 signed) and register active v1-auto-repay job on peridot-runner
  const enrollResp = await controlCall(demoAcct, "enroll", sentinel, {
    operator: OPERATOR,
    intervalMinutes: 15,
    mode: "advisory",
    portfolioHash: PORTFOLIO_HASH,
  });

  const jobParams = JSON.stringify({
    oracle: MANIFEST.contracts.TestnetOracle,
    factory: FACTORY,
    collateralAsset: MCOL,
    debtAsset: MUSD,
  });
  ssh(
    `sudo -u peridot RUNNER_CHAIN_ID=1952 RUNNER_STATE_DIR=/var/lib/peridot-runner/automation node /opt/peridot-xlayer/services/automation-runner/src/cli.mjs register-job --id=${JOB_ID} --kind=v1-auto-repay --account=${sentinel} --operator=${OPERATOR} --interval=5 --portfolio-hash=${PORTFOLIO_HASH} --params='${jobParams}'`,
  );
  console.log("[prep] Enrolled control plane and registered active v1-auto-repay job on droplet");

  return { demoWallet, sentinel, createTx, grantTx, expiry: expiry.toString(), enrollResp };
}

async function main() {
  assert.equal(await rpc1952.getChainId(), 1952);
  const deployerKey = fs.readFileSync(path.join(KEY_DIR, "deployer.key"), "utf8").trim();
  const deployerAcct = privateKeyToAccount(deployerKey);
  const deployerWallet = createWalletClient({ account: deployerAcct, chain: xlayerTestnet, transport: http("https://testrpc.xlayer.tech/terigon") });
  const demoAcct = loadOrCreateDemoKey();

  const prep = await preparePristineState(demoAcct, deployerWallet);
  const { demoWallet, sentinel } = prep;

  const evidence = {
    schema: "peridot-demo-video-01-readiness-1952-v1",
    verifiedAtUtc: new Date().toISOString(),
    chainId: 1952,
    owner: demoAcct.address,
    sentinelAccount: sentinel,
    controller: MARKET.controller,
    operator: OPERATOR,
    portfolioHash: PORTFOLIO_HASH,
    jobId: JOB_ID,
    runnerOrigin: RUNNER_HTTPS,
    appOrigin: APP_ORIGIN,
    lifecycleVerification: null,
    pristineStateAfterReset: null,
  };

  if (VERIFY_LIFECYCLE) {
    // A. Wait for genuine no-op via owner-authenticated POST /v1/control -> jobHistory
    const noopCheck = await waitForControlDecision(demoAcct, sentinel, (d) => d.outcome === "no-op");
    console.log("[verify 1/4] Genuine no-op verified through owner-scoped jobHistory, block:", noopCheck.hit.blockNumber);

    // B. Borrow +37 mUSD so debt ~82 mUSD (~51.25% LTV >= 50.00% trigger, < 55% account policy cap)
    const triggerBorrow = await sendTx(demoWallet, {
      address: sentinel,
      abi: SentinelAccountAbi,
      functionName: "borrow",
      args: [parseUnits("37", 6)],
    });
    console.log("[verify 2/4] Triggered LTV > 50% via borrow:", triggerBorrow.hash);

    // C. Wait for headless autoRepay execution + verify confirmed tx appears in owner-scoped jobHistory
    const execCheck = await waitForControlDecision(
      demoAcct,
      sentinel,
      (d) => d.outcome === "executed" && d.receiptStatus === "success" && BigInt(d.blockNumber) >= BigInt(triggerBorrow.blockNumber),
      75_000,
    );
    const [r1, r2] = await Promise.all([
      rpc1952.getTransactionReceipt({ hash: execCheck.hit.txHash }),
      rpc1952Witness.getTransactionReceipt({ hash: execCheck.hit.txHash }),
    ]);
    assert.equal(r1.status, "success");
    assert.equal(r1.blockNumber, r2.blockNumber);
    console.log("[verify 3/4] Headless autoRepay confirmed in jobHistory:", execCheck.hit.txHash, "block", r1.blockNumber.toString());

    // D. Owner revocation -> automatic runner halt -> owner withdrawal recovery
    const revokeTx = await sendTx(demoWallet, {
      address: sentinel,
      abi: SentinelAccountAbi,
      functionName: "revokeOperator",
      args: [OPERATOR],
    });
    const haltCheck = await waitForControlDecision(
      demoAcct,
      sentinel,
      (d) => d.outcome === "blocked-revoked" && BigInt(d.blockNumber) >= BigInt(revokeTx.blockNumber),
      45_000,
    );
    assert.equal(haltCheck.validated.job.state, "revoked");
    const withdrawTx = await sendTx(demoWallet, {
      address: sentinel,
      abi: SentinelAccountAbi,
      functionName: "withdraw",
      args: [MUSD, parseUnits("5", 6)],
    });
    console.log("[verify 4/4] Owner revoke + runner halt + owner withdraw verified:", revokeTx.hash, withdrawTx.hash);

    evidence.lifecycleVerification = {
      genuineNoOp: noopCheck.hit,
      triggerBorrowTx: triggerBorrow,
      headlessAutoRepay: execCheck.hit,
      headlessAutoRepayDualRpcMatched: r1.blockNumber === r2.blockNumber && r1.status === r2.status,
      ownerRevokeTx: revokeTx,
      runnerHaltDecision: haltCheck.hit,
      jobStateAfterRevoke: haltCheck.validated.job.state,
      ownerWithdrawRecoveryTx: withdrawTx,
      frontendReadJobHistoryValidated: true,
    };

    // E. Reset back into pristine, un-revoked recording state ready for Dec 5 demo
    console.log("[reset] Restoring demo-video-01 to pristine active state for tomorrow's recording...");
    const resetPrep = await preparePristineState(demoAcct, deployerWallet);
    const pristineCheck = await waitForControlDecision(
      demoAcct,
      sentinel,
      (d) => d.outcome === "no-op" && BigInt(d.blockNumber) >= BigInt(resetPrep.grantTx.blockNumber),
      45_000,
    );
    assert.equal(pristineCheck.validated.job.state, "active");
    const [ltvBps, debtRaw, idleRaw, gasBal] = await Promise.all([
      rpc1952.readContract({ address: MARKET.controller, abi: IsolatedControllerAbi, functionName: "currentLtvBps", args: [sentinel] }),
      rpc1952.readContract({ address: MARKET.debtMarket, abi: pTokenAbi, functionName: "borrowBalanceStored", args: [sentinel] }),
      rpc1952.readContract({ address: MUSD, abi: mockErc20Abi, functionName: "balanceOf", args: [sentinel] }),
      rpc1952.getBalance({ address: demoAcct.address }),
    ]);
    evidence.pristineStateAfterReset = {
      grantTx: resetPrep.grantTx,
      grantExpiryIso: new Date(Number(resetPrep.expiry) * 1000).toISOString(),
      jobState: pristineCheck.validated.job.state,
      decisionCountReturned: pristineCheck.validated.decisions.length,
      latestNoOp: pristineCheck.hit,
      currentLtvBps: Number(ltvBps),
      debtRaw: debtRaw.toString(),
      idleMusdRaw: idleRaw.toString(),
      ownerGasWei: gasBal.toString(),
    };

    const outPath = path.join(REPO_ROOT, "evidence/release-20261130/ops/demo-video-01-readiness-1952.json");
    fs.writeFileSync(outPath, JSON.stringify(evidence, null, 2) + "\n");
    console.log("SUCCESS! Pristine recording state ready & saved to:", outPath);
  } else {
    const pristineCheck = await waitForControlDecision(
      demoAcct,
      sentinel,
      (d) => d.outcome === "no-op" && BigInt(d.blockNumber) >= BigInt(prep.grantTx.blockNumber),
      45_000,
    );
    console.log("RESET COMPLETE:", JSON.stringify({
      owner: demoAcct.address,
      sentinelAccount: sentinel,
      jobId: JOB_ID,
      jobState: pristineCheck.validated.job.state,
      grantExpiryIso: new Date(Number(prep.expiry) * 1000).toISOString(),
      latestNoOpBlock: pristineCheck.hit.blockNumber,
    }, null, 2));
  }
}

main().catch((err) => {
  console.error("DEMO SETUP FAILED:", err);
  process.exit(1);
});
