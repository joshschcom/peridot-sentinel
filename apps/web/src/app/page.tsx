import Link from "next/link";
import { Art, type ArtName } from "@/components/art/art";
import { PilotProof } from "@/components/landing/pilot-proof";
import { HeroPreview } from "@/components/landing/hero-preview";
import { LandingNetworkLabel } from "@/components/shell/environment-switcher";
import { Brand } from "@/components/shell/brand";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { ButtonLink } from "@/components/ui/core";
import { Disclosures } from "@/components/domain/disclosures";
import { StrategyBadge } from "@/components/domain/strategy-bits";
import { STRATEGY_CONTEXT } from "@/lib/strategy-context";
import { IconArrowRight, IconArrowUpRight } from "@/components/ui/icons";
import { CURATED, modeLabel, templateAvailability } from "@/lib/strategy";
import { TARGET_KIND, xLayerMainnet, xLayerTestnet } from "@/lib/chains";
import { CONSUMER_STRATEGIES } from "@/lib/consumer-strategies";
import { BRAND } from "@/lib/brand";
import { DEFAULT_ENVIRONMENT, LOCKED_ENVIRONMENT, mainnetStatusSummary } from "@/lib/environment";
import { EXPANSION } from "@/lib/expansion";
import { OKX_SWITCHES } from "@/lib/okx-switches";
import { TAPEOUT } from "@/lib/tapeout";
import { RUNTIME } from "@/services/runtime";

/**
 * Landing page (run 10, redesign spec §7): a hero and four editorial sections, one idea each, then the closing
 * call to action. The status list, the limits and the mechanism moved to /evidence and /docs; what
 * stays here is one compact status row and the six standing disclosures.
 */

// Primary destinations only; Trade is listed while the build holds the v2 manifest behind its page.
const NAV = [
  { href: "/portfolio", label: "Portfolio" },
  { href: "/strategies", label: "Strategies" },
  { href: "/discover", label: "Discover" },
  ...(EXPANSION.manifest.status === "ok" ? [{ href: "/trade", label: "Trade" }] : []),
  { href: "/studio", label: "Studio" },
];

const RESOURCES = [
  { href: "/connect", label: "Connect" },
  { href: "/activity", label: "Activity" },
  { href: "/docs", label: "Docs" },
  { href: "/evidence", label: "Evidence" },
];

export default function LandingPage() {
  const testnetLanding = LOCKED_ENVIRONMENT === "testnet";
  const deployed = RUNTIME.manifest.state === "deployed" && TARGET_KIND === "testnet";
  // Derived from the committed switches, so the line cannot claim a mainnet read that is turned off.
  const mainnet = mainnetStatusSummary(TAPEOUT, OKX_SWITCHES);
  const mainnetDefault = (LOCKED_ENVIRONMENT ?? DEFAULT_ENVIRONMENT) === "mainnet";
  const reads = [...(mainnet.okxAvailableNames.length > 0 ? [`wallet balances on ${mainnet.okxAvailableNames.join(", ")}`] : []), ...(mainnet.okxQuoteAvailable ? ["an indicative price"] : [])];
  const mainnetReads = reads.length > 0 ? `View ${reads.join(" and ")} through OKX Onchain OS.` : "Read-only. No OKX Onchain OS read is switched on in this build.";
  const circuitCount = mainnet.publishedCircuits;
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-bg">
        <div className="mx-auto flex h-16 max-w-[90rem] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-4 lg:gap-8">
            <div className="flex items-center gap-2 sm:gap-3"><Brand /><LandingNetworkLabel /></div>
            <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
              {NAV.map((item) => (
                <Link key={item.href} href={item.href} className="inline-flex h-10 items-center rounded-full px-3.5 text-[0.9375rem] font-medium text-muted hover:text-fg">
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-1.5">
            <ThemeToggle />
            <ButtonLink href="/portfolio" size="sm" className="h-10 px-4" data-testid="launch-app">
              Launch app
            </ButtonLink>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="page grid items-center gap-12 pt-12 pb-[calc(var(--space-section)/2)] sm:pt-16 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:pt-20" data-section="hero">
          <div className="min-w-0">
            <p className="inline-flex min-h-8 items-center gap-2 rounded-full border border-line px-3 py-1 text-xs font-medium text-muted" data-testid="hero-availability">
              <span className={`size-1.5 rounded-full ${testnetLanding ? "bg-warning" : mainnetDefault ? "bg-success" : "bg-accent"}`} aria-hidden="true" />
              {testnetLanding ? "X Layer Testnet (1952) · test tokens only" : "X Layer Mainnet (196) · Read-only & founder pilots"}
            </p>
            <h1 className="display mt-7" data-testid="headline">
              Your finances.
              <br />
              On autopilot.
            </h1>
            <p className="lede mt-7 max-w-xl" data-testid="supporting">
              {BRAND.supporting}
            </p>
            <div className="mt-10 flex flex-col gap-3 xs:flex-row">
              <ButtonLink href="/portfolio" size="lg" data-testid="cta-start">
                Get started
              </ButtonLink>
              <ButtonLink href="/discover" size="lg" variant="secondary" data-testid="cta-explore">
                Explore strategies
              </ButtonLink>
            </div>
            <p className="mt-8 text-[0.8125rem] text-faint" data-testid="hero-mainnet">
              {circuitCount} published native TapeOut circuits (#2–#6) and verified founder pilots on X Layer Mainnet (196). Public mainnet access is read-only; funding and delegated execution are restricted to founder pilot accounts.
            </p>
          </div>
          <div className="min-w-0">
            <HeroPreview />
          </div>
        </section>

        <PilotProof />

        {/* A. Automation */}
        <Feature id="automation" art="automation" title="Let your AI do the work." body="Connect an external agent to review a strategy. Each financial operation needs a separate owner grant." href="/connect" cta="Connect your AI" />

        {/* B. Discovery: the real templates, straight from the catalogue Discover uses */}
        <Feature id="discovery" art="strategies" flip title="Find your strategy." body="Ready-made strategies you can read before you adopt them." href="/discover" cta="Explore strategies">
          <ul className="mt-8 divide-y divide-line border-y border-line" data-testid="landing-templates">
            {testnetLanding ? CURATED.map((entry) => {
              const availability = templateAvailability(entry.template, STRATEGY_CONTEXT);
              return (
                <li key={entry.hash} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4" data-landing-template={entry.template.profile} data-availability={availability.status}>
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold tracking-tight">{entry.template.name}</h3>
                    <p className="text-sm text-muted">{modeLabel(entry.template)}</p>
                  </div>
                  <StrategyBadge status={availability.status} />
                </li>
              );
            }) : CONSUMER_STRATEGIES.filter(({ slug }) => slug === "everyday-savings" || slug === "passive-income").map((product) => (
              <li key={product.slug}>
                <Link href={`/discover/${product.slug}`} className="flex items-center justify-between gap-4 py-4 hover:underline">
                  <span className="font-medium">{product.name}</span>
                  <span className="inline-flex items-center gap-2 text-sm text-muted">Portfolio plan <IconArrowRight size={16} /></span>
                </Link>
              </li>
            ))}
          </ul>
        </Feature>

        {/* C. Creation */}
        <Feature id="creation" art="studio" title="Build something of your own." body="Create a strategy or a lending market, then share it for others to adopt." href="/studio" cta="Open Studio" />

        {/* D. Control */}
        <Feature id="control" art="protection" flip title="Always your rules." body="Software can act for you. It can never act past you." href="/docs" cta="How it works">
          <ul className="mt-8 divide-y divide-line border-y border-line text-[0.9375rem] font-medium" data-testid="landing-rules">
            <li className="py-3.5">Limits are checked on-chain, on every action.</li>
            <li className="py-3.5">Only you can withdraw.</li>
            <li className="py-3.5">You can revoke an operator’s authority on-chain.</li>
          </ul>
        </Feature>

        {/* E. Closing: the brand tagline, once */}
        <section className="page section-y" data-section="cta">
          <div className="rounded-tile bg-inverse px-6 py-16 text-center text-on-inverse sm:px-12 sm:py-24">
            <h2 className="headline mx-auto max-w-4xl" data-testid="tagline">
              {BRAND.tagline}
            </h2>
            <div className="mt-10 flex flex-col items-center justify-center gap-3 xs:flex-row">
              <Link href="/portfolio" className="inline-flex h-13 w-full items-center justify-center gap-2 rounded-full bg-bg px-7 font-medium text-fg hover:opacity-90 xs:w-auto" data-testid="cta-start-closing">
                Get started
              </Link>
              <Link href="/discover" className="inline-flex h-13 w-full items-center justify-center rounded-full border border-on-inverse px-7 font-medium hover:opacity-80 xs:w-auto">
                Explore strategies
              </Link>
            </div>
          </div>
        </section>

        {/* Network and availability, compact. The detail behind each line is on /evidence. */}
        <section className="page pb-[calc(var(--space-section)/2)]" aria-label="Network and availability" data-testid="landing-status">
          <dl className="grid gap-x-10 gap-y-8 md:grid-cols-2">
            <StatusItem tone="success" label="X Layer Mainnet · chain 196">
              {mainnetReads} {circuitCount} native TapeOut circuits (#2–#6) published on CPU #410; verified founder pilots on Uniswap V3 (#4, closed), Spark spUSDC (#5, closed), and Aave V3 USDC (#6, closeout pending). Founder accounts are closed to public deposits and public browser writes remain disabled.
            </StatusItem>
            <StatusItem tone="warning" label="X Layer Testnet · chain 1952">
              {deployed ? "Testnet contracts use mock tokens, a mock price feed and a development reference processor. Test tokens have no monetary value." : "This build has no verified testnet deployment. Example data is labelled and transactions are disabled."}
              <Disclosures className="mt-3" />
            </StatusItem>
          </dl>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="page grid gap-10 py-14 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div>
            <Brand />
            <p className="mt-5 max-w-xs text-sm text-muted" data-testid="positioning">
              {BRAND.name} — {BRAND.positioning}
            </p>
            <p className="mt-3 max-w-xs text-xs text-faint">Experimental, unaudited software. Mainnet pilot evidence documents the founder’s accounts. Nothing here is an offer, a yield promise or financial advice.</p>
          </div>
          <FooterColumn title="Product" links={NAV.map((item) => ({ ...item, external: false }))} />
          <FooterColumn title="Resources" links={RESOURCES.map((item) => ({ ...item, external: false }))} />
          <FooterColumn
            title="Network"
            links={[
              { href: xLayerTestnet.blockExplorers.default.url, label: "Testnet explorer", external: true },
              { href: xLayerMainnet.blockExplorers.default.url, label: "X Layer explorer", external: true },
              { href: "https://web3.okx.com/onchainos/dev-docs/xlayer/developer/build-on-xlayer/about-xlayer", label: "X Layer docs", external: true },
              { href: "https://github.com/TapeOutProtocol/TAPs", label: "TapeOut TAPs", external: true },
            ]}
          />
        </div>
      </footer>
    </div>
  );
}

/** One editorial section: a large studio tile and a short statement, alternating sides. */
function Feature({ id, art, title, body, href, cta, flip = false, children }: { id: string; art: ArtName; title: string; body: string; href: string; cta: string; flip?: boolean; children?: React.ReactNode }) {
  return (
    <section className="page section-y" data-section={id} data-testid="landing-section">
      <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-20">
        <Art name={art} className={flip ? "lg:order-2" : ""} />
        <div className="min-w-0">
          <h2 className="headline">{title}</h2>
          <p className="lede mt-6 max-w-md">{body}</p>
          {children}
          <Link href={href} className="mt-8 inline-flex h-11 items-center gap-2 text-[0.9375rem] font-medium underline-offset-4 hover:underline" data-testid={`landing-link-${id}`}>
            {cta} <IconArrowRight size={17} />
          </Link>
        </div>
      </div>
    </section>
  );
}

function StatusItem({ label, tone, children }: { label: string; tone?: "warning" | "success"; children: React.ReactNode }) {
  return (
    <div className="border-t border-line pt-5">
      <dt className="flex items-center gap-2 text-sm font-medium">
        {tone ? <span className={`size-1.5 rounded-full ${tone === "success" ? "bg-success" : "bg-warning"}`} aria-hidden="true" /> : null}
        {label}
      </dt>
      <dd className="mt-2 text-sm text-muted">{children}</dd>
    </div>
  );
}

function FooterColumn({ title, links }: { title: string; links: Array<{ href: string; label: string; external: boolean }> }) {
  return (
    <div>
      <h2 className="text-sm font-medium">{title}</h2>
      <ul className="mt-3 space-y-0.5">
        {links.map((link) => (
          <li key={link.href}>
            {link.external ? (
              <a href={link.href} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 rounded text-sm text-muted hover:text-fg">
                {link.label} <IconArrowUpRight size={13} />
              </a>
            ) : (
              <Link href={link.href} className="inline-flex min-h-9 items-center rounded text-sm text-muted hover:text-fg">
                {link.label}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
