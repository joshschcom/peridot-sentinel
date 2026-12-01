// Display only historical receipts independently identified by the reviewed manifest and its evidence packet.
const labels = new Map([
  ["model-selected-supply", ["USDC supplied to Aave", "success"]],
  ["model-selected-withdraw", ["USDC withdrawn from Aave", "success"]],
  ["adversarial-policy-loss-101bps", ["Aave loss limit enforced", "reverted"]],
  ["adversarial-excess-budget", ["Aave spending limit enforced", "reverted"]],
]);
export const aaveEvidenceFile = "evidence/release-20261130/mainnet-aave-llm-execution-196.json";

export function aavePilotReceipts(manifest, packet) {
  const session = manifest?.llmSession;
  if (manifest?.schema !== "peridot-mainnet-aave-manifest-v1" || manifest.chainId !== 196 || manifest.status !== "deployed" ||
      session?.status !== "executed-and-verified" || session.evidenceFile !== aaveEvidenceFile || !Array.isArray(session.transactions) ||
      packet?.schema !== "peridot-mainnet-aave-llm-execution-v1" || packet.chainId !== 196 || !Array.isArray(packet.transactions)) return [];
  const receipts = [];
  for (const [id,[label,status]] of labels) {
    const matches = packet.transactions.filter(row => row?.id === id);
    const pins = session.transactions.filter(row => row?.id === id);
    const row = matches[0], pin = pins[0];
    if (matches.length !== 1 || pins.length !== 1 || row.dualRpcMatched !== true || row.status !== status ||
        row.expectedStatus !== status || pin.status !== status || pin.hash !== row.hash || pin.block !== row.block ||
        typeof row.block !== "string" || !/^[1-9][0-9]{0,14}$/.test(row.block) ||
        typeof row.hash !== "string" || !/^0x[0-9a-f]{64}$/i.test(row.hash)) continue;
    receipts.push({id,label,hash:row.hash,blockNumber:Number(row.block)});
  }
  return receipts;
}
