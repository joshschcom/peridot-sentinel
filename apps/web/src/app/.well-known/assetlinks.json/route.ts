import { assetLinks } from "../../../../../../android/app-links.ts";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const statements = assetLinks(request.url, process.env.SENTINEL_ANDROID_ORIGIN, process.env.SENTINEL_ANDROID_CERT_SHA256, process.env.SENTINEL_ANDROID_PACKAGE_ID);
  return Response.json(statements ?? [], { status: statements ? 200 : 404, headers: { "Cache-Control": statements ? "public, max-age=300" : "no-store" } });
}
