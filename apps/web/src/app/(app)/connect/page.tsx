import type { Metadata } from "next";
import { Art } from "@/components/art/art";
import { Connect } from "@/components/pages/connect";

export const metadata: Metadata = { title: "Connect" };

export default function ConnectPage() {
  return <Connect art={<Art name="product-connect" eager />} />;
}
