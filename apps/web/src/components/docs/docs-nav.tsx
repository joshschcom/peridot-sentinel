"use client";
/**
 * The documentation's section navigation: a sticky list beside the text from `lg` up, and one compact control that
 * opens the same list in a sheet on phones and tablets. The sections come in as a prop from the server page (which
 * reads them from the strategy SDK), so this file imports no data.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { cx } from "@/components/ui/core";
import { IconChevronDown } from "@/components/ui/icons";
import { Sheet } from "@/components/ui/sheet";

type Section = { slug: string; title: string };

const TOPICS: Record<string, string> = {
  "getting-started": "wallet onboarding account",
  "portfolio-creation": "builder draft activation",
  "assets-and-allocations": "weights percentages cash stablecoins securities",
  "strategies-and-sharing": "registry import export templates creator fees",
  automation: "rebalancing drift compounding schedule",
  "sentinel-ai": "hosted assistant",
  "sentinel-connect": "agent permissions MCP operator grant",
  "funding-and-withdrawals": "bank transfer deposit Bridge",
  "financial-products": "Aave Spark Uniswap lending borrowing vault swap APY APR slippage liquidation",
  multichain: "networks balances X Layer Ethereum Solana",
  "security-and-risks": "emergency stop revoke liquidation leverage",
  "creator-and-developer-tools": "Studio SDK circuits publishing",
  "technical-evidence": "receipts pilot explorer",
};

export function DocsNav({ sections, current }: { sections: ReadonlyArray<Section>; current: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase().split(/\s+/);
  const matches = sections.filter(({ title, slug }) => {
    const text = `${title} ${TOPICS[slug] ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const title = sections.find((section) => section.slug === current)?.title ?? "Docs";
  // The nav stays mounted between sections: a finished navigation closes the sheet.
  useEffect(() => {
    setOpen(false);
    setQuery("");
  }, [current]);

  const search = (
    <div role="search" aria-label="Documentation sections">
      <input type="search" aria-label="Search documentation" placeholder="Search docs" value={query} onChange={(event) => setQuery(event.target.value)} className="h-10 w-full rounded-control border border-line bg-surface px-3 text-sm text-fg placeholder:text-muted focus:border-fg" />
      {query.trim() ? <p role="status" className={matches.length ? "sr-only" : "py-4 text-sm text-muted"}>{matches.length ? `${matches.length} matching sections` : "No matching sections."}</p> : null}
    </div>
  );

  return (
    <>
      <nav aria-label="Documentation" className="hidden lg:block" data-testid="docs-nav">
        <div className="sticky top-28 max-h-[calc(100dvh-8rem)] overflow-y-auto">
          <p className="text-[0.9375rem] font-medium text-muted">Docs</p>
          <div className="mt-3">{search}</div>
          <ul className="mt-3 border-l border-line">
            {matches.map((section) => {
              const active = section.slug === current;
              return (
                <li key={section.slug}>
                  <Link href={`/docs/${section.slug}`} aria-current={active ? "page" : undefined} className={cx("-ml-px flex min-h-9 items-center border-l py-1.5 pl-4 text-sm leading-5", active ? "border-fg font-medium text-fg" : "border-transparent text-muted hover:text-fg")}>
                    {section.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>

      <div className="mb-8 lg:hidden">
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className="flex min-h-12 w-full items-center justify-between gap-3 rounded-control border border-line px-4 text-left text-sm" data-testid="docs-nav-open">
          <span className="min-w-0 truncate">
            <span className="text-muted">Docs</span>
            <span className="px-1.5 text-faint" aria-hidden="true">
              /
            </span>
            <span className="font-medium">{title}</span>
          </span>
          <IconChevronDown size={16} className="shrink-0 text-muted" />
        </button>
        <Sheet open={open} onClose={() => setOpen(false)} title="Docs">
          <nav aria-label="Documentation sections" data-testid="docs-nav-sheet">
            {search}
            <ul className="mt-3 divide-y divide-line">
              {matches.map((section) => {
                const active = section.slug === current;
                return (
                  <li key={section.slug}>
                    <Link href={`/docs/${section.slug}`} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined} className={cx("flex min-h-12 items-center gap-3 text-[0.9375rem]", active ? "font-medium text-fg" : "text-muted")}>
                      <span className="min-w-0 flex-1">{section.title}</span>
                      {active ? <span className="size-1.5 shrink-0 rounded-full bg-fg" aria-hidden="true" /> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </Sheet>
      </div>
    </>
  );
}
