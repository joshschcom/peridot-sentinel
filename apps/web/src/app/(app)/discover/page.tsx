import type { Metadata } from "next";
import { Art } from "@/components/art/art";
import { Discover } from "@/components/pages/discover";

export const metadata: Metadata = { title: "Discover strategies" };

/**
 * Art is a server component, so the illustrations are rendered here and handed to the client page: studio tiles for
 * the strategies that can be adopted, bare and small ones for the planned categories.
 */
export default function DiscoverPage() {
  return (
    <Discover
      art={{
        protection: <Art name="protection" eager />,
        liquidity: <Art name="liquidity" eager />,
        strategies: <Art name="strategies" />,
      }}
      plannedArt={{
        vaults: <Art name="vaults" tile={false} />,
        strategies: <Art name="strategies" tile={false} />,
        automation: <Art name="automation" tile={false} />,
      }}
    />
  );
}
