import { assetLinks } from "../../../../../../android/app-links.ts";

export const dynamic = "force-dynamic";

const DEFAULT_RELEASE_ORIGIN = "https://peridot-sentinel.vercel.app";
const DEFAULT_RELEASE_PACKAGE = "finance.peridot.sentinel";
const DEFAULT_RELEASE_CERT_SHA256 = "9B:4B:DA:AB:92:0D:A7:45:AC:65:C4:2F:C2:3E:7E:EB:72:2F:96:71:5B:C1:0B:1E:9A:FD:66:45:34:8B:25:8D";

export function GET(request: Request) {
  const origin = process.env.SENTINEL_ANDROID_ORIGIN ?? DEFAULT_RELEASE_ORIGIN;
  const cert = process.env.SENTINEL_ANDROID_CERT_SHA256 ?? DEFAULT_RELEASE_CERT_SHA256;
  const pkg = process.env.SENTINEL_ANDROID_PACKAGE_ID ?? DEFAULT_RELEASE_PACKAGE;
  const statements = assetLinks(request.url, origin, cert, pkg);
  return Response.json(statements ?? [], {
    status: statements ? 200 : 404,
    headers: { "Cache-Control": statements ? "public, max-age=300" : "no-store" },
  });
}
