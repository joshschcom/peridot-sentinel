import type { StrategyCategory } from "../../../../packages/strategy-sdk/portfolio.ts";
import type { FAMILIES } from "../components/art/subjects.ts";
import type { StrategyProfile } from "./strategy.ts";

type Destination = "builder" | "research" | "markets" | "workshop" | "upcoming";
export interface ConsumerStrategy {
  slug: keyof typeof FAMILIES;
  name: string;
  category: string;
  description: string;
  mechanics: string;
  risk: string;
  destination: Destination;
  network: "mainnet" | "testnet" | "both";
  assets: string;
  manager: string;
  fees: string;
  categoryId?: StrategyCategory;
  profile?: StrategyProfile;
  assetIds?: readonly string[];
}

const planningFees = "Creating and editing this plan is free. Any later transaction has its own fee review.";
const readFees = "Reading and comparing the observations is free. There is no transaction on this page.";
export const CONSUMER_STRATEGIES = [
  {
    slug:"everyday-savings", name:"Everyday Savings", category:"Savings", destination:"builder", network:"mainnet",
    description:"Set aside USDC in a savings plan built around the Spark vault.",
    mechanics:"A Spark position exchanges USDC for vault shares. The amount of USDC those shares represent changes over time. You can inspect the conversion and plan an allocation here.",
    risk:"USDC can lose its peg. Changes to vault liquidity or the underlying contracts can affect redemptions.",
    assets:"USDC and Spark savings shares (spUSDC)", manager:"Owner-directed plan", fees:planningFees,
    categoryId:"vault-allocation", assetIds:["xlayer-196:usdc","xlayer-196:spusdc"],
  },
  {
    slug:"passive-income", name:"Passive Income", category:"Lending", destination:"builder", network:"mainnet",
    description:"Explore supplying USDC to Aave and plan how much you want to lend.",
    mechanics:"Aave pools supplied assets for borrowers. The variable supply rate changes with market conditions. Review the reserve and the timestamp on its rate before choosing an allocation.",
    risk:"The lending rate can fall. A withdrawal depends on reserve liquidity, USDC stability and the protocol functioning.",
    assets:"USDC", manager:"Owner-directed plan", fees:planningFees,
    categoryId:"lending", assetIds:["xlayer-196:usdc"],
  },
  {
    slug:"balanced-portfolio", name:"Balanced Portfolio", category:"Allocation", destination:"builder", network:"both",
    description:"Choose what to hold and give each asset a share of your portfolio.",
    mechanics:"Pick assets, set a target percentage for each one and decide how much to keep in reserve. The Builder records these targets for your review.",
    risk:"Holdings can fall together. Target weights say how you intend to allocate your budget and can drift as prices change.",
    assets:"Your selected portfolio assets", manager:"Owner-set allocation", fees:planningFees,
  },
  {
    slug:"stay-balanced", name:"Stay Balanced", category:"Rebalancing", destination:"builder", network:"both",
    description:"Set a tolerance for how far your holdings can move from their targets.",
    mechanics:"Choose target weights and a rebalance threshold. Compare the recorded plan with available observations before considering a trade.",
    risk:"Balances and prices can change between checks. A threshold can trigger frequent reviews, and trading can introduce fees and price impact.",
    assets:"Your selected portfolio assets", manager:"Owner-set rules", fees:planningFees,
  },
  {
    slug:"alpha-hunter", name:"Sentinel Signals", category:"Research", destination:"research", network:"both",
    description:"Explore market signals and decide which opportunities deserve a closer look.",
    mechanics:"Inspect available token, liquidity and risk observations, their source and their collection time. Optional research limits can narrow the results in your portfolio plan.",
    risk:"Reported liquidity may differ from an executable quote. New tokens may have concentrated ownership or incomplete data.",
    assets:"Assets covered by the selected feed", manager:"Read-only research", fees:readFees,
  },
  {
    slug:"debt-protection", name:"Debt Protection", category:"Protection", destination:"builder", network:"testnet",
    description:"Plan a capped repayment when a lending account reaches your chosen risk level.",
    mechanics:"The curated testnet template permits a repay-only operator to use idle debt tokens when loan-to-value reaches a defined threshold. The owner reviews the amount and expiry separately.",
    risk:"Fast price changes, a depleted allowance, an expired grant or insufficient idle tokens can leave debt above its trigger.",
    assets:"Eligible Sentinel testnet lending account", manager:"Bounded repayment rule", fees:"Local planning is free. An onchain grant or repayment uses testnet gas.",
    categoryId:"lending", profile:"debt-protection-v1",
  },
  {
    slug:"smart-yield", name:"Smart Yield", category:"Yield research", destination:"markets", network:"mainnet",
    description:"Compare Aave lending with Spark savings before deciding where to allocate USDC.",
    mechanics:"Inspect Aave’s variable supply rate alongside Spark’s historical change in assets per share. Compare the measurement periods, available liquidity and protocol risks.",
    risk:"A variable annualized rate and a historical share-price change measure different things. Neither determines a future return.",
    assets:"USDC and spUSDC", manager:"Owner-reviewed comparison", fees:readFees,
  },
  {
    slug:"custom-strategy", name:"Custom Strategy", category:"Strategy design", destination:"workshop", network:"testnet",
    description:"Create your own version of a strategy with a budget, trigger and expiry.",
    mechanics:"Start from a reviewed template or import a validated file in the Workshop. Edit its permission limits, save a local revision and compare its content hash before sharing it.",
    risk:"A valid template can still contain unsuitable limits or instructions. Review the allowed operation, budget and expiry before granting any authority.",
    assets:"Assets allowed by the selected template", manager:"Your chosen template", fees:"Local editing and export are free. If enabled, registry publication uses testnet gas and charges no listing fee.",
  },
] as const satisfies readonly ConsumerStrategy[];

const roadmap = [
  ["monthly-investor","Monthly Investor","Recurring investing","Plan regularly scheduled purchases.","A fixed schedule may buy during volatile markets. Available funds and trading costs affect each purchase."],
  ["auto-compound","Auto Compound","Compounding","Plan to reinvest eligible rewards into a position.","Rewards and liquidity can fall. Transaction costs may exceed the value of a small reinvestment."],
  ["take-profit","Take Profit","Trade rules","Plan to trim a position at a price you choose.","A price trigger cannot guarantee the execution price or that a position can be sold."],
  ["market-protection","Market Protection","Risk controls","Explore rules for reducing exposure as market conditions change.","Prices can move faster than observations and trades. Protection rules can also sell during short-lived volatility."],
  ["liquidity-income","Liquidity Income","Liquidity provision","Explore supplying a pair of assets to a liquidity pool.","A change in relative prices can reduce the value of a position compared with holding the assets separately."],
  ["leveraged-growth","Leveraged Growth","Leverage","Explore plans that use borrowed capital to increase market exposure.","Borrowing magnifies losses, incurs interest and can result in liquidation."],
] as const;
export const UPCOMING_STRATEGIES: readonly ConsumerStrategy[] = roadmap.map(([slug,name,category,description,risk]) => ({
  slug,name,category,description,risk, destination:"upcoming",network:"both", assets:"Asset support to be determined",manager:"Planned",
  mechanics:"This product is on the roadmap. Its supported assets, execution rules and review flow are still to be defined.",
  fees:"Fees and final product terms have not been published.",
}));
export const ALL_CONSUMER_STRATEGIES:readonly ConsumerStrategy[]=[...CONSUMER_STRATEGIES,...UPCOMING_STRATEGIES];
export function consumerStrategy(slug: string | null): ConsumerStrategy | undefined {
  return ALL_CONSUMER_STRATEGIES.find(product=>product.slug===slug);
}
export function productAction(product: ConsumerStrategy) {
  switch(product.destination) {
    case "builder": return {href:`/portfolio/create?step=2&product=${product.slug}`,label:"Use in my plan"};
    case "research":return {href:"/discover/opportunities",label:"Explore market signals"};
    case "markets":return {href:"/markets?env=mainnet",label:"Compare Aave and Spark"};
    case "workshop":return {href:"/studio/strategies",label:"Open Strategy Workshop"};
    case "upcoming":return null;
  }
}
export function productStatus(product: ConsumerStrategy) {
  if(product.destination==="upcoming") return "Coming soon";
  if(product.destination==="workshop") return "Local workshop";
  if(product.destination==="research" || product.destination==="markets") return "Read-only";
  return product.profile ? "Testnet template" : "Portfolio plan";
}

/** Classify the catalogue for the selected network before choosing what to feature. */
export function catalogueGroups(network: "testnet" | "mainnet") {
  const groups: Record<"venues" | "plans" | "research" | "otherNetwork", ConsumerStrategy[]> = {
    venues: [], plans: [], research: [], otherNetwork: [],
  };
  for (const product of CONSUMER_STRATEGIES) {
    if (product.network !== "both" && product.network !== network) groups.otherNetwork.push(product);
    else if (product.destination === "research") groups.research.push(product);
    else if (product.network === "mainnet") groups.venues.push(product);
    else groups.plans.push(product);
  }
  return groups;
}
