import assert from "node:assert/strict";
import test from "node:test";
import { createPublicClient, custom, encodeAbiParameters, getAddress, keccak256, toFunctionSelector, zeroAddress, type Address, type Hex } from "viem";
import packet from "../../../../../evidence/release-20261130/contracts/mainnet-factory-packet.json" with { type: "json" };
import { APPROVED_MAINNET_USER_FACTORY, readMainnetPortfolioAccount, type MainnetFactoryIdentity } from "./mainnet-portfolio-account.ts";

// Synthetic registry and bytecode, separate from the unsigned packet and the deployed pilots.
const address = (n: number): Address => getAddress(`0x${n.toString(16).padStart(40, "0")}`);
const factory = address(1), implementation = address(2), owner = address(3), account = address(4);
const factoryCode = "0x6001", implementationCode = "0x6002";
const cloneCode = `0x363d3d373d3d3d363d73${implementation.slice(2)}5af43d82803e903d91602b57fd5bf3`;
const identity: MainnetFactoryIdentity = { chainId: 196, factory, implementation, factoryRuntimeHash: keccak256(factoryCode), implementationRuntimeHash: keccak256(implementationCode) };

function reader(overrides: Record<string,string> = {}) {
  const requests: string[] = [];
  const answers: Record<string,string> = {
    chain: "0xc4", [factory]: factoryCode, [implementation]: implementationCode, [account]: cloneCode,
    implementation, implementationCodeHash: identity.implementationRuntimeHash, accountOf: account, predictAccount: account,
    lockedOwner: address(0xdead), owner,
    betaAllowlistEnabled: "true", isBetaParticipant: "false", maxAccounts: "10", accountCount: "4", ...overrides,
  };
  const rpc = createPublicClient({ transport: custom({ async request({ method, params }) {
    requests.push(method);
    if (method === "eth_chainId") return answers.chain;
    if (method === "eth_blockNumber") return "0x123";
    assert.equal(params[1], "0x123", "each identity read must use the observed block");
    if (method === "eth_getCode") return answers[getAddress(params[0])] ?? "0x";
    assert.equal(method, "eth_call");
    const { data, to } = params[0];
    for (const [name,args] of [
      ["implementation", ""], ["implementationCodeHash", ""], ["accountOf", "address"], ["predictAccount", "address"], ["owner", ""],
      ["betaAllowlistEnabled", ""], ["isBetaParticipant", "address"], ["maxAccounts", ""], ["accountCount", ""],
    ] as const) {
      if (data.slice(0,10) !== toFunctionSelector(`${name}(${args})`)) continue;
      if (args) assert.equal(data.slice(10), owner.slice(2).padStart(64, "0"));
      const target = getAddress(to);
      if (name === "owner") assert.ok([implementation, account].includes(target));
      else assert.equal(target, factory);
      const key = name === "owner" && target === implementation ? "lockedOwner" : name;
      requests.push(key);
      const answer = answers[key];
      assert.ok(answer !== undefined);
      if (answer === "malformed") return "0x";
      if (name === "betaAllowlistEnabled" || name === "isBetaParticipant") return encodeAbiParameters([{ type: "bool" }], [answer === "true"]);
      if (name === "maxAccounts" || name === "accountCount") return encodeAbiParameters([{ type: "uint256" }], [BigInt(answer)]);
      return encodeAbiParameters([{type:name === "implementationCodeHash" ? "bytes32" : "address"}], [answer as Hex]);
    }
    throw new Error("Unexpected function");
  } }, { retryCount: 0 }) });
  return { rpc, requests };
}

test("unsigned proposal and predicted addresses never enable a wallet lookup", async () => {
  assert.equal(packet.status, "unsigned-awaiting-founder-approval");
  assert.equal(APPROVED_MAINNET_USER_FACTORY, null);
  const { rpc, requests } = reader();
  assert.deepEqual(await readMainnetPortfolioAccount(rpc, owner), { status: "unconfigured" });
  assert.deepEqual(requests, []);
});

test("registered clone and current owner are verified at one mainnet block", async () => {
  const { rpc, requests } = reader();
  assert.deepEqual(await readMainnetPortfolioAccount(rpc, owner, identity), { status: "found", owner, account, blockNumber: 291n });
  assert.ok(!requests.includes("betaAllowlistEnabled"));
  const methods = new Set(requests.filter(method => method.startsWith("eth_")));
  assert.deepEqual(methods, new Set(["eth_chainId", "eth_blockNumber", "eth_getCode", "eth_call"]));
});

test("absent wallet outside the required allowlist sees capacity without a predicted account", async () => {
  const { rpc, requests } = reader({accountOf: zeroAddress});
  assert.deepEqual(await readMainnetPortfolioAccount(rpc, owner, identity), {
    status: "absent", owner, blockNumber: 291n, beta: { access: "unlisted", accountCount: 4n, maxAccounts: 10n },
  });
  assert.ok(!requests.includes("predictAccount"));
  assert.ok(!requests.includes("owner"));
});

test("reads allowlisted, open and exhausted admission at the same observed block", async () => {
  for (const [enabled, participant, count, cap, access] of [
    ["true", "true", 4n, 10n, "allowlisted"],
    ["true", "true", 10n, 10n, "allowlisted"],
    ["false", "false", 1n, 9007199254740993n, "public"],
    ["false", "false", 0n, 0n, "public"],
  ] as const) {
    const { rpc } = reader({ accountOf: zeroAddress, betaAllowlistEnabled: enabled, isBetaParticipant: participant, accountCount: String(count), maxAccounts: String(cap) });
    assert.deepEqual(await readMainnetPortfolioAccount(rpc, owner, identity), {
      status: "absent", owner, blockNumber: 291n, beta: { access, accountCount: count, maxAccounts: cap },
    });
  }
});

test("inconsistent capacity or malformed admission responses cannot claim availability", async () => {
  const overrides: Record<string, string>[] = [
    { maxAccounts: "3" }, { maxAccounts: "malformed" }, { accountCount: "malformed" },
    { isBetaParticipant: "malformed" }, { betaAllowlistEnabled: "malformed" },
  ];
  for (const override of overrides) {
    const { rpc } = reader({ accountOf: zeroAddress, ...override });
    await assert.rejects(readMainnetPortfolioAccount(rpc, owner, identity));
  }
});

test("wrong chain, missing code, changed pins, non-clone or wrong owner cannot produce an account", async () => {
  for (const [key, value] of [
    ["chain", "0x7a0"], [factory, "0x"], [implementation, "0x60ff"], ["implementation", address(7)],
    ["implementationCodeHash", keccak256("0x60ff")], ["lockedOwner", owner], ["predictAccount", address(8)],
    [account, "0x"], [account, cloneCode.replace(implementation.slice(2), address(6).slice(2))], ["owner", address(9)],
  ] as const) {
    const { rpc } = reader({[key]:value});
    await assert.rejects(readMainnetPortfolioAccount(rpc, owner, identity), /required|verified/, key);
  }
});
