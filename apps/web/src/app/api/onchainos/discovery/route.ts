import { handleDiscovery } from "@onchainos/discovery.mjs";
import { okxEnv } from "@/lib/okx-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { status, body } = await handleDiscovery(new URL(request.url).searchParams, {
    env: { ...okxEnv(process.env), SENTINEL_ALPHA_OKX_DISCOVERY: process.env.SENTINEL_ALPHA_OKX_DISCOVERY },
  });
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}
