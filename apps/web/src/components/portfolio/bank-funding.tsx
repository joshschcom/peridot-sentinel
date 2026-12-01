import {bridgeStages,type BridgeFunding} from "@/lib/intelligence/bridge-funding";

export function BankFunding({status}:{status:BridgeFunding}) {
  return <section className="space-y-3 rounded-card border border-line bg-surface p-5" data-testid="bank-funding">
    <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Bank transfer with Bridge</h3>
      {status.state === "planned" && <span className="rounded-full border border-line px-2.5 py-1 text-xs">Planned</span>}</div>
    {status.state === "reported" ? <div className="space-y-2 text-sm" role="status">
      <p className="font-medium">{bridgeStages[status.stage]}</p><p className="text-muted">Last reported {status.observedAt}</p>
      {status.ibanEnding && <p>Virtual IBAN ending in {status.ibanEnding}</p>}
      {status.transactionHash && <p className="break-all font-mono text-xs">Transaction {status.transactionHash}</p>}
    </div> : <p className="text-sm text-muted">{status.state === "planned" ? "Bank funding is planned. Choose an available wallet funding method to continue today." : "Your bank funding status could not be verified."}</p>}
    <details className="border-t border-line text-sm"><summary className="min-h-11 cursor-pointer py-3 font-medium">How bank funding will work</summary>
      <ol className="list-decimal space-y-2 pl-5 text-muted">
        <li>Complete identity verification. Eligibility follows the verification review.</li>
        <li>Eligible customers receive a virtual deposit IBAN.</li>
        <li>After a transfer arrives, the service tracks settlement into stablecoins.</li>
        <li>Funding completes when the portfolio receives the confirmed deposit. Transfers needing recovery receive a separate support status.</li>
      </ol>
    </details>
  </section>;
}
