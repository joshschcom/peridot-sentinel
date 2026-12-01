import type { Metadata } from "next";
import { Suspense } from "react";
import { Art } from "@/components/art/art";
import { Strategies } from "@/components/pages/strategies";

export const metadata: Metadata = { title: "Strategies" };

export default function StrategiesPage() {
  // The page reads its view from the URL (`?create=`, `?step=`, `?market=`); Suspense keeps it statically prerendered.
  // The illustration is a server component; the page shows it only in the empty state of "My strategies".
  return (
    <Suspense fallback={null}>
      <Strategies art={<Art name="product-automation" />} />
    </Suspense>
  );
}
