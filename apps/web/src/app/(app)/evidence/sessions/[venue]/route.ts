import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { existsSync } from "node:fs";
import swap from "../../../../../../../../evidence/release-20261130/mainnet-llm-execution-196.json" with { type: "json" };
import vault from "../../../../../../../../evidence/release-20261130/mainnet-spark-llm-execution-196.json" with { type: "json" };
import lending from "../../../../../../../../evidence/release-20261130/mainnet-aave-llm-execution-196.json" with { type: "json" };

const summaries = new Map([
  ["uniswap", swap.llmClient.summaryPath],
  ["spark", vault.llmClient.summaryPath],
  ["aave", lending.summaryPath],
]);
export const dynamic = "force-static";
export const dynamicParams = false;
export function generateStaticParams() {
  return [...summaries.keys()].map(venue => ({ venue }));
}

/** Publish only these three release summaries. Never serve a request-supplied path. */
export async function GET(_request: Request, { params }: { params: Promise<{ venue: string }> }) {
  const summary = summaries.get((await params).venue);
  if (!summary) return new Response(null, { status: 404 });
  const directory = "evidence/release-20261130/ops";
  const root = existsSync(join(process.cwd(), directory)) ? process.cwd() : join(process.cwd(), "../..");
  const content = await readFile(join(root, directory, basename(summary)), "utf8");
  return new Response(content, { headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" } });
}
