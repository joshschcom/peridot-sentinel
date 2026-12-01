import type { Metadata } from "next";
import { Opportunities } from "@/components/pages/opportunities";

export const metadata: Metadata = { title: "Market opportunities" };

export default function OpportunitiesPage() {
  return <Opportunities />;
}
