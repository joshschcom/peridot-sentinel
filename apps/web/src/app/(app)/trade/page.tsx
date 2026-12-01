import type { Metadata } from "next";
import { Art } from "@/components/art/art";
import { Trade } from "@/components/pages/trade";

export const metadata: Metadata = { title: "Trade" };

export default function TradePage() {
  return <Trade poolArt={<Art name="product-trading" tile={false} />} />;
}
