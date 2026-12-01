import type { Metadata } from "next";
import { Suspense } from "react";
import { Art, ART } from "@/components/art/art";
import { PortfolioBuilder } from "@/components/portfolio/builder";

export const metadata: Metadata = { title: "Create your portfolio" };

export default function CreatePortfolioPage() {
  return (
    <Suspense fallback={<p role="status">Opening your portfolio draft…</p>}>
      <PortfolioBuilder art={Object.fromEntries(ART.map((name) => [name, <Art key={name} name={name} tile={false} />]))} />
    </Suspense>
  );
}
