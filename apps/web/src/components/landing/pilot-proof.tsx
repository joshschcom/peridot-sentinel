import Link from "next/link";
import { proofCircuits, proofVenues } from "@/lib/mainnet-proof";
import { ProtocolIcon } from "../marks";
import { IconArrowRight, IconArrowUpRight } from "../ui/icons";

export function PilotProof() {
  return (
    <section id="mainnet-proof" aria-labelledby="pilot-proof-title" data-testid="mainnet-proof" className="scroll-mt-20 border-y border-line bg-subtle">
      <div className="page py-12 sm:py-16 lg:py-20">
        <p className="text-sm font-medium text-muted">X Layer Mainnet · Founder pilot</p>
        <div className="mt-4 grid items-end gap-6 lg:grid-cols-2 lg:gap-16">
          <h2 id="pilot-proof-title" className="headline">On-chain proof.</h2>
          <p className="max-w-xl text-base leading-relaxed text-muted">
            Sentinel published {proofCircuits.length} native TapeOut policy circuits. In a closed pilot, an external AI chose operations across {proofVenues.length} protocols. The owner set the permissions.
          </p>
        </div>
        <ul className="mt-8 grid overflow-hidden rounded-card border border-line bg-surface md:grid-cols-3">
          {proofVenues.map(venue => (
            <li key={venue.key} className="border-line p-5 max-md:border-b max-md:last:border-0 md:border-r md:last:border-0 lg:p-7">
              <a href={venue.executions[0].href} target="_blank" rel="noreferrer" className="group block" aria-label={`View the ${venue.title} founder-pilot transaction`}>
                <span className="flex items-center gap-2 font-semibold"><ProtocolIcon protocol={venue.key} size={26} label="" />{venue.title}<IconArrowUpRight size={16} className="ml-auto text-muted" /></span>
                <span className="mt-2 block text-sm leading-6 text-muted group-hover:text-fg">{venue.description}</span>
              </a>
            </li>
          ))}
        </ul>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
          <p className="max-w-xl text-sm leading-6 text-muted">The native swap policy rejected an out-of-bounds trade. The owner revoked the operator and withdrew the remaining funds.</p>
          <Link href="/evidence#mainnet-proof" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium underline-offset-4 hover:underline">View pilot receipts <IconArrowRight size={16} /></Link>
        </div>
      </div>
    </section>
  );
}
