import { boundedText, runnerEndpoint } from "@/lib/runner-upstream";
import { publicHealth } from "@/lib/runner-status";

export const dynamic = "force-dynamic";
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  if (process.env.NEXT_PUBLIC_PERIDOT_ENV_LOCK === "mainnet" || process.env.SENTINEL_DEPLOYMENT_ENV === "mainnet") {
    return Response.json({ state: "disabled", ownerControls: false }, { headers });
  }
  const upstream = runnerEndpoint("/v1/status");
  const ownerControls = Boolean(runnerEndpoint("/v1/control") && process.env.SENTINEL_RUNNER_WEB_CONTROL === "1" && process.env.SENTINEL_RUNNER_APP_ORIGIN);
  if (!upstream || process.env.SENTINEL_RUNNER_STATUS_ENABLED !== "true") return Response.json({ state: "disabled", ownerControls }, { headers });
  try {
    const response = await fetch(upstream, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(2500) });
    const health = response.ok ? publicHealth(JSON.parse(await boundedText(response.body, 4096))) : null;
    if (health) return Response.json({ state: "reported", health, ownerControls }, { headers });
  } catch { /* Missing runner and invalid responses both yield an unavailable service. */ }
  return Response.json({ state: "unavailable", ownerControls }, { headers, status: 503 });
}
