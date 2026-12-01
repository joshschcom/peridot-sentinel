import { PROMPTS, type AssistantPage, type Topic } from "./assistant.ts";
import { boundedText } from "../runner-upstream.ts";

export const LOCAL_MODEL = "llama3.2:1b" as const;
const ENDPOINT = "http://127.0.0.1:11434/api/chat";
type RoutingRequest = {page:AssistantPage; question:string};
export function localOrigin(url: string) {
  try {
    const {hostname,protocol}=new URL(url);
    return (protocol==="http:" || protocol==="https:") && ["127.0.0.1","localhost","[::1]"].includes(hostname);
  } catch {return false;}
}
export function questionEnvelope(input: unknown): RoutingRequest | null {
  if(!input || typeof input!=="object" || Array.isArray(input)) return null;
  const row=input as Record<string,unknown>;
  if(Object.keys(row).length!==2 || typeof row.page!=="string" || !Object.hasOwn(PROMPTS,row.page) ||
    typeof row.question!=="string" || !row.question.trim() || row.question.length>320) return null;
  return {page:row.page as AssistantPage,question:row.question.trim()};
}
/** Server-side selection only. Model output cannot add facts, transactions, commands, URLs or evidence. */
export async function inferTopic(input: RoutingRequest, signal: AbortSignal, transport: typeof fetch = fetch): Promise<Topic|null> {
  const options=PROMPTS[input.page];
  const topics=options.map(([id])=>id);
  const output={type:"object",properties:{topic:{type:"string",enum:[...topics,"unknown"]}},required:["topic"],additionalProperties:false};
  const response=await transport(ENDPOINT,{
    method:"POST", headers:{"content-type":"application/json"}, cache:"no-store",redirect:"error", signal,
    body:JSON.stringify({model:LOCAL_MODEL,stream:false,format:output,options:{temperature:0,num_ctx:1024,num_predict:24},messages:[
      {role:"system",content:`Select one topic for this question on ${input.page}. Use unknown for unrelated questions. Topics: ${options.map(([id,label])=>id+" ("+label+")").join(", ")}.`},
      {role:"user",content:input.question},
    ]}),
  });
  if(!response.ok) return null;
  const data=JSON.parse(await boundedText(response.body,8192));
  if(data.done!==true || data.model!==LOCAL_MODEL || typeof data.message?.content!=="string" || data.message.content.length>100) return null;
  const choice=JSON.parse(data.message.content);
  return choice && Object.keys(choice).length===1 && topics.includes(choice.topic) ? choice.topic : null;
}
