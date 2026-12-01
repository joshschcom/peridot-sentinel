/**
 * The documentation's table of contents and the capability matrix it quotes, read from the strategy SDK's own file
 * (packages/strategy-sdk/portfolio-capabilities.json, imported by source path like src/lib/strategy.ts imports the
 * SDK). The 13 slugs and titles are never copied by hand.
 *
 * SERVER ONLY: the matrix carries addresses and internal wording. Client components get the `{ slug, title }` pairs
 * as props and must not import this file.
 *
 * Only structure is taken from the matrix (section list, asset names, networks, status keys, category names). Its
 * free-text labels and notes are not shown: the docs use the four plain status labels below.
 */
import matrix from "../../../../../packages/strategy-sdk/portfolio-capabilities.json" with { type: "json" };

export type DocsSection = { slug: string; title: string };

export const DOCS_SECTIONS: ReadonlyArray<DocsSection> = matrix.docsSections.map(({ slug, title }) => ({ slug, title }));
export const DOCS_INDEX_SLUG: string = DOCS_SECTIONS[0]?.slug ?? "getting-started";
export const docsHref = (slug: string): string => `/docs/${slug}`;
export const findDocsSection = (slug: string): DocsSection | null => DOCS_SECTIONS.find((section) => section.slug === slug) ?? null;
export function nextDocsSection(slug: string): DocsSection | null {
  const index = DOCS_SECTIONS.findIndex((section) => section.slug === slug);
  return index < 0 ? null : (DOCS_SECTIONS[index + 1] ?? null);
}

/* ---------- availability, in the docs' own words ---------- */

export type MatrixStatus = keyof typeof matrix.statusDefinitions;
export type StatusTone = "success" | "warning" | "neutral";
/** Mainnet is never more than "closed pilot" or "read-only" for a visitor. */
export const STATUS_TEXT: Record<MatrixStatus, { label: string; tone: StatusTone; meaning: string }> = {
  "executable-testnet-demo": { label: "Testnet", tone: "success", meaning: "Works today on X Layer testnet, with test tokens that have no value." },
  "executable-mainnet-closed-pilot": { label: "Closed pilot", tone: "warning", meaning: "On X Layer mainnet it belongs to a closed, founder-funded pilot. Visitors can read and plan; they cannot execute." },
  "read-only": { label: "Read-only", tone: "neutral", meaning: "Balances or prices are read. Nothing can be executed." },
  planned: { label: "Planned", tone: "neutral", meaning: "Can be written into a plan. It cannot be funded or executed." },
};
export const STATUS_ORDER: MatrixStatus[] = ["executable-testnet-demo", "executable-mainnet-closed-pilot", "read-only", "planned"];
const isStatus = (value: string): value is MatrixStatus => value in matrix.statusDefinitions;
const statusOf = (value: string): MatrixStatus => (isStatus(value) ? value : "planned");

/* ---------- what the pages quote from the matrix ---------- */

/** Planned tokenized securities and real-world assets are categories for now: no ticker is shown for them. */
const NO_SYMBOL = new Set(["tokenized-security", "rwa"]);

export const MATRIX_ASSETS: ReadonlyArray<{ id: string; symbol: string | null; name: string; network: string; status: MatrixStatus }> = matrix.assets.map((asset) => ({
  id: asset.id,
  symbol: NO_SYMBOL.has(asset.assetClass) ? null : asset.symbol,
  name: asset.name,
  network: asset.network,
  status: statusOf(asset.status),
}));

/** Strategy categories no network can run yet, and whether the plan asks for an explicit opt-in. */
export const PLANNED_STRATEGY_CATEGORIES: ReadonlyArray<{ id: string; label: string; optIn: boolean }> = matrix.strategyCategories
  .filter((category) => statusOf(category.status) === "planned" && statusOf(category.testnetStatus) === "planned")
  .map((category) => ({ id: category.id, label: category.label, optIn: category.requiresExplicitOptIn }));

/** The steps a funded plan would pass through, in order. Planned: today activation is a hand-off to existing pages. */
export const ACTIVATION_STATES: ReadonlyArray<string> = matrix.activationStates.map((state) => state.label);
