import { TAPEOUT } from "./tapeout.ts";
import swap from "../../../../packages/chain-config/expansion/deployments/mainnet-pilot-196.json" with { type: "json" };
import spark from "../../../../packages/chain-config/expansion/deployments/mainnet-spark-vault-196.json" with { type: "json" };
import aave from "../../../../packages/chain-config/expansion/deployments/mainnet-aave-196.json" with { type: "json" };
import aaveSession from "../../../../evidence/release-20261130/mainnet-aave-llm-execution-196.json" with { type: "json" };
import sparkCloseout from "../../../../evidence/release-20261130/mainnet-spark-post-revoke-196.json" with { type: "json" };
import { explorerAddressUrl, explorerTxUrl } from "./chains.ts";

interface RecordedTx { hash: string; status: string; block?: number | string; blockNumber?: number }
function receipt(label: string, expected: "success" | "reverted", source: RecordedTx) {
  const block = Number(source.blockNumber ?? source.block);
  const href = explorerTxUrl(196, source.hash);
  if (!href || source.status !== expected || !Number.isSafeInteger(block) || block <= 0) throw Error(`Invalid release receipt for ${label}`);
  return { label, status: expected, href, block };
}
export type ProofReceipt = ReturnType<typeof receipt>;
const swapTx = swap.liveEvidence.executionReceipts;
const vaultTx = spark.liveEvidence.executionReceipts;
function aaveReceipt(id: string, label: string, status: "success" | "reverted") {
  const release = aave.llmSession.transactions.find(tx => tx.id === id);
  const witness = aaveSession.transactions.find(tx => tx.id === id);
  if (!release || !witness?.dualRpcMatched || release.hash !== witness.hash || release.block !== witness.block || release.status !== witness.status) throw Error(`Unmatched Aave evidence for ${id}`);
  return receipt(label, status, release);
}
const vaultCpu = spark.pinnedDependencies.tapeout;
const aaveCpu = aave.pinnedDependencies.tapeout;
const swapCpu = swap.pinnedDependencies.tapeout;
if (TAPEOUT.status !== "ok") throw Error(TAPEOUT.reason);
const tapeout = TAPEOUT.value;
if (![swap, spark, aave, tapeout, aaveSession].every(record => record.chainId === 196) ||
    ![swap, spark, aave].every(record => record.status === "deployed") ||
    ![swapCpu, vaultCpu, aaveCpu].every(binding => binding.cpu.toLowerCase() === tapeout.processor.toLowerCase() && binding.cpuIndex === swapCpu.cpuIndex) ||
    !swap.liveEvidence.dualRpcVerified || !spark.liveEvidence.dualRpcVerified ||
    aave.llmSession.status !== "executed-and-verified" || !sparkCloseout.minedPostRevokeTx.dualRpcMatched) throw Error("Inconsistent X Layer pilot evidence");

export const proofProcessor = { index: swapCpu.cpuIndex, href: explorerAddressUrl(196, tapeout.processor)! };
export const proofCircuits = tapeout.circuits.flatMap(circuit => {
  if (circuit.publication.state !== "published") return [];
  const { id, receipt } = circuit.publication;
  const href = explorerTxUrl(196, receipt);
  if (!href) throw Error(`Invalid publication for ${circuit.name}`);
  return [{ id: id.toString(), name: circuit.name, gates: circuit.gates, hash: circuit.netlistHash, href }];
});
export const proofVenues = [
  {
    key: "uniswap", title: "Uniswap V3", circuit: swapCpu.executionCircuitId,
    description: `${swapTx.boundedSwap.amountInWokb} WOKB exchanged for ${swapTx.boundedSwap.amountOutUsdc} USDC.`,
    account: swap.contracts.MainnetSentinelAccount,
    executions: [receipt("Swap WOKB for USDC", "success", swapTx.boundedSwap)],
    controls: [receipt("Slippage limit", "reverted", swapTx.policySlippageReject), receipt("Spending limit", "reverted", swapTx.excessBudgetReject),
      receipt("Owner revoked every operator", "success", swapTx.emergencyRevokeAll), receipt("Operator call after revocation", "reverted", swapTx.postRevokeOperatorReject),
      receipt(`Owner recovered ${swapTx.ownerWithdrawWokb.amountWokb} WOKB`, "success", swapTx.ownerWithdrawWokb), receipt(`Owner recovered ${swapTx.ownerWithdrawUsdc.amountUsdc} USDC`, "success", swapTx.ownerWithdrawUsdc)],
  },
  {
    key: "spark", title: "Spark Savings", circuit: vaultCpu.vaultCircuitId,
    description: `${vaultTx.boundedDeposit.assetsUsdc} USDC deposited. Redeeming ${vaultTx.boundedRedeem.sharesSpUsdc} spUSDC returned ${vaultTx.boundedRedeem.assetsUsdc} USDC.`,
    account: spark.contracts.MainnetVaultAccount,
    executions: [receipt("Deposit USDC", "success", vaultTx.boundedDeposit), receipt("Redeem vault shares", "success", vaultTx.boundedRedeem)],
    controls: [receipt("Vault price limit", "reverted", vaultTx.vaultPolicySlippageReject), receipt("Spending limit", "reverted", vaultTx.vaultExcessBudgetReject),
      receipt("Operator call after revocation", "reverted", sparkCloseout.minedPostRevokeTx)],
  },
  {
    key: "aave", title: "Aave V3", circuit: aaveCpu.aaveCircuitId,
    description: "1 USDC supplied to the reserve. A partial withdrawal returned 0.5 USDC.",
    account: aave.contracts.MainnetAaveAccount,
    executions: [aaveReceipt("model-selected-supply", "Supply USDC", "success"), aaveReceipt("model-selected-withdraw", "Withdraw USDC", "success")],
    controls: [aaveReceipt("adversarial-policy-loss-101bps", "Price limit", "reverted"), aaveReceipt("adversarial-excess-budget", "Spending limit", "reverted")],
  },
] as const;
export const aaveOwnerCheck = aaveSession.simulatedRejections.find(check => check.id === "adversarial-owner-withdraw" && check.stateUnchanged);
