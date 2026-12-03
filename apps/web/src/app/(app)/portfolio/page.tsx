import { SavedPlanYield } from "@/components/portfolio/saved-plan-yield";
import type { Metadata } from "next";
import { PortfolioHome } from "@/components/pages/sentinel-overview";

import { PortfolioIntroduction } from "@/components/pages/portfolio-introduction";

export const metadata: Metadata = { title: "Portfolio" };

export default function PortfolioPage() {
  return <><PortfolioHome introduction={<PortfolioIntroduction />} /><SavedPlanYield/></>;
}
