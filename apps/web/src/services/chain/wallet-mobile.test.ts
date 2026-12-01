import assert from "node:assert/strict";
import test from "node:test";

test("the wagmi adapter connects to late OKX injection, reads the existing chain and disconnects", async () => {
  const page = new EventTarget() as EventTarget & { okxwallet?: unknown };
  Object.defineProperty(globalThis, "window", { value: page, configurable: true });
  const calls: string[] = [];
  const address = "0x0000000000000000000000000000000000000001";
  try {
    const { chainWalletService: wallet } = await import("./wallet.ts");
    assert.deepEqual(wallet.listConnectors(), []);
    page.okxwallet = {
      async request({ method }: { method: string }) {
        calls.push(method);
        if (method === "eth_chainId") return "0xc4";
        if (method === "eth_accounts" || method === "eth_requestAccounts") return [address];
        if (method === "wallet_requestPermissions") return [{ caveats: [{ value: [address] }] }];
        if (method === "wallet_revokePermissions") return null;
        throw new Error("Unexpected RPC " + method);
      },
      on() {}, removeListener() {},
    };
    page.dispatchEvent(new Event("ethereum#initialized"));
    const connectors = wallet.listConnectors();
    assert.equal(connectors.length, 1);
    assert.equal(connectors[0]?.name, "OKX Wallet");
    await wallet.connect(connectors[0]!.id);
    assert.deepEqual(wallet.getState(), { status: "connected", address, chainId: 196, connectorName: "OKX Wallet" });
    await wallet.disconnect();
    assert.deepEqual(wallet.getState(), { status: "disconnected" });
    assert.ok(calls.includes("eth_chainId"));
    assert.deepEqual(calls.filter((method) => !["eth_chainId", "eth_accounts", "eth_requestAccounts", "wallet_requestPermissions", "wallet_revokePermissions"].includes(method)), []);
  } finally { Reflect.deleteProperty(globalThis, "window"); }
});
