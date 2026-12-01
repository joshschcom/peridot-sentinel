import type { Metadata } from "next";
import { Suspense } from "react";
import { Art } from "@/components/art/art";
import { PortfolioBuilder } from "@/components/portfolio/builder";

export const metadata: Metadata = { title: "Create your portfolio" };

export default function CreatePortfolioPage() {
  return (
    <Suspense fallback={<p role="status">Opening your portfolio draft…</p>}>
      <PortfolioBuilder art={{ welcome: <Art name="strategies" eager />, review: <Art name="multichain" /> }} />
    </Suspense>
  );
}
