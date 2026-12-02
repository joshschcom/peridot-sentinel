import { formatUnits, getAddress, isAddressEqual, keccak256, parseAbi, type PublicClient } from "viem";
import observation from "../../../../../evidence/session5-venues/observations.json" with { type: "json" };
import { RAW_CONFIG } from "../../generated/config.ts";
import { explorerTxUrl } from "../../lib/chains.ts";
import { MAINNET_PILOT } from "../../lib/environment.ts";

export type Venue = "uniswap" | "spark" | "aave";
const { mainnet } = observation;
const quoteAbi = parseAbi(["function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256,uint160,uint32,uint256)"]);
const vaultAbi = parseAbi(["function asset() view returns (address)", "function decimals() view returns (uint8)", "function previewDeposit(uint256 assets) view returns (uint256)"]);
const poolAbi = parseAbi(["function getPool() view returns (address)", "function getReservesList() view returns (address[])", "function getVirtualUnderlyingBalance(address asset) view returns (uint128)"]);

/** These figures are historical observations from one pinned public block. */
export function recordedVenuePreview(venue: Venue) {
  const blockNumber = BigInt(mainnet.number);
  if (venue === "spark") {
    const vault = mainnet.vaults.sparkUSDC;
    return { blockNumber, amount: formatUnits(BigInt(vault.previewShares), vault.shareDecimals), symbol: "spUSDC", label: "Shares per 100 USDC" };
  }
  if (venue === "aave") {
    const reserve = mainnet.reserves.find((item) => item.address.toLowerCase() === mainnet.vaults.sparkUSDC.asset.toLowerCase());
    if (!reserve) return null;
    return { blockNumber, amount: formatUnits(BigInt(reserve.virtualUnderlying), reserve.decimals), symbol: "USDC", label: "USDC reserve liquidity" };
  }
  const output = mainnet.uniV3.quote1WokbToUsdc[0];
  if (typeof output !== "string") return null;
  return { blockNumber, amount: formatUnits(BigInt(output), mainnet.vaults.sparkUSDC.assetDecimals), symbol: "USDC", label: "Quote for 1 WOKB" };
}

const SWAP_RECEIPT_TYPES = [
  ["boundedSwap", "Bounded Uniswap swap", "success"],
  ["policySlippageReject", "Slippage limit enforced", "reverted"],
  ["excessBudgetReject", "Spending limit enforced", "reverted"],
  ["emergencyRevokeAll", "Owner revoked operator permissions", "success"],
  ["postRevokeOperatorReject", "Revoked operator rejected", "reverted"],
] as const;

const VAULT_RECEIPT_TYPES = [
  ["boundedDeposit", "Deposit into Spark", "success"],
  ["boundedRedeem", "Redeem Spark shares", "success"],
  ["vaultPolicySlippageReject", "Vault slippage limit enforced", "reverted"],
  ["vaultExcessBudgetReject", "Vault spending limit enforced", "reverted"],
  ["postRevokeOperatorReject", "Revoked operator rejected", "reverted"],
] as const;

interface PilotReceipt {
  status?: string;
  hash?: string;
  blockNumber?: number;
  assetsUsdc?: string;
  sharesSpUsdc?: string;
  amountInWokb?: string;
  amountOutUsdc?: string;
}

interface PilotRecord {
  status?: string;
  schema?: string;
  chainId?: number;
  liveEvidence?: {
    status?: string;
    dualRpcVerified?: boolean;
    executionReceipts?: Record<string, PilotReceipt>;
  };
}

function receiptAmounts(id: string, record: PilotReceipt) {
  function decimal(value: unknown): value is string {
    return typeof value === "string" && /^\d{1,78}(?:\.\d{1,18})?$/.test(value);
  }
  if (id === "boundedSwap" && decimal(record.amountInWokb) && decimal(record.amountOutUsdc)) {
    return `${record.amountInWokb} WOKB → ${record.amountOutUsdc} USDC`;
  }
  if (decimal(record.assetsUsdc) && decimal(record.sharesSpUsdc)) {
    if (id === "boundedDeposit") return `${record.assetsUsdc} USDC → ${record.sharesSpUsdc} spUSDC`;
    if (id === "boundedRedeem") return `${record.sharesSpUsdc} spUSDC → ${record.assetsUsdc} USDC`;
  }
  return null;
}

export function pilotReceiptLinks(value: unknown, venue: "uniswap" | "spark" = "uniswap") {
  const pilot = value as PilotRecord | null;
  const evidence = pilot?.liveEvidence;
  const schema = venue === "spark" ? "peridot-mainnet-spark-vault-manifest-v1" : "peridot-mainnet-pilot-manifest-v1";
  if (pilot?.schema !== schema || pilot.status !== "deployed" || pilot.chainId !== 196 ||
      evidence?.status !== "executed-and-verified" || evidence.dualRpcVerified !== true) return [];
  const types = venue === "spark" ? VAULT_RECEIPT_TYPES : SWAP_RECEIPT_TYPES;
  return types.flatMap(([id, label, expectedStatus]) => {
    const record = evidence.executionReceipts?.[id];
    if (record?.status !== expectedStatus || typeof record.hash !== "string" ||
        typeof record.blockNumber !== "number" || !Number.isSafeInteger(record.blockNumber) || record.blockNumber <= 0) return [];
    const href = explorerTxUrl(196, record.hash);
    return href ? [{ id, label, href, blockNumber: record.blockNumber, amounts: receiptAmounts(id, record) }] : [];
  });
}
export const PILOT_RECEIPTS = pilotReceiptLinks(RAW_CONFIG.mainnetPilot.json);
export const AAVE_RECEIPTS = RAW_CONFIG.aaveReceipts.flatMap((receipt) => {
  const href = explorerTxUrl(196, receipt.hash);
  const amounts = receipt.id === "model-selected-supply" ? "1.00 USDC" : receipt.id === "model-selected-withdraw" ? "0.50 USDC" : null;
  return href ? [{ ...receipt, href, amounts }] : [];
});
export const AAVE_PILOT_VERIFIED =
  AAVE_RECEIPTS.some(({ id }) => id === "model-selected-supply") &&
  AAVE_RECEIPTS.some(({ id }) => id === "model-selected-withdraw");
export const SPARK_RECEIPTS = pilotReceiptLinks(RAW_CONFIG.sparkPilot.json, "spark");
export const SPARK_PILOT_VERIFIED = SPARK_RECEIPTS.some(({ id }) => id === "boundedDeposit") &&
  SPARK_RECEIPTS.some(({ id }) => id === "boundedRedeem");

/** Only public RPC reads. Every identity check and returned figure belongs to the displayed block. */
export async function readVenuePreview(rpc: PublicClient, venue: Venue) {
  if (await rpc.getChainId() !== 196 || mainnet.id !== 196) throw new Error("Select an X Layer mainnet data source.");
  if (MAINNET_PILOT.status !== "ok") throw new Error("Missing verified mainnet asset identities.");
  const blockNumber = await rpc.getBlockNumber({ cacheTime: 0 });
  const { usdc, wokb } = MAINNET_PILOT.value.pair;
  const usdcDecimals = mainnet.vaults.sparkUSDC.assetDecimals;
  async function checkedAddress(pin: { address: string; hash: string }) {
    const address = getAddress(pin.address);
    const code = await rpc.getCode({ address, blockNumber });
    if (!code || code === "0x" || keccak256(code) !== pin.hash) throw new Error("The contract has changed since verification.");
    return address;
  }

  if (venue === "spark") {
    const address = await checkedAddress(mainnet.runtime.sparkUSDC);
    const [asset, decimals, shares] = await Promise.all([
      rpc.readContract({ address, abi: vaultAbi, functionName: "asset", blockNumber }),
      rpc.readContract({ address, abi: vaultAbi, functionName: "decimals", blockNumber }),
      rpc.readContract({ address, abi: vaultAbi, functionName: "previewDeposit", args: [100n * 10n ** BigInt(usdcDecimals)], blockNumber }),
    ]);
    if (!isAddressEqual(asset, usdc) || decimals !== mainnet.vaults.sparkUSDC.shareDecimals) throw new Error("The vault identity has changed.");
    return { blockNumber, amount: formatUnits(shares, decimals), symbol: "spUSDC" };
  }

  if (venue === "aave") {
    const [provider, pool] = await Promise.all([checkedAddress(mainnet.runtime.aaveProvider), checkedAddress(mainnet.runtime.aavePool)]);
    const [currentPool, reserves] = await Promise.all([
      rpc.readContract({ address: provider, abi: poolAbi, functionName: "getPool", blockNumber }),
      rpc.readContract({ address: pool, abi: poolAbi, functionName: "getReservesList", blockNumber }),
    ]);
    if (!isAddressEqual(currentPool, pool) || !reserves.some((asset) => isAddressEqual(asset, usdc))) throw new Error("The pinned USDC reserve is unavailable.");
    const cash = await rpc.readContract({ address: pool, abi: poolAbi, functionName: "getVirtualUnderlyingBalance", args: [usdc], blockNumber });
    return { blockNumber, amount: formatUnits(cash, usdcDecimals), symbol: "USDC" };
  }

  const [quoter, factory] = await Promise.all([checkedAddress(mainnet.runtime.uniV3Quoter), checkedAddress(mainnet.runtime.uniV3Factory)]);
  const { fee, quoterV2, pool } = MAINNET_PILOT.value.uniswapV3;
  const activePool = await rpc.readContract({ address: factory, abi: parseAbi(["function getPool(address,address,uint24) view returns (address)"]), functionName: "getPool", args: [wokb, usdc, fee], blockNumber });
  if (!isAddressEqual(activePool, pool) || !isAddressEqual(quoterV2, quoter)) throw new Error("The quote route differs from the verified pilot.");
  const { result } = await rpc.simulateContract({ address: quoter, abi: quoteAbi, functionName: "quoteExactInputSingle", args: [{ tokenIn: wokb, tokenOut: usdc, amountIn: 10n ** 18n, fee, sqrtPriceLimitX96: 0n }], blockNumber });
  return { blockNumber, amount: formatUnits(result[0], usdcDecimals), symbol: "USDC" };
}
