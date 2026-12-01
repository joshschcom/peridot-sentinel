/**
 * The few typographic parts every documentation page is built from: a titled block, a paragraph, numbered steps,
 * term rows, plain points, the "Today / Planned / Risks" summary and a list of links. Server components, no state.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/components/ui/core";
import { IconArrowRight, IconArrowUpRight } from "@/components/ui/icons";
import type { StatusTone } from "./sections";

const ROWS = "divide-y divide-line border-y border-line";

/** What one documentation page is made of. `body` is the explanation; the three lists are the honest summary. */
export type DocContent = {
  lede: string;
  body: ReactNode;
  today: ReactNode[];
  planned: ReactNode[];
  risks: ReactNode[];
  /** Where to go in the app from here. */
  links?: Array<{ href: string; label: string }>;
};

export function Block({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-28">
      <h2 className="section-title">{title}</h2>
      <div className="mt-3 space-y-4">{children}</div>
    </section>
  );
}

export function P({ children }: { children: ReactNode }) {
  return <p className="text-[0.9375rem] leading-7 text-muted">{children}</p>;
}

/** A term inside a paragraph. */
export function B({ children }: { children: ReactNode }) {
  return <strong className="font-medium text-fg">{children}</strong>;
}

export function A({ href, children }: { href: string; children: ReactNode }) {
  // An explicit network link needs the destination's environment provider to read the new URL.
  const Anchor = /[?&]env=(mainnet|testnet)(?:[&#]|$)/.test(href) ? "a" : Link;
  return (
    <Anchor href={href} className="font-medium text-fg underline underline-offset-4">
      {children}
    </Anchor>
  );
}

export function Steps({ items }: { items: ReadonlyArray<readonly [title: string, body: ReactNode]> }) {
  return (
    <ol className={ROWS}>
      {items.map(([title, body], index) => (
        <li key={title} className="grid grid-cols-[2.25rem_1fr] gap-x-3 py-3.5">
          <span className="num font-mono text-xs leading-6 text-faint">{String(index + 1).padStart(2, "0")}</span>
          <div className="min-w-0">
            <h3 className="text-[0.9375rem] font-medium">{title}</h3>
            <p className="mt-0.5 text-sm text-muted">{body}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** A name on the left, one or two sentences on the right; stacked on phones. */
export function Terms({ items }: { items: ReadonlyArray<readonly [term: ReactNode, body: ReactNode]> }) {
  return (
    <dl className={ROWS}>
      {items.map(([term, body], index) => (
        <div key={index} className="grid gap-x-6 gap-y-0.5 py-3.5 sm:grid-cols-[11rem_1fr]">
          <dt className="text-[0.9375rem] font-medium">{term}</dt>
          <dd className="min-w-0 text-sm leading-6 text-muted">{body}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Points({ items }: { items: ReadonlyArray<ReactNode> }) {
  return (
    <ul className={ROWS}>
      {items.map((item, index) => (
        <li key={index} className="py-3 text-sm leading-6 text-muted">
          {item}
        </li>
      ))}
    </ul>
  );
}

const DOT: Record<StatusTone, string> = { success: "bg-success", warning: "bg-warning", neutral: "bg-line-strong" };

export function StatusDot({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span className={cx("size-1.5 shrink-0 rounded-full", DOT[tone])} aria-hidden="true" />
      {children}
    </span>
  );
}

/** The same three questions on every page: what works today, what is planned, what can go wrong. */
export function Summary({ today, planned, risks }: Pick<DocContent, "today" | "planned" | "risks">) {
  const groups: Array<{ key: string; label: string; tone: StatusTone; items: ReactNode[] }> = [
    { key: "today", label: "Today", tone: "success", items: today },
    { key: "planned", label: "Planned", tone: "neutral", items: planned },
    { key: "risks", label: "Risks", tone: "warning", items: risks },
  ];
  return (
    <section aria-label="Today, planned and risks" className={ROWS} data-testid="docs-summary">
      {groups
        .filter((group) => group.items.length > 0)
        .map((group) => (
          <div key={group.key} className="grid gap-x-6 gap-y-2 py-5 sm:grid-cols-[7rem_1fr]" data-summary={group.key}>
            <h2 className="text-sm leading-6 font-medium">
              <StatusDot tone={group.tone}>{group.label}</StatusDot>
            </h2>
            <ul className="min-w-0 space-y-2 text-sm leading-6 text-muted">
              {group.items.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
    </section>
  );
}

export function DocLinks({ links }: { links: ReadonlyArray<{ href: string; label: string }> }) {
  return (
    <ul className={ROWS}>
      {links.map((link) => {
        const external = /^https?:/.test(link.href);
        const className = "flex min-h-12 items-center justify-between gap-4 text-sm font-medium hover:text-muted";
        return (
          <li key={link.href}>
            {external ? (
              <a href={link.href} target="_blank" rel="noreferrer" className={className}>
                {link.label} <IconArrowUpRight size={15} className="shrink-0 text-faint" />
              </a>
            ) : (
              <Link href={link.href} className={className}>
                {link.label} <IconArrowRight size={15} className="shrink-0 text-faint" />
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
