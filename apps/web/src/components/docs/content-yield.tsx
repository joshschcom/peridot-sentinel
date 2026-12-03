import { Block, P, type DocContent } from "./parts";

export const yieldAndPriceRules: DocContent = {
  lede: "Estimate income on a planned allocation and set the price conditions you want to review.",
  body: <>
    <Block id="yield-estimates" title="Reading an income estimate">
      <P>Gross portfolio yield weights each product’s comparable annual yield by its share of your allocation. A 50% allocation to a lending product contributes half its effective annual rate. An ordinary cash holding contributes zero passive income. A holding that already earns through a vault needs the vault’s rate.</P>
      <P>Coverage tells you how much of the plan has usable rate evidence. A missing or stale product rate leaves its allocation unknown. A covered portion is labelled separately when the full portfolio cannot be estimated. A displayed monthly amount is a projection assuming the rate holds throughout the period.</P>
      <P>Aave supplies a variable lending APR. An APY derived from it depends on an explicit compounding assumption. Spark’s vault sets a per-second savings multiplier. Its forward APY estimate assumes this multiplier stays constant for 365 days. Governance can change it. Spark vault shares can also be measured by comparing the assets redeemable per share between two observed blocks. Annualizing that historical change would extrapolate a past window to one year. Realized return requires a specific investor’s cash flows and costs. Neither measure establishes the current supplier APY.</P>
      <P>Transaction and automation costs reduce net income. Unknown costs leave the net estimate unavailable. Borrowing interest is a separate expense. Deposits, token price movements and past trades are excluded from passive income. Backtested returns require a separate historical simulation.</P>
    </Block>
    <Block id="price-rules" title="Planning a price rule">
      <P>Choose an asset, its reference price, a profit or loss threshold, the amount to sell and where to send the proceeds. Specify the price currency and how you set the reference. Expiry and repeat preferences describe when you intend the rule to apply.</P>
      <P>Pair a take-profit and stop-loss instruction with one-cancels-other if they cover the same quantity. The plan reserves that quantity once. Review other uses of the asset, including lending, vault deposits, liquidity positions and portfolio rebalancing. An unknown liquid balance leaves the executable quantity unverified.</P>
      <P>A trigger can be crossed between observations. Liquidity, price changes, execution limits or an expired permission can prevent a sale. Saving rules grants no trading authority and starts no price monitoring.</P>
    </Block>
  </>,
  today: ["Compare eligible financial products using dated observations.", "Save price instructions with an editable portfolio plan."],
  planned: ["Price monitoring, notifications, bounded execution and follow-on investment of proceeds require verified runtime and policy support."],
  risks: ["Rates change. Estimated income is not guaranteed.", "A stop-loss cannot guarantee a sale or a minimum exit price."],
  links: [{ href: "/portfolio/create?step=2", label: "Portfolio Builder" }, { href: "/studio/strategies", label: "Strategy workshop" }],
};
