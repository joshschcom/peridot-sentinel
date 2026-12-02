import { PortfolioGettingStarted } from "@/components/portfolio/getting-started";
import Link from "next/link";
import { Art, type ArtName } from "@/components/art/art";
import { AllocationDonut } from "@/components/portfolio/donut";
import { PortfolioDraftLink } from "@/components/portfolio/draft-link";
import { IconArrowRight } from "@/components/ui/icons";

const allocation = [
  { id: "cash", label: "Stablecoins", bps: 5500 },
  { id: "crypto", label: "Crypto assets", bps: 3000 },
];
const capabilities: { title: string; description: string; art: ArtName }[] = [
  { title: "Invest", description: "Choose your assets and give each a target share.", art: "strategies" },
  { title: "Automate", description: "Choose who monitors your plan and when to ask for approval.", art: "automation" },
  { title: "Protect", description: "Set spending limits and retain control of every permission.", art: "protection" },
];

export function PortfolioIntroduction() {
  return (
    <section className="space-y-8 sm:space-y-12" data-testid="portfolio-onboarding" data-next="0">
      <div className="grid items-center gap-8 lg:grid-cols-[1fr_1.04fr] lg:gap-16">
        <header className="min-w-0">
          <p className="text-sm font-medium text-muted">Portfolio</p>
          <h1 className="headline mt-4 max-w-[10ch]">Build your portfolio.</h1>
          <p className="lede mt-4 max-w-md" data-testid="portfolio-disconnected">Choose what to own, how to put it to work and which decisions stay with you. Start with a plan, even before connecting a wallet.</p>
          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
            <PortfolioDraftLink />
            <Link href="/portfolio/create?assistant=draft" className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">Build with Sentinel AI</Link>
            <Link href="/discover" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium hover:underline" data-testid="portfolio-discover">Explore strategies <IconArrowRight size={15} /></Link>
          </div>
        </header>
        <figure className="min-w-0 rounded-widget bg-subtle p-5 sm:p-8" aria-labelledby="illustrative-plan">
          <figcaption className="flex items-center justify-between gap-3 border-b border-line pb-4">
            <span className="font-medium" id="illustrative-plan">Allocation preview</span>
            <span className="rounded-full border border-line-strong px-2.5 py-1 text-xs text-muted">Illustrative</span>
          </figcaption>
          <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-center gap-4 py-6 sm:gap-7 sm:py-9">
            <AllocationDonut slices={allocation} reserveBps={1500} budget="$1,000" />
            <ul aria-label="Illustrative allocation" className="divide-y divide-line">
              {[...allocation, { id: "reserve", label: "Cash reserve", bps: 1500 }].map((slice, index) => (
                <li key={slice.id} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 py-2.5 text-sm">
                  <span className="flex items-center gap-2"><i className={`size-2 shrink-0 rounded-full ${index === 2 ? "bg-line-strong" : (index === 0 ? "bg-fg" : "bg-fg opacity-70")}`} />{slice.label}</span>
                  <span className="num font-medium">{slice.bps / 100}%</span>
                </li>
              ))}
            </ul>
          </div>
          <p className="border-t border-line pt-3 text-xs text-muted">Example targets for a $1,000 plan. Choose your own mix in the Builder.</p>
        </figure>
      </div>
      <PortfolioGettingStarted />
      <div className="grid border-y border-line sm:grid-cols-3">
        {capabilities.map(({ title, description, art }) => (
          <section key={title} className="flex items-center gap-3 border-line py-4 max-sm:border-b max-sm:last:border-b-0 sm:items-start sm:px-4 sm:py-5 sm:first:pl-0 lg:gap-4">
            <Art name={art} tile={false} className="w-16 shrink-0 self-center sm:w-12 lg:w-20" />
            <div className="self-center"><h2 className="text-base font-semibold">{title}</h2><p className="mt-1 text-sm leading-5 text-muted">{description}</p></div>
          </section>
        ))}
      </div>
    </section>
  );
}
