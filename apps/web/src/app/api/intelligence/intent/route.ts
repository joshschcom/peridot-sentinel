import { inferTopic, localOrigin, questionEnvelope } from "../../../../lib/intelligence/assistant-provider.ts";
import { boundedText } from "../../../../lib/runner-upstream.ts";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"private, no-store"}});
let busy=false;
function enabled(request:Request) {
  return process.env.SENTINEL_LOCAL_INTENT_ROUTER==="ollama" && localOrigin(request.url);
}
export function GET(request:Request) {
  return reply({enabled:enabled(request)});
}
export async function POST(request:Request) {
  if(!enabled(request)) return reply({topic:null},503);
  const origin=new URL(request.url).origin;
  if(request.headers.get("origin")!==origin || request.headers.get("content-type")?.split(";")[0]!=="application/json") return reply({topic:null},403);
  let input;
  try {input=questionEnvelope(JSON.parse(await boundedText(request.body,2048)));} catch {return reply({topic:null},400);}
  if(!input) return reply({topic:null},400);
  if(busy) return reply({topic:null},429);
  busy=true;
  try {
    const topic=await inferTopic(input,AbortSignal.any([request.signal,AbortSignal.timeout(6000)]));
    return reply({topic});
  } catch {return reply({topic:null},503);}
  finally {busy=false;}
}
