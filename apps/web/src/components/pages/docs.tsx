/**
 * Docs (run 12, spec §13): the product documentation. One page per section of the strategy SDK's `docsSections`,
 * a section navigation beside the text (a sheet on phones), and on every page the same three answers: what works
 * today, what is planned, and the risks. /docs itself is the first section.
 * Server component, static text only. The explanations that run 10 kept here (authorisation, accounts, your own AI,
 * the references) live on in "Getting started", "Sentinel Connect" and "Technical evidence".
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { Disclosures } from "@/components/domain/disclosures";
import { docContent } from "@/components/docs/content";
import { DocsNav } from "@/components/docs/docs-nav";
import { DocLinks, Summary } from "@/components/docs/parts";
import { DOCS_INDEX_SLUG, DOCS_SECTIONS, docsHref, findDocsSection, nextDocsSection } from "@/components/docs/sections";
import { IconArrowRight } from "@/components/ui/icons";

export function DocsPage({ slug = DOCS_INDEX_SLUG, art }: { slug?: string; art?: ReactNode }) {
  const section = findDocsSection(slug) ?? { slug, title: "Docs" };
  const content = docContent(section.slug);
  const next = nextDocsSection(section.slug);

  return (
    <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-x-16" data-testid="docs" data-section={section.slug}>
      <DocsNav sections={DOCS_SECTIONS} current={section.slug} />

      <article className="min-w-0 max-w-narrow">
        <header className="flex items-end justify-between gap-8">
          <div className="min-w-0">
            <h1 className="title">{section.title}</h1>
            <p className="lede mt-3">{content.lede}</p>
          </div>
          {art ? <div className="hidden w-36 shrink-0 sm:block">{art}</div> : null}
        </header>

        <div className="mt-12 space-y-14">
          {content.body}
          <Summary today={content.today} planned={content.planned} risks={content.risks} />
          {content.links && content.links.length > 0 ? (
            <section>
              <h2 className="section-title">Related pages</h2>
              <div className="mt-3">
                <DocLinks links={content.links} />
              </div>
            </section>
          ) : null}
          <Disclosures />
        </div>

        <footer className="mt-14">
          {next ? (
            <Link href={docsHref(next.slug)} className="group flex items-center justify-between gap-6 rounded-card bg-subtle px-5 py-5 sm:px-7 sm:py-6" data-testid="docs-next">
              <span className="min-w-0">
                <span className="block text-[0.8125rem] text-muted">Next</span>
                <span className="mt-0.5 block text-lg font-semibold tracking-tight underline-offset-4 group-hover:underline">{next.title}</span>
              </span>
              <IconArrowRight size={20} className="shrink-0" />
            </Link>
          ) : (
            <Link href="/docs" className="inline-flex min-h-8 items-center gap-1.5 text-sm font-medium underline underline-offset-4" data-testid="docs-next">
              Back to the start <IconArrowRight size={15} />
            </Link>
          )}
        </footer>
      </article>
    </div>
  );
}
