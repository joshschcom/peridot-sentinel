import { boundedText, runnerEndpoint } from "@/lib/runner-upstream";
import { readJobHistory } from "@/lib/intelligence/job-history";
import { readSnapshot } from "@/lib/runner-status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const fail = (status: number, error: string) => Response.json({ error }, { status, headers });

export async function POST(request: Request) {
  if (process.env.NEXT_PUBLIC_PERIDOT_ENV_LOCK === "mainnet" || process.env.SENTINEL_DEPLOYMENT_ENV === "mainnet") {
    return fail(503, "Mainnet persistent automation is disabled.");
  }
  const upstream = runnerEndpoint("/v1/control");
  const origin = process.env.SENTINEL_RUNNER_APP_ORIGIN;
  if (!upstream || !origin || process.env.SENTINEL_RUNNER_WEB_CONTROL !== "1") return fail(503, "Browser monitoring controls are unavailable.");
  if (request.headers.get("origin") !== origin) return fail(403, "The application origin could not be verified.");
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return fail(415, "A JSON request is required.");
  let body: string;
  let action: "challenge" | "confirm";
  try {
    body = await boundedText(request.body, 8192);
    action = JSON.parse(body)?.action;
    if (action !== "challenge" && action !== "confirm") return fail(400, "Invalid monitoring action.");
  } catch (error) {
    return error instanceof RangeError ? fail(413, "Request too large.") : fail(400, "Invalid monitoring request.");
  }
  try {
    const result = await fetch(upstream, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: origin },
      body, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(20000),
    });
    if (!result.ok) {
      if (result.status === 403) return fail(403, "Owner verification failed. Request a new challenge.");
      if (result.status === 409) return fail(409, "Account or request state changed. Read the current status before retrying.");
      if (result.status === 400) return fail(400, "The runner could not validate the request.");
      return fail(503, "Monitoring controls are unavailable.");
    }
    const value = JSON.parse(await boundedText(result.body, 32768));
    if (action === "challenge") {
      const { challengeId, message, expiresAt } = value;
      if (typeof challengeId === "string" && /^[\w-]{1,2900}\.[\w-]{43}$/.test(challengeId) &&
          typeof message === "string" && message.length <= 2048 && message.startsWith("Peridot Sentinel monitoring request\nApplication: " + origin + "\n") &&
          typeof expiresAt === "string" && expiresAt.length < 36 && Number.isFinite(Date.parse(expiresAt))) {
        return Response.json({ challengeId, message, expiresAt }, { headers });
      }
    } else {
      const snapshot = readSnapshot(value.snapshot);
      if (snapshot) {
        const jobHistory = readJobHistory(value.jobHistory,snapshot);
        return Response.json({ snapshot, ...(jobHistory ? {jobHistory} : {}) }, { headers });
      }
    }
  } catch { /* Network and malformed responses both leave account state unconfirmed. */ }
  return fail(502, "The runner response could not be verified. Read its status before retrying.");
}
