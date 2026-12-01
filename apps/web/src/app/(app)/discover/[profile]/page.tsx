import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Art } from "@/components/art/art";
import { ConsumerStrategyDetail } from "@/components/pages/consumer-strategy-detail";
import { StrategyDetail } from "@/components/pages/strategy-detail";
import { ALL_CONSUMER_STRATEGIES, consumerStrategy } from "@/lib/consumer-strategies";
import { CURATED } from "@/lib/strategy";

interface DetailPageProps { params: Promise<{ profile: string }> }
export const dynamicParams = false;
export function generateStaticParams() {
  return [...ALL_CONSUMER_STRATEGIES.map(({slug})=>({profile:slug})),...CURATED.map(({template})=>({profile:template.profile}))];
}
function curated(profile:string) {
  return CURATED.find(entry=>entry.template.profile===profile) ?? notFound();
}
export async function generateMetadata({params}: DetailPageProps): Promise<Metadata> {
  const {profile}=await params;
  const product=consumerStrategy(profile);
  if(product) return {title:product.name,description:product.description};
  const {template}=curated(profile);
  return {title:template.name,description:template.objective};
}
export default async function StrategyDetailPage({params}: DetailPageProps) {
  const {profile}=await params;
  const product=consumerStrategy(profile);
  if(product) return <ConsumerStrategyDetail slug={product.slug} art={<Art name={product.slug} tile={false} eager/>}/>;
  const {template}=curated(profile);
  return <StrategyDetail profile={template.profile} art={<Art name={template.profile==="debt-protection-v1"?"protection":"liquidity"} eager/>}/>;
}
