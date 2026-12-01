import type { Metadata } from "next";
import { Art } from "@/components/art/art";
import { Discover } from "@/components/pages/discover";
import { ALL_CONSUMER_STRATEGIES } from "@/lib/consumer-strategies";

export const metadata: Metadata = { title: "Discover strategies" };

export default function DiscoverPage() {
  const illustrations = Object.fromEntries(ALL_CONSUMER_STRATEGIES.map((product,index) => [
    product.slug, <Art key={product.slug} name={product.slug} tile={false} eager={index<2}/>,
  ]));
  return <Discover art={illustrations} publishedArt={{
    protection:<Art name="protection"/>, liquidity:<Art name="liquidity"/>, strategies:<Art name="strategies"/>,
  }}/>;
}
