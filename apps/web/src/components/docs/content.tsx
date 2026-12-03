/**
 * The documentation's pages by slug. The slugs and titles come from the strategy SDK (see ./sections); this file
 * only says which text belongs to which slug. A slug the SDK adds later renders a short honest placeholder instead
 * of failing the build.
 */
import { alphaHunting, continuousAutomation } from "./content-alpha";
import { automation, fundingAndWithdrawals, sentinelAi, sentinelConnect } from "./content-manage";
import { creatorAndDeveloperTools, financialProducts, multichain, securityAndRisks, technicalEvidence } from "./content-reference";
import { assetsAndAllocations, gettingStarted, portfolioCreation, strategiesAndSharing } from "./content-start";
import { yieldAndPriceRules } from "./content-yield";
import type { DocContent } from "./parts";

const CONTENT: Record<string, DocContent | (() => DocContent)> = {
  "getting-started": gettingStarted,
  "portfolio-creation": portfolioCreation,
  "assets-and-allocations": assetsAndAllocations,
  "strategies-and-sharing": strategiesAndSharing,
  automation,
  "alpha-hunting": alphaHunting,
  "continuous-automation": continuousAutomation,
  "sentinel-ai": sentinelAi,
  "sentinel-connect": sentinelConnect,
  "funding-and-withdrawals": fundingAndWithdrawals,
  "financial-products": financialProducts,
  "yield-and-price-rules": yieldAndPriceRules,
  multichain,
  "security-and-risks": securityAndRisks,
  "creator-and-developer-tools": creatorAndDeveloperTools,
  "technical-evidence": technicalEvidence,
};

const NOT_WRITTEN: DocContent = { lede: "This section has not been written yet.", body: null, today: [], planned: [], risks: [] };

export function docContent(slug: string): DocContent {
  const entry = CONTENT[slug];
  if (!entry) return NOT_WRITTEN;
  return typeof entry === "function" ? entry() : entry;
}

/** The slugs this file has text for. The route's test of completeness is `DOCS_SECTIONS.every(hasDocContent)`. */
export const hasDocContent = (slug: string): boolean => slug in CONTENT;
