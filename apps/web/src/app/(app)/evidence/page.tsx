import type { Metadata } from "next";
import { Art } from "@/components/art/art";
import { EvidencePage } from "@/components/pages/evidence";

export const metadata: Metadata = { title: "Evidence" };

export default function Evidence() {
  return <EvidencePage art={<Art name="product-evidence" />} />;
}
