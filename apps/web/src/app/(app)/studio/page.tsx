import type { Metadata } from "next";
import { Art } from "@/components/art/art";
import { StudioHome } from "@/components/pages/studio";

export const metadata: Metadata = { title: "Studio" };

// The illustrations are server components: rendered here, bare, and framed by each tile in the client page.
export default function StudioPage() {
  return (
    <StudioHome
      art={{
        strategy: <Art name="strategies" tile={false} eager />,
        market: <Art name="liquidity" tile={false} eager />,
        circuit: <Art name="protection" tile={false} eager />,
        vault: <Art name="vaults" tile={false} eager />,
      }}
    />
  );
}
