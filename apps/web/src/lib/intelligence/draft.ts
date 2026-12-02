import { PORTFOLIO_CAPABILITIES as matrix } from "../../../../../packages/strategy-sdk/portfolio.ts";
import { newAlpha } from "../portfolio/alpha.ts";
import {
  emptyDraft, evaluatePortfolioFeasibility, parseMoney, parsePercent, toPortfolioConfig,
  type EnvironmentKey, type PortfolioConfig, type PortfolioDraft, type PortfolioFeasibilityReport,
} from "../portfolio/plan.ts";

export type DraftProposal =
  | { ok: true; source: "local-rules"; draft: PortfolioDraft; config: PortfolioConfig; feasibility: PortfolioFeasibilityReport; hash: string }
  | { ok: false; message: string };

export const draftExamples = {
  testnet: "Invest $1,000. Hold 60% mUSDC and 40% mWOKB. Rebalance weekly at 5% drift.",
  mainnet: "Invest $1,000. Lend 60% USDC and hold 40% WOKB. Rebalance monthly at 5% drift.",
};
const failure = (message: string): DraftProposal => ({ ok: false, message });
const operations = {
  "swaps": "SWAP", "vault deposits": "VAULT_DEPOSIT", "vault redemptions": "VAULT_REDEEM", "repayments": "AUTO_REPAY",
} as const;
const opAssets: Record<keyof typeof operations, string[]> = {
  swaps: ["xlayer-196:wokb", "xlayer-1952:mwokb"],
  "vault deposits": ["xlayer-196:usdc", "xlayer-1952:musdc"],
  "vault redemptions": ["xlayer-196:spusdc"], repayments: [],
};

/** A development parser for explicit planning instructions. It has no model, wallet, tools or network access. */
export function proposePortfolio(text: string, environment: EnvironmentKey, seed: string): DraftProposal {
  if (typeof text !== "string" || !text.trim() || text.length > 2000) return failure("Describe your goal in up to 2,000 characters.");
  const draft = emptyDraft(environment, seed);
  const chain = environment === "testnet" ? 1952 : 196;
  const assets = matrix.assets.filter(a => a.chainId !== 1952 || chain === 1952);
  const assetBySymbol = (symbol: string) => assets.find(a => a.symbol.toLowerCase() === symbol.toLowerCase());
  let alpha: { capital: string; position: string; liquidity: string } | undefined;
  const seen = new Set<string>();
  const once = (key: string) => { if (seen.has(key)) throw Error("Specify a single " + key + "."); seen.add(key); };
  // Only remove commas inside valid thousand-grouped amounts. Never repair malformed decimals or weights.
  let normalized = text.trim().replace(/\b\d{1,3}(?:,\d{3})+(?=\b)/g, digits => digits.replaceAll(",", ""));
  // Accept explicit currency units and dictated percentages without inferring an exchange rate.
  normalized = normalized
    .replace(/\b(USD|EUR)\s+(\d+(?:\.\d{1,2})?)\b/gi, (_all,unit:string,value:string) => (unit.toUpperCase()==="USD" ? "$" : "€") + value)
    .replace(/\b(\d+(?:\.\d{1,2})?)\s+(USD|US dollars?|EUR|euros?)\b/gi, (_all,value:string,unit:string) => (/^eu/i.test(unit) ? "€" : "$") + value)
    .replace(/(\d)\s+percent\b/gi,"$1%")
    .replace(/\brebalance every (day|week|month)\b/gi, (_all,period:string) => "rebalance " + ({day:"daily",week:"weekly",month:"monthly"}[period.toLowerCase()]));
  // Equal shares are explicit in this phrasing. Never guess a risk profile or an unstated asset.
  normalized = normalized.replace(/(?:split|divide) ([$€]\s*\d+(?:\.\d{1,2})?) (?:equally|evenly|50\/50) between (\w+) and (\w+)(?=[.;!?]|$)/gi,
    (_all,amount:string,first:string,second:string) => "invest " + amount + ". Hold 50% " + first + " and 50% " + second);
  const clauses = normalized.split(/(?:[.!?](?=\s|$)|[;\n]+|,\s+|\s+and\s+(?=(?:hold|lend|vault|invest|rebalance|manage|consider|limit|\d+(?:\.\d+)?%)))/i).map(s => s.trim()).filter(Boolean);
  try {
    for (let clause of clauses) {
      clause = clause.replace(/^(?:please\s+|(?:i (?:want|would like)|i['’]d like) to\s+|i'll\s+)/i, "");
      const budget = /^(?:invest|put|budget|plan(?: for)?|start with|allocate)\s+([$€])\s*(\d+(?:\.\d{1,2})?)(?:\s+(?:with|in|into)\s+(.+))?$/i.exec(clause);
      if (budget) {
        once("budget");
        draft.targetAmount = budget[2]!;
        if (!(parseMoney(draft.targetAmount) ?? 0n)) return failure("Use a positive investment amount.");
        draft.displayCurrency = budget[1] === "€" ? "EUR" : "USD";
        // A wallet is a planning funding rail. No bound plan, destination or signature is created.
        draft.funding = "wallet";
        if (!budget[3]) continue;
        clause = budget[3];
        if (/^\w+$/.test(clause) && assetBySymbol(clause)) clause = "hold 100% " + clause;
      }
      const allocation = /^(?:(hold|lend|vault|keep|allocate)\s+)?(\d{1,3}(?:\.\d{1,2})?)\s*%\s+(?:in\s+|as\s+)?([a-z0-9]+)(?:\s+(?:in|with)\s+(aave|spark))?$/i.exec(clause);
      if (allocation) {
        const weight = parsePercent(allocation[2]!);
        if (!weight) return failure("Choose a positive percentage up to 100 for each asset.");
        if (/^reserve$/i.test(allocation[3]!)) { once("reserve"); draft.reserveBps = weight; continue; }
        const asset = assetBySymbol(allocation[3]!);
        if (!asset) return failure("That asset is outside this catalogue. Choose a listed symbol or open the manual Builder.");
        once(asset.symbol + " allocation");
        const verb = allocation[1]?.toLowerCase(), venue = allocation[4]?.toLowerCase();
        if (venue && ((venue === "aave" && (verb && verb !== "lend" || asset.id !== "xlayer-196:usdc")) ||
            (venue === "spark" && (verb && verb !== "vault" || asset.id !== "xlayer-196:usdc")))) return failure("That asset and product combination is unavailable.");
        const category = verb === "lend" || venue === "aave" ? "lending" : verb === "vault" || venue === "spark" ? "vault-allocation" : null;
        if (category && !["xlayer-196:usdc","xlayer-1952:musdc"].includes(asset.id)) return failure("This planner supports lending or vault preferences for listed USDC assets only.");
        draft.allocations.push({assetId: asset.id, weightBps: weight, strategy: category ? {choice:"planned", category} : {choice:"hold"}});
        continue;
      }
      const rebalance = /^rebalance (daily|weekly|monthly)(?: (?:at|with) (\d+(?:\.\d{1,2})?)% drift)?$/i.exec(clause);
      if (rebalance) {
        once("rebalancing schedule");
        draft.automation.rebalancingEnabled = true;
        draft.automation.checkCadence = rebalance[1]!.toLowerCase() as "daily" | "weekly" | "monthly";
        if (rebalance[2]) draft.automation.maxDriftBps = parsePercent(rebalance[2]) ?? -1;
        continue;
      }
      const cost = /^(?:limit|cap) (?:transaction |execution )?costs? (?:at|to) (\d+(?:\.\d{1,2})?)%$/i.exec(clause);
      if (cost) { once("cost limit"); draft.automation.maxTransactionCostBps = parsePercent(cost[1]!) ?? -1; continue; }
      const reserve = /^(?:keep|maintain) (?:at least )?(\d+(?:\.\d{1,2})?)% (?:liquid|in liquid reserve)$/i.exec(clause);
      if (reserve) {
        once("minimum liquid reserve");
        draft.automation.minLiquidReserveBps = parsePercent(reserve[1]!) ?? -1;
        continue;
      }
      const management = /^(?:manage (?:it )?(?:with )?|use )(manual(?:ly)?|rules|rule-based management|my own ai|sentinel ai)$/i.exec(clause);
      if (management) {
        once("manager");
        const word = management[1]!.toLowerCase();
        draft.management.method = word.startsWith("manual") ? "manual" : word.startsWith("rule") ? "rule-based" : word === "my own ai" ? "byo-ai" : "hosted-ai";
        continue;
      }
      const research = /^(?:sentinel signals|research signals|research alpha|alpha research) (?:up to |with )?([$€])(\d+(?:\.\d{1,2})?) (?:with |at )?([$€])(\d+(?:\.\d{1,2})?) per position (?:and |with )?(?:at least |minimum )?\$(\d+(?:\.\d{1,2})?) liquidity$/i.exec(clause);
      if (research) {
        once("Sentinel Signals budget");
        if (research[1] !== research[3]) return failure("Use one currency for both Sentinel Signals limits.");
        alpha = {capital:research[2]!,position:research[4]!,liquidity:research[5]!};
        seen.add(research[1] === "€" ? "alpha-eur" : "alpha-usd");
        continue;
      }
      const op = /^consider (swaps|vault deposits|vault redemptions|repayments) of (\w+) up to (\d+(?:\.\d{1,2})?) per call and (\d+(?:\.\d{1,2})?) total$/i.exec(clause);
      if (op) {
        const kind = op[1]!.toLowerCase() as keyof typeof operations, asset = assetBySymbol(op[2]!);
        if (!asset || asset.chainId !== chain || !opAssets[kind].includes(asset.id)) return failure("This operation has no reviewed route for that input asset on the selected network.");
        const perCall = parseMoney(op[3]!), total = parseMoney(op[4]!);
        if (!perCall || !total || perCall > total) return failure("Use positive limits with the per-call amount inside the total.");
        once(kind + " preference");
        (draft.operationPreferences ??= []).push({operation:operations[kind],assetId:asset.id,maxPerCallDisplay:op[3]!,cumulativeLimitDisplay:op[4]!});
        continue;
      }
      if (/^(?:build|create|save|grow|earn|preserve|protect|invest|retire|i want|a conservative)\b/i.test(clause)) return failure("What amount, asset symbols and percentages would fit that goal? You can start with the example and change its choices.");
      return failure("I couldn’t translate “" + clause.slice(0,100) + "”. Try one of the examples, or edit the plan in the manual Builder.");
    }
    if (!draft.allocations.length) return failure("Which assets and percentages do you want? Include an allocation totalling 100% with any reserve.");
    if (draft.operationPreferences?.some(op => !draft.allocations.some(a=>a.assetId===op.assetId))) return failure("Include the operation’s input asset in your allocations.");
    if (alpha) {
      const cap = parseMoney(alpha.capital), budget = parseMoney(draft.targetAmount);
      if (!cap || !budget || cap > budget || seen.has("alpha-eur") !== (draft.displayCurrency === "EUR")) return failure("Specify a portfolio budget in the same currency that covers your Sentinel Signals limit.");
      const ids = draft.allocations.map(a=>a.assetId).filter(id=>assets.find(a=>a.id===id)?.chainId === chain);
      if (!ids.length) return failure("Sentinel Signals needs a selected X Layer asset on this network.");
      draft.alpha = {...newAlpha(),maxCapitalDisplay:alpha.capital,maxPositionDisplay:alpha.position,minExecutableLiquidityUsd:alpha.liquidity,allowedAssetIds:ids,allowedChainIds:[chain]};
    }
    const result = toPortfolioConfig(draft);
    if (!result.ok) return failure(result.error);
    return {ok:true, source:"local-rules", draft, config:result.config, hash:result.hash, feasibility:evaluatePortfolioFeasibility(result.config,environment)};
  } catch (error) {
    return failure(error instanceof Error ? error.message : "The plan could not be validated.");
  }
}
