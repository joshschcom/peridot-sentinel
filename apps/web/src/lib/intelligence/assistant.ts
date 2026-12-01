/** A read-only answer provider receives display facts. It has no wallet, network or signing capability. */
export type AssistantPage = "Portfolio" | "Portfolio Builder" | "Discover" | "Strategy" | "Earn" | "Borrow" | "Trade" | "Agent settings";
export type Topic = "overview" | "allocation" | "permissions" | "markets" | "risk" | "quote" | "discovery" | "runtime" | "decisions";
export type Evidence = { label: string; href: string };
export type Answer = { unmatched?: true; title: string; lines: string[]; sources: Evidence[] };
export type AssistantContext = {
  page: AssistantPage;
  network: "mainnet" | "testnet";
  topics: Partial<Record<Topic, Answer>>;
};
export interface AssistantService {
  readonly mode: "deterministic" | "server-inference";
  answer(context: AssistantContext, question: string, signal?: AbortSignal): Promise<Answer>;
}
export function assistantPage(path: string, view: string | null): AssistantPage | null {
  if (path === "/portfolio/create") return "Portfolio Builder";
  if (path === "/portfolio") return "Portfolio";
  if (path === "/discover" || path === "/discover/opportunities") return "Discover";
  if (path.startsWith("/discover/") || path === "/strategies" || path === "/studio/strategies") return "Strategy";
  if (path === "/strategies/agent") return "Agent settings";
  if (path === "/markets" || path.startsWith("/markets/")) return view === "borrow" ? "Borrow" : "Earn";
  return path === "/trade" ? "Trade" : null;
}

export const PROMPTS: Record<AssistantPage, [Topic, string][]> = {
  Portfolio: [["overview","Explain my portfolio"],["allocation","Show my draft allocation"],["risk","Check concentration and reserve"],["permissions","What can an agent do?"]],
  "Portfolio Builder": [["overview","Guide me through this step"],["allocation","Review my allocations"],["risk","Check my plan for risks"]],
  Discover: [["discovery","What signals are available?"],["risk","How should I read these signals?"],["permissions","What does adoption allow?"]],
  Strategy: [["overview","Explain this strategy"],["permissions","What are its limits?"],["risk","When might it fail?"]],
  Earn: [["markets","Compare lending and vaults"],["risk","Where does the yield come from?"]],
  Borrow: [["markets","Explain the borrowing rate"],["risk","How does liquidation work?"]],
  Trade: [["quote","Explain this quote"],["risk","What could change the output?"]],
  "Agent settings": [["decisions","Why did the runner skip or reject a decision?"],["runtime","Explain my runtime"],["permissions","What does pausing change?"]],
};

const TERMS: [Topic, RegExp][] = [
  ["risk",/\b(risk\w*|liquidat\w*|fail\w*|safe\w*|slippage|stale|protect\w*)\b/i],
  ["permissions",/\b(permission\w*|limit\w*|grant\w*|revoke\w*|approv\w*|sign\w*|allow\w*|paus\w*)\b/i],
  ["decisions",/\b(decision\w*|skip\w*|reject\w*|duplicate|revert\w*)\b/i],
  ["runtime",/\b(runtime|monitor\w*|schedule\w*|heartbeat|runner)\b/i],
  ["quote",/\b(quote\w*|swap\w*|trad\w*|price\w*|minimum output)\b/i],
  ["markets",/\b(earn\w*|borrow\w*|lend\w*|apy|apr|rates?|interest|yield|vault\w*|aave|spark)\b/i],
  ["discovery",/\b(discover\w*|signal\w*|trend\w*|opportunit\w*|alpha)\b/i],
  ["allocation",/\b(allocation\w*|reserve|weights?|mix|budget|concentration)\b/i],
  ["overview",/\b(portfolio|overview|balance\w*|holdings?|step|template|strategy|summari[sz]e)\b/i],
];
export const localAssistant: AssistantService = {
  mode: "deterministic",
  async answer(context, question, signal) {
    signal?.throwIfAborted();
    const text = question.trim().slice(0,320);
    if (/\b(buy|sell|invest in|best token|guarantee\w*|transfer|send (my|the)|execute|sign (this|the))\b/i.test(text)) {
      return { title:"Review a possible action", lines:["I can explain the inputs, risks and permission limits shown here. You choose the action and review it in its own transaction form."], sources:[{label:"Security and permissions",href:"/docs/security-and-risks"}] };
    }
    const match = Object.hasOwn(context.topics,text) ? text as Topic :
      PROMPTS[context.page].find(([,label]) => label === text)?.[0] ??
      TERMS.find(([topic,re]) => context.topics[topic] && re.test(text))?.[0];
    if (match && context.topics[match]) return context.topics[match]!;
    return { unmatched:true, title:"Ask about this page", lines:[`I can explain the data available on ${context.page}. Try “${PROMPTS[context.page][0]![1]}”. Open another page to inspect its sources.`], sources:[] };
  },
};
