import { getBuildInfo } from "@/lib/build-info";

export const dynamic = "force-dynamic";

export async function GET() {
  const info = getBuildInfo();
  return Response.json(info, {
    headers: {
      "Cache-Control": "no-store",
      "x-peridot-commit": info.commitSha,
    },
  });
}
