"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui/core";
import { IconActivity, IconBorrow, IconChevronDown, IconCircuit, IconConnect, IconDiscover, IconDocs, IconEarn, IconEvidence, IconMore, IconPortfolio, IconShield, IconStrategy, IconStudio, IconTrade } from "@/components/ui/icons";
import { InstallButton } from "@/components/pwa/install";
import { useOnline } from "@/hooks/use-online";
import { AssistantEntry } from "@/components/intelligence/assistant-panel";
import { Sheet } from "@/components/ui/sheet";
import { AVAILABILITY_LABEL, type Availability } from "@/lib/brand";
import { connectVerified } from "@/lib/connect";
import { EXPANSION } from "@/lib/expansion";
import { Brand } from "./brand";
import { EnvironmentSwitcher } from "./environment-switcher";
import { DeploymentBanner, FixtureBanner, GasBanner, MainnetPilotBanner, NetworkPill, WrongNetworkBanner } from "./status";
import { ThemeToggle } from "./theme-toggle";
import { WalletButton } from "./wallet-button";
import { useEnvironment } from "@/hooks/use-environment";

/**
 * Navigation (run 10, spec §8): five primary destinations in the top bar, the rest under "More".
 *   primary   Portfolio · Strategies · Discover · Trade · Studio
 *   more      Connect · Activity · Docs · Evidence
 *   markets   Earn · Borrow · Circuits: the instruments and the policy library. They are reached from Portfolio and
 *             Studio as well; they sit under More, below the four above, so no page is orphaned.
 * An item is a link only if something real is behind it in this build. "Trade" links to the v2 page when the build
 * holds the public v2 manifest, and is a planned non-link otherwise. Earn and Borrow are two views of the same
 * markets (`?view=`).
 */
interface NavItem {
  key: string;
  label: string;
  icon: typeof IconShield;
  /** Absent for a planned area: rendered as a disabled entry, never as a link. */
  href?: string;
  status?: Exclude<Availability, "live">;
  active: (pathname: string, view: string | null, hash?: string) => boolean;
}

const under = (pathname: string, root: string) => pathname === root || pathname.startsWith(`${root}/`);

const PRIMARY: NavItem[] = [
  // The account policy page belongs to an account shown on Portfolio.
  { key: "portfolio", label: "Portfolio", icon: IconPortfolio, href: "/portfolio", active: (pathname) => under(pathname, "/portfolio") || under(pathname, "/sentinel") },
  { key: "strategies", label: "Strategies", icon: IconStrategy, href: "/strategies", active: (pathname) => under(pathname, "/strategies") },
  { key: "discover", label: "Discover", icon: IconDiscover, href: "/discover", active: (pathname) => under(pathname, "/discover") },
  // v2 is deployed on testnet with a mock venue and the page quotes without executing, so the entry keeps its
  // "In development" status. Without a v2 manifest in the build it stays a planned, non-link entry.
  EXPANSION.manifest.status === "ok" ? { key: "trade", label: "Trade", icon: IconTrade, href: "/trade", status: "development", active: (pathname) => under(pathname, "/trade") } : { key: "trade", label: "Trade", icon: IconTrade, status: "planned", active: () => false },
  { key: "studio", label: "Studio", icon: IconStudio, href: "/studio", active: (pathname) => under(pathname, "/studio") },
];

const SECONDARY: NavItem[] = [
  // Shown without a status chip only while the build holds the verified testnet run (src/lib/connect.ts).
  { key: "connect", label: "Connect", icon: IconConnect, href: "/connect", ...(connectVerified() ? {} : { status: "development" as const }), active: (pathname) => under(pathname, "/connect") },
  { key: "activity", label: "Activity", icon: IconActivity, href: "/activity", active: (pathname) => under(pathname, "/activity") },
  { key: "docs", label: "Docs", icon: IconDocs, href: "/docs", active: (pathname) => under(pathname, "/docs") },
  { key: "evidence", label: "Evidence", icon: IconEvidence, href: "/evidence", active: (pathname) => under(pathname, "/evidence") },
];

const MARKETS: NavItem[] = [
  { key: "earn", label: "Earn", icon: IconEarn, href: "/markets?view=earn", active: (pathname, view) => under(pathname, "/markets") && view !== "borrow" },
  { key: "borrow", label: "Borrow", icon: IconBorrow, href: "/markets?view=borrow", active: (pathname, view) => under(pathname, "/markets") && view === "borrow" },
  { key: "circuits", label: "Circuits", icon: IconCircuit, href: "/circuits", active: (pathname) => under(pathname, "/circuits") },
];

export const NAV_GROUPS: ReadonlyArray<{ key: string; label: string; items: NavItem[] }> = [
  { key: "primary", label: "Primary", items: PRIMARY },
  { key: "more", label: "More", items: SECONDARY },
  { key: "markets", label: "Markets", items: MARKETS },
];

/** Phone tab bar (spec §8): Portfolio, Strategies, Discover and Trade, then "More" for everything else. */
const TAB_KEYS = ["portfolio", "strategies", "discover", "trade"];
const TABS = PRIMARY.filter((item) => TAB_KEYS.includes(item.key));
const SHEET_GROUPS: ReadonlyArray<{ key: string; label: string; items: NavItem[] }> = [
  { key: "more", label: "More", items: [...PRIMARY.filter((item) => !TAB_KEYS.includes(item.key)), ...SECONDARY] },
  { key: "markets", label: "Markets", items: MARKETS },
];

function StatusChip({ status, className }: { status: Exclude<Availability, "live">; className?: string }) {
  return <span className={cx("shrink-0 rounded-full border border-line px-1.5 py-px text-[0.625rem] leading-4 font-medium whitespace-nowrap text-faint", className)}>{AVAILABILITY_LABEL[status]}</span>;
}

/** Top bar link: text only, the current page in full contrast. */
function TopItem({ item, active }: { item: NavItem; active: boolean }) {
  const className = cx("inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[0.9375rem] font-medium transition-colors", active ? "text-fg" : item.href ? "text-muted hover:text-fg" : "cursor-default text-faint");
  const body = (
    <>
      {item.label}
      {item.status ? <StatusChip status={item.status} /> : null}
    </>
  );
  if (!item.href) {
    return (
      <span className={className} aria-disabled="true" data-nav={item.key} data-nav-status={item.status}>
        {body}
      </span>
    );
  }
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined} className={className} data-nav={item.key} data-nav-status={item.status ?? "live"}>
      {body}
    </Link>
  );
}

/** A row in a menu or in the phone sheet: icon, label, optional status. */
function MenuItem({ item, active, onNavigate, quiet = false }: { item: NavItem; active: boolean; onNavigate?: () => void; quiet?: boolean }) {
  const className = cx("flex items-center gap-3 rounded-control px-3 font-medium transition-colors", quiet ? "h-10 text-sm" : "h-11 text-[0.9375rem]", active ? "bg-raised text-fg" : item.href ? "text-muted hover:bg-raised hover:text-fg" : "cursor-default text-faint");
  const body = (
    <>
      <item.icon size={quiet ? 17 : 19} className="shrink-0" />
      <span className="min-w-0 truncate">{item.label}</span>
      {item.status ? <StatusChip status={item.status} className="ml-auto" /> : null}
    </>
  );
  if (!item.href) {
    return (
      <span className={className} aria-disabled="true" data-nav={item.key} data-nav-status={item.status}>
        {body}
      </span>
    );
  }
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined} className={className} onClick={onNavigate} data-nav={item.key} data-nav-status={item.status ?? "live"}>
      {body}
    </Link>
  );
}

function MenuGroups({ groups, view, onNavigate }: { groups: typeof SHEET_GROUPS; view: string | null; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <>
      {groups.map((group, index) => (
        <nav key={group.key} aria-label={group.label} className={cx("flex flex-col gap-0.5", index > 0 && "mt-2 border-t border-line pt-2")} data-nav-group={group.key}>
          {group.items.map((item) => (
            <MenuItem key={item.key} item={item} active={item.active(pathname, view)} onNavigate={onNavigate} quiet={group.key === "markets"} />
          ))}
        </nav>
      ))}
    </>
  );
}

/** Desktop "More": a small menu under the top bar. Closes on Escape, on a click outside and after navigating. */
function MoreMenu({ view }: { view: string | null }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const groups = NAV_GROUPS.filter((group) => group.key !== "primary");
  const active = groups.some((group) => group.items.some((item) => item.active(pathname, view)));
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={root} className="relative">
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-haspopup="menu" className={cx("inline-flex h-10 items-center gap-1 rounded-full px-3.5 text-[0.9375rem] font-medium transition-colors", active || open ? "text-fg" : "text-muted hover:text-fg")} data-nav="more">
        More
        <IconChevronDown size={15} className={cx("transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="absolute top-12 left-0 z-40 w-60 rounded-card border border-line bg-surface p-2" data-testid="more-menu">
          <MenuGroups groups={groups} view={view} onNavigate={() => setOpen(false)} />
          <InstallButton />
        </div>
      ) : null}
    </div>
  );
}

function TopNav({ view }: { view: string | null }) {
  const pathname = usePathname();
  return (
    <div className="hidden items-center xl:flex" data-testid="top-nav">
      <nav aria-label="Primary" className="flex items-center" data-nav-group="primary">
        {PRIMARY.map((item) => (
          <TopItem key={item.key} item={item} active={item.active(pathname, view)} />
        ))}
      </nav>
      <MoreMenu view={view} />
    </div>
  );
}

/** Phone and tablet tab bar: four destinations, plus "More" for the rest. */
function TabBar({ view }: { view: string | null }) {
  const pathname = usePathname();
  const [more, setMore] = useState(false);
  const restActive = SHEET_GROUPS.some((group) => group.items.some((item) => item.active(pathname, view)));
  const tab = (active: boolean, enabled = true) => cx("flex h-16 w-full flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium", active ? "text-fg" : enabled ? "text-faint" : "cursor-default text-faint opacity-60");
  return (
    <>
      <nav aria-label="Primary" className="screen-insets pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg xl:hidden" data-testid="tab-bar">
        <ul className="mx-auto grid max-w-xl grid-cols-5">
          {TABS.map((item) => {
            const active = item.active(pathname, view);
            return (
              <li key={item.key}>
                {item.href ? (
                  <Link href={item.href} aria-current={active ? "page" : undefined} className={tab(active)} data-nav={item.key} data-nav-status={item.status ?? "live"} title={item.status ? `${item.label} · ${AVAILABILITY_LABEL[item.status]}` : undefined}>
                    <item.icon size={22} strokeWidth={active ? 2 : 1.6} />
                    {item.label}
                  </Link>
                ) : (
                  <span className={tab(false, false)} aria-disabled="true" data-nav={item.key} data-nav-status={item.status} title={item.status ? `${item.label} · ${AVAILABILITY_LABEL[item.status]}` : undefined}>
                    <item.icon size={22} strokeWidth={1.6} />
                    {item.label}
                  </span>
                )}
              </li>
            );
          })}
          <li>
            <button type="button" onClick={() => setMore(true)} aria-haspopup="dialog" className={tab(restActive)} data-nav="more">
              <IconMore size={22} strokeWidth={restActive ? 2 : 1.6} />
              More
            </button>
          </li>
        </ul>
      </nav>
      <Sheet open={more} onClose={() => setMore(false)} title="More">
        <div data-testid="more-nav">
          <MenuGroups groups={SHEET_GROUPS} view={view} onNavigate={() => setMore(false)} />
          <InstallButton />
        </div>
      </Sheet>
    </>
  );
}

/** `?view=` decides between Earn and Borrow. Read through Suspense so statically rendered pages keep prerendering. */
function WithView({ children }: { children: (view: string | null) => ReactNode }) {
  const params = useSearchParams();
  return <>{children(params.get("view"))}</>;
}
const viewAware = (render: (view: string | null) => ReactNode) => (
  <Suspense fallback={render(null)}>
    <WithView>{render}</WithView>
  </Suspense>
);

/** Preserve the originating Builder step through a reviewed product flow in this tab. */
function DraftReturn() {
  const path = usePathname();
  const supplied = useSearchParams().get("builderStep");
  const section = path.split("/")[1] ?? "";
  const eligible = ["markets", "trade", "strategies", "connect"].includes(section) || path === "/discover/opportunities";
  const current = eligible && supplied && /^[1-7]$/.test(supplied) ? supplied : null;
  const [saved, setSaved] = useState<{ section: string; step: string } | null>(null);
  useEffect(() => {
    const key = "peridot-builder-return";
    try {
      if (current) {
        const scope = { section, step: current };
        sessionStorage.setItem(key, JSON.stringify(scope));
        setSaved(scope);
      } else {
        const prior = JSON.parse(sessionStorage.getItem(key) ?? "null");
        if (eligible && prior?.section === section && typeof prior.step === "string" && /^[1-7]$/.test(prior.step)) {
          setSaved({ section, step: prior.step });
        } else {
          sessionStorage.removeItem(key);
          setSaved(null);
        }
      }
    } catch { setSaved(null); }
  }, [current, section, eligible]);
  const step = current ?? (eligible && saved?.section === section ? saved.step : null);
  return step ? <Link href={`/portfolio/create?step=${step}`} className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-medium underline-offset-4 hover:underline" data-testid="return-to-portfolio-draft"><span aria-hidden="true">←</span> Back to portfolio draft</Link> : null;
}

export function AppShell({ children }: { children: ReactNode }) {
  const online = useOnline();
  const onboarding = usePathname() === "/portfolio/create";
  const { isMainnet } = useEnvironment();
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-inverse focus:px-4 focus:py-2 focus:text-sm focus:text-on-inverse">
        Skip to content
      </a>
      <div className="sticky top-0 z-30 bg-bg pt-[env(safe-area-inset-top)]">
        {!online && <p role="status" className="border-b border-line bg-subtle px-4 py-2 text-center text-sm">You’re offline. Reconnect for current balances and transactions.</p>}
        <MainnetPilotBanner />
        <FixtureBanner />
        <DeploymentBanner />
        <WrongNetworkBanner />
        <GasBanner />
        <header className="screen-insets border-b border-line bg-bg" data-testid="app-header">
          <div className="mx-auto flex h-16 max-w-[90rem] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-6">
              <Brand compact />
              {viewAware((view) => (
                <TopNav view={view} />
              ))}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <div className="mr-1.5 hidden md:block">
                <EnvironmentSwitcher labels="short" />
              </div>
              <Suspense fallback={null}><AssistantEntry /></Suspense>
              <ThemeToggle />
              <WalletButton />
            </div>
          </div>
          {/* Below the tablet width the selector gets its own row, so the active network is never truncated. */}
          <div className="px-4 pb-2.5 sm:px-6 md:hidden">
            <EnvironmentSwitcher compact />
          </div>
        </header>
      </div>

      <main id="main" className="page flex-1 pt-8 pb-16 sm:pt-12 lg:pb-24">
        <Suspense fallback={null}><DraftReturn /></Suspense>
        {children}
      </main>

      {/* Network identity and the standing caveat, on every app page. The tab bar sits below it on phones. */}
      <footer className={cx("border-t border-line", onboarding ? "pb-32 lg:pb-0" : "pb-20 xl:pb-0")} data-testid="app-footer">
        <div className="page flex flex-col gap-3 py-5 text-xs text-faint sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <NetworkPill />
            <p className="min-w-0" data-testid="shell-caveat">
              {isMainnet ? "X Layer Mainnet (196) read-only view. Restricted founder pilot; unverified writes disabled. Not audited." : "Experimental test profile. Test tokens have no value. Not audited."}
            </p>
          </div>
          <nav aria-label="Reference" className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1">
            <Link href="/docs" className="hover:text-fg">
              Docs
            </Link>
            <Link href="/evidence" className="hover:text-fg">
              Evidence
            </Link>
          </nav>
        </div>
      </footer>

      {onboarding ? null : viewAware((view) => (
        <TabBar view={view} />
      ))}
    </div>
  );
}

export function SubNav({ items }: { items: ReadonlyArray<{ href: string; label: string }> }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Section" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex gap-1 border-b border-line">
        {items.map((item) => {
          const active = pathname === item.href;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cx("-mb-px flex h-11 items-center border-b-2 px-3 text-[0.9375rem] font-medium whitespace-nowrap", active ? "border-fg text-fg" : "border-transparent text-muted hover:text-fg")}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
