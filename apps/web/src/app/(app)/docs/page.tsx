import type { Metadata } from "next";
import { Art } from "@/components/art/art";
import { DocsPage } from "@/components/pages/docs";

export const metadata: Metadata = { title: "Docs" };

/** /docs is the first documentation section. Art is a server component, so the illustration is rendered here. */
export default function Docs() {
  return <DocsPage art={<Art name="product-docs" eager />} />;
}
