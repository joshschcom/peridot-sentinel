import Link from "next/link";
import { ProtocolIcon } from "../marks";
import { explorerAddressUrl } from "../../lib/chains";
import { aaveOwnerCheck, proofCircuits, proofProcessor, proofVenues, type ProofReceipt } from "../../lib/mainnet-proof";

const external = "font-medium text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg";

function ReceiptLink({ record }: { record: ProofReceipt }) {
  return <li className="grid gap-1 border-b border-line py-2 text-sm sm:grid-cols-[minmax(0,1fr)_auto]">
    <a className={external} href={record.href} target="_blank" rel="noreferrer">{record.label} ↗</a>
    <span className="num text-xs text-muted">{record.status === "success" ? "Settled" : "Reverted"} · Block {record.block.toLocaleString("en-US")}</span>
  </li>;
}

export function MainnetProof({ expanded = false }: { expanded?: boolean }) {
  return <section id="mainnet-proof" aria-labelledby="mainnet-proof-title" className="scroll-mt-24" data-testid="mainnet-proof">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h2 id="mainnet-proof-title" className="section-title">Verified on X Layer mainnet</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">An external AI chose these actions for a founder-funded account at each protocol. A restricted operator submitted them on chain 196. The owner set the permissions and could revoke them.</p>
      </div>
      {!expanded && <Link href="/evidence#mainnet-proof" className={external}>Inspect the evidence ↗</Link>}
    </div>
    <div className="mt-6 grid gap-5 md:grid-cols-3">
      {proofVenues.map(venue => <article key={venue.key} className="min-w-0 border-t border-line-strong pt-4">
        <h3 className="flex items-center gap-2 text-base font-semibold"><ProtocolIcon protocol={venue.key} label="" size={26} />{venue.title}</h3>
        <p className="mt-2 text-sm leading-6 text-muted">{venue.description}</p>
        <ul className="mt-2">{venue.executions.map(record => <ReceiptLink key={record.href} record={record} />)}</ul>
        {expanded && <details className="mt-1 text-sm"><summary className="cursor-pointer py-3 font-medium">Circuit #{venue.circuit} and account controls</summary>
          <a className={external} href={explorerAddressUrl(196, venue.account)!} target="_blank" rel="noreferrer">Pilot account ↗</a>
          <ul>{venue.controls.map(record => <ReceiptLink key={record.href} record={record} />)}</ul>
          <a className={external + " mt-3 inline-block"} href={`/evidence/sessions/${venue.key}`}>Read the recorded AI session summary ↗</a>
        </details>}
      </article>)}
    </div>
    <details open={expanded || undefined} className="mt-5 border-y border-line py-3">
      <summary className="cursor-pointer text-sm font-medium">{proofCircuits.length} native policy circuits on TapeOut CPU #{proofProcessor.index}</summary>
      <p className="mt-3 max-w-2xl text-sm text-muted">Each publication transaction assigned a circuit ID on the <a href={proofProcessor.href} className={external} target="_blank" rel="noreferrer">public processor ↗</a>. The three execution accounts used circuits #4, #5 and #6.</p>
      <ul className="mt-2 divide-y divide-line">{proofCircuits.map(circuit => <li key={circuit.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2 text-sm">
        <a href={circuit.href} className={external} target="_blank" rel="noreferrer">#{circuit.id} · {circuit.name} ↗</a>
        <span className="num text-xs text-muted">{circuit.gates} gates · Publication receipt</span>
      </li>)}</ul>
    </details>
    {expanded && <div className="mt-5 grid gap-5 text-sm md:grid-cols-2">
      <div><h3 className="font-semibold">What the model chose</h3><p className="mt-1 leading-6 text-muted">Recorded Codex sessions attribute the five settled actions above to the model. The signing key stayed with the restricted operator. The deliberate price and budget violations were separate tests. A reverted receipt records a mined call that changed no position.</p></div>
      <div><h3 className="font-semibold">Reads and recovery tests</h3><p className="mt-1 leading-6 text-muted">{aaveOwnerCheck && <>A simulated Aave owner withdrawal returned {aaveOwnerCheck.simulatedError} when called by the operator. </>}The Spark session also simulated an operator withdrawal and a cross-operation swap. Owner recovery during a simulated processor outage was tested on a local fork. The two Uniswap account withdrawals above have public mainnet receipts.</p></div>
    </div>}
    <p className="mt-4 text-xs leading-5 text-muted">These receipts cover the founder-funded pilot. Public mainnet trading and borrowing remain gated. Uniswap is a trademark of Uniswap Labs.</p>
  </section>;
}
