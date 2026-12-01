import { AgentSettings } from "@/components/pages/agent-settings";
import { Art } from "@/components/art/art";

export const metadata = { title: "Agent permissions" };

export default function AgentPage() {
  return <AgentSettings art={<Art name="product-intelligence" />} />;
}
