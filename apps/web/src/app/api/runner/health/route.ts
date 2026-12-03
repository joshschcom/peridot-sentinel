import { automationHealthEndpoint, boundedText } from "@/lib/runner-upstream";
import { automationHealth } from "@/lib/runner-status";

export const dynamic = "force-dynamic";
export async function GET() {
  const headers = { "Cache-Control":"no-store" };
  const endpoint = automationHealthEndpoint();
  if (!endpoint || process.env.NEXT_PUBLIC_PERIDOT_ENV_LOCK === "mainnet" || process.env.SENTINEL_DEPLOYMENT_ENV === "mainnet") {
    return Response.json({state:"disabled"}, {headers});
  }
  try {
    const response = await fetch(endpoint,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(2500)});
    const health = response.ok ? automationHealth(JSON.parse(await boundedText(response.body,4096))) : null;
    if (health) return Response.json({state:"reported",health},{headers});
  } catch { /* Missing and invalid upstream responses have the same public status. */ }
  return Response.json({state:"unavailable"},{headers,status:503});
}
