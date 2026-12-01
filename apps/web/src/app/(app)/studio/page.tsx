import type { Metadata } from "next";
import { Art } from "@/components/art/art";
import { StudioHome } from "@/components/pages/studio";

export const metadata: Metadata = { title: "Studio" };

// The illustrations are server components: rendered here, bare, and framed by each tile in the client page.
export default function StudioPage() {
  return (
    <StudioHome
      art={{
        strategy: <Art name="product-studio" tile={false} eager />,
        market: <Art name="product-lending" tile={false} eager />,
        circuit: <Art name="product-protection" tile={false} eager />,
        vault: <Art name="product-savings" tile={false} eager />,
      }}
    />
  );
}
