import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Art } from "@/components/art/art";
import { StrategyDetail } from "@/components/pages/strategy-detail";
import { CURATED } from "@/lib/strategy";

interface DetailPageProps {
  params: Promise<{ profile: string }>;
}

export const dynamicParams = false;

export function generateStaticParams() {
  return CURATED.map(({ template }) => ({ profile: template.profile }));
}

async function resolveStrategy(params: DetailPageProps["params"]) {
  const { profile } = await params;
  return CURATED.find((entry) => entry.template.profile === profile) ?? notFound();
}

export async function generateMetadata({ params }: DetailPageProps): Promise<Metadata> {
  const { template } = await resolveStrategy(params);
  return { title: template.name, description: template.objective };
}

export default async function StrategyDetailPage({ params }: DetailPageProps) {
  const { template } = await resolveStrategy(params);
  return (
    <StrategyDetail
      profile={template.profile}
      art={<Art name={template.profile === "debt-protection-v1" ? "protection" : "liquidity"} eager />}
    />
  );
}
