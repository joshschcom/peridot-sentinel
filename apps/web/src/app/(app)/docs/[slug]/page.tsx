import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DOCS_SECTIONS, findDocsSection } from "@/components/docs/sections";
import { DocsPage } from "@/components/pages/docs";

/** One page per section of the strategy SDK's `docsSections`. Any other slug is a 404. */
export const dynamicParams = false;

export function generateStaticParams() {
  return DOCS_SECTIONS.map((section) => ({ slug: section.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const section = findDocsSection(slug);
  return { title: section ? `${section.title} · Docs` : "Docs" };
}

export default async function DocsSectionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!findDocsSection(slug)) notFound();
  return <DocsPage slug={slug} />;
}
