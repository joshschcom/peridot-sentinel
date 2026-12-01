import { createPublicClient, http, zeroAddress } from "viem";
import { STUDIO_MARKET_ROOT } from "../../lib/policy.ts";
import { WRITE_CHAIN } from "../../lib/chains.ts";
import { boundedRead } from "../../lib/portfolio/read-deadline.ts";
import { ABI, contract, manifest } from "./client.ts";
import type { Address } from "../types.ts";

/** Public balances at a single test block. Operator event scans and market price feeds run separately. */
export function readPortfolioBalances(owner: Address, signal: AbortSignal) {
  return boundedRead(async (requestSignal) => {
    const rpc = createPublicClient({ chain: WRITE_CHAIN, transport: http(WRITE_CHAIN.rpcUrls.default.http[0], {
      batch: { batchSize: 4, wait: 3 }, retryCount: 0, timeout: 8_000, fetchOptions: { signal: requestSignal },
    }) });
    const [chain, block] = await Promise.all([rpc.getChainId(), rpc.getBlock()]);
    if (chain !== manifest().chainId || block.number === null) throw new Error("The RPC did not confirm the configured test network.");
    const at = { blockNumber: block.number } as const;
    const factory = contract("MarketFactory");
    const accountFactory = contract("SentinelAccountFactory");
    const [factoryCode, accountsCode, root, count] = await Promise.all([
      rpc.getCode({ ...at, address: factory }), rpc.getCode({ ...at, address: accountFactory }),
      rpc.readContract({ ...at, address: contract("PolicyRegistry"), abi: ABI.registry, functionName: "MARKET_TEMPLATE_ROOT" }),
      rpc.readContract({ ...at, address: factory, abi: ABI.factory, functionName: "marketCount" }),
    ]);
    if (!factoryCode || factoryCode === "0x" || !accountsCode || accountsCode === "0x" ||
      root.toLowerCase() !== STUDIO_MARKET_ROOT.toLowerCase() || root.toLowerCase() !== manifest().capabilities.studioMarketTemplateRoot?.toLowerCase()) {
      throw new Error("The lending deployment could not be verified at this block.");
    }
    const balanceAt = async (marketIndex: bigint) => {
      const controller = await rpc.readContract({ ...at, address: factory, abi: ABI.factory, functionName: "marketAt", args: [marketIndex] });
      const account = await rpc.readContract({ ...at, address: accountFactory, abi: ABI.sentinelFactory, functionName: "accountOf", args: [owner, controller] });
      if (account === zeroAddress) return null;
      const base = { ...at, address: controller, abi: ABI.controller } as const;
      const [collateralMarket, debtMarket, collateralToken, debtToken] = await Promise.all([
        rpc.readContract({ ...base, functionName: "collateralMarket" }), rpc.readContract({ ...base, functionName: "debtMarket" }),
        rpc.readContract({ ...base, functionName: "collateralAsset" }), rpc.readContract({ ...base, functionName: "debtAsset" }),
      ]);
      const position = async (market: Address, token: Address) => {
        const [shares, exchangeRate, idle, decimals, symbol] = await Promise.all([
          rpc.readContract({ ...at, address: market, abi: ABI.pToken, functionName: "balanceOf", args: [account] }),
          rpc.readContract({ ...at, address: market, abi: ABI.pToken, functionName: "exchangeRateStored" }),
          rpc.readContract({ ...at, address: token, abi: ABI.token, functionName: "balanceOf", args: [account] }),
          rpc.readContract({ ...at, address: token, abi: ABI.token, functionName: "decimals" }),
          rpc.readContract({ ...at, address: token, abi: ABI.token, functionName: "symbol" }),
        ]);
        return { address: token, supplied: shares * exchangeRate / 10n ** 18n, idle, decimals, symbol };
      };
      const [collateral, debtAsset, borrowed] = await Promise.all([position(collateralMarket, collateralToken), position(debtMarket, debtToken),
        rpc.readContract({ ...at, address: debtMarket, abi: ABI.pToken, functionName: "borrowBalanceStored", args: [account] })]);
      return { index: marketIndex.toString(), account, collateral, debtAsset, borrowed };
    };
    const accounts = [];
    for (let first = 0n; first < count; first += 4n) {
      requestSignal.throwIfAborted();
      const size = Number(count - first < 4n ? count - first : 4n);
      const group = await Promise.all(Array.from({ length: size }, (_, i) => balanceAt(first + BigInt(i))));
      accounts.push(...group.filter(account => account !== null));
    }
    return { owner, block: block.number, timestamp: Number(block.timestamp) * 1000, accounts };
  }, 18_000, signal);
}
