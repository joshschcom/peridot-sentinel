import type { Metadata } from "next";
import { Suspense } from "react";
import { Art, type ArtName } from "@/components/art/art";
import { PortfolioBuilder } from "@/components/portfolio/builder";

const builderArt = ["product-portfolio", "product-lending", "product-savings", "product-studio", "product-automation", "product-alpha", "product-protection", "product-connect", "product-intelligence", "product-banking", "product-activation", "product-trading"] as const satisfies readonly ArtName[];

export const metadata: Metadata = { title: "Create your portfolio" };

export default function CreatePortfolioPage() {
  return (
    <Suspense fallback={<p role="status">Opening your portfolio draft…</p>}>
      <PortfolioBuilder art={Object.fromEntries(builderArt.map((name) => [name, <Art key={name} name={name} tile={false} />]))} />
    </Suspense>
  );
}
