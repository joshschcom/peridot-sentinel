import type { Metadata } from "next";
import { Suspense } from "react";
import { Art } from "@/components/art/art";
import { StrategyCreator } from "@/components/pages/strategy-creator";

export const metadata: Metadata = { title: "Strategy workshop" };

export default function StrategyWorkshopPage() {
  const art = <Art name="product-studio" eager />;
  return <Suspense fallback={<div className="space-y-5"><h1 className="title">Strategy workshop</h1>{art}</div>}><StrategyCreator art={art} /></Suspense>;
}
