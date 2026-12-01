import assert from "node:assert/strict";
import test from "node:test";
import { decodeFunctionData, encodeFunctionResult, zeroAddress, type Abi, type Address, type Hex } from "viem";
import { readPortfolioBalances } from "./portfolio-balances.ts";
import { ABI } from "./client.ts";
import { STUDIO_MARKET_ROOT } from "../../lib/policy.ts";

const address = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Address;
const abi: Abi = [...ABI.factory, ...ABI.registry, ...ABI.sentinelFactory, ...ABI.controller, ...ABI.token, ...ABI.pToken];
type Rpc = { id: number; method: string; params: unknown[] };

/** A simulated provider with two markets and one funded account. No external service or signing method. */
function fixture(chain: number, fail: boolean, noAccount: boolean) {
  function response(request: Rpc) {
    const { id, method, params=[] } = request;
    let result: unknown;
    if (method === "eth_chainId") result = "0x" + chain.toString(16);
    else if (method === "eth_getBlockByNumber") result = { number: "0x2a", timestamp: "0x40", transactions: [], uncles: [] };
    else if (method === "eth_getCode") { assert.equal(params[1],"0x2a"); result="0x6000"; }
    else {
      assert.equal(method,"eth_call");
      assert.equal(params[1],"0x2a");
      const call = params[0] as { to: Address; data: Hex };
      const {functionName, args=[]} = decodeFunctionData({abi, data:call.data});
      const values: Record<string,unknown> = {
        MARKET_TEMPLATE_ROOT:STUDIO_MARKET_ROOT, marketCount:2n, marketAt:address(Number(args[0])+10),
        accountOf:noAccount || String(args[1]).toLowerCase()===address(11) ? zeroAddress : address(20),
        collateralMarket:address(30), debtMarket:address(31), collateralAsset:address(40), debtAsset:address(41),
        balanceOf:call.to.toLowerCase()===address(30) ? 12n*10n**18n : 700n, exchangeRateStored:10n**18n,
        decimals:6, symbol:"TEST", borrowBalanceStored:700n,
      };
      if (fail && functionName==="balanceOf") return {jsonrpc:"2.0",id,error:{code:-32000,message:"simulated read failure"}};
      assert.ok(Object.hasOwn(values,functionName),functionName);
      result=encodeFunctionResult({abi,functionName,result:values[functionName]});
    }
    return {jsonrpc:"2.0",id,result};
  }
  return async (_input: RequestInfo | URL, init?: RequestInit) => {
    const payload = JSON.parse(String(init?.body)) as Rpc | Rpc[];
    if (Array.isArray(payload)) assert.ok(payload.length <= 4);
    return Response.json(Array.isArray(payload) ? payload.map(response) : response(payload));
  };
}

test("funded, empty, wrong-network and failed portfolio reads stay distinct", async () => {
  const original=globalThis.fetch;
  try {
    const owner=address(1);
    const signal=new AbortController().signal;
    globalThis.fetch=fixture(1952,false,false);
    const funded=await readPortfolioBalances(owner,signal);
    assert.equal(funded.block,42n);
    assert.deepEqual(funded.accounts.map(a=>[a.account,a.collateral.supplied,a.borrowed]),[[address(20),12n*10n**18n,700n]]);
    globalThis.fetch=fixture(1952,false,true);
    assert.equal((await readPortfolioBalances(owner,signal)).accounts.length,0);
    globalThis.fetch=fixture(196,false,false);
    await assert.rejects(readPortfolioBalances(owner,signal),/network/);
    globalThis.fetch=fixture(1952,true,false);
    await assert.rejects(readPortfolioBalances(owner,signal),/simulated read failure/);
  } finally { globalThis.fetch=original; }
});
