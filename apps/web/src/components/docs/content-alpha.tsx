import { Block, type DocContent, P, Steps, Terms } from "./parts";

export const alphaHunting: DocContent = {
  lede: "Use market observations to research a small part of your portfolio. Set its limits before considering a position.",
  body: <>
    <Block id="sources" title="Where an opportunity comes from">
      <P>Discover samples the OKX trending list on the selected network when the operator has verified free account access. The recent-launch view uses the first trade time in that sample. Volume and liquidity changes need two observations. Risk flags come from the provider. A receipt time tells you when Sentinel received a response. The provider may omit the time of its underlying measurement.</P>
      <P>Each asset is identified by its network and contract address or mint. Two tokens can share a ticker. A missing feed, rate limit or payment challenge leaves the affected view unavailable.</P>
    </Block>
    <Block id="limits" title="Set a research budget">
      <Terms items={[
        ["Capital and position size", "In the Builder choose a capital ceiling and the most you would allocate to one position, in the plan’s display currency. Choose allowed assets, networks and opportunity categories."],
        ["Quality and cost", "Set minimum age, minimum executable liquidity, maximum top-holder concentration, execution loss and daily turnover. The research screen can compare available observations. Actual sell depth and execution loss need a current, size-specific quote."],
        ["Exits", "Stop-loss and take-profit thresholds record your preferences. Trading halts, transfer restrictions, thin liquidity or changing prices can prevent an exit."],
        ["Approval", "A research preference gives no spending authority. Approval-required records your preference to review an opportunity before acting. Sentinel Signals funding and order submission require a separately enforced capital boundary."],
      ]} />
    </Block>
    <Block id="risk" title="What can prevent a purchase">
      <P>Unknown ownership concentration, inconsistent prices, missing sell liquidity and unexpected transfer behavior all leave execution ineligible. A provider risk score cannot establish the safety of a token or pool. Only independently verified assets, adapters, recipients and native policies could support future execution.</P>
    </Block>
  </>,
  today: ["Optional research limits in a saved portfolio.", "Read-only trending observations and sample-derived signals when the operator enables verified access."],
  planned: ["Isolated Sentinel Signals spending authority, autonomous purchases and automatic exits.", "Smart-money signals and cross-protocol opportunity rankings require separately verified sources."],
  risks: ["Thin liquidity can make the displayed price impossible to realize. Provider records and strategy text may contain errors or misleading claims."],
  links: [{ href: "/discover/opportunities", label: "Explore market opportunities" }, { href: "/docs/continuous-automation", label: "Monitoring and financial permissions" }, { href: "https://web3.okx.com/onchainos/dev-docs/market/market-api-fee", label: "OKX market data plans and endpoint tiers" }],
};

export const continuousAutomation: DocContent = {
  lede: "A running service can check an enrolled testnet lending account while your browser is closed. You choose separately what financial actions an operator may take.",
  body: <>
    <Block id="enroll" title="Start a testnet monitor">
      <Steps items={[
        ["Save a portfolio", "In the Builder choose the deterministic runner, an evaluation interval and advisory or approval-required monitoring."],
        ["Enroll the account", "In Agent Configuration connect the owner wallet on X Layer testnet. Choose an eligible lending account and repay operator. Review the monitoring message in your wallet. Browser controls require an operator-configured service."],
        ["Check the result", "Look for a recent service heartbeat, then read your account’s next evaluation and decision history. A skipped evaluation can mean the grant is exhausted, the trigger was not reached or a price could not be verified."],
      ]} />
    </Block>
    <Block id="runtime" title="Choose a runtime and permission mode">
      <Terms items={[
        ["Manual", "Use your wallet when you choose to act. A saved plan alone has no schedule."],
        ["Advisory", "The deterministic service records observations. An eligible repayment appears as an advisory decision."],
        ["Approval-required", "The service may prepare a simulated repayment proposal for review. Review repeats the checks. The proposal service has no signing key."],
        ["Bounded independent", "The existing closed integrations depend on a specific on-chain grant. Independently executing scheduled actions through this runner is planned."],
        ["AI runtimes", "Hosted Sentinel AI and a Sentinel-hosted model of your choice are planned. An external MCP client runs when its host calls it. Continuous external operation needs a separate scheduler."],
      ]} />
    </Block>
    <Block id="stops" title="Pause monitoring or revoke financial authority">
      <P>Pause suspends local evaluations for this account and withdraws pending proposals. To remove an operator’s financial authority, use the account’s on-chain revocation flow, confirm the wallet transaction and verify the resulting grant on the correct network. Other accounts and grants have their own permissions. The runner never renews an expired grant.</P>
    </Block>
    <Block id="operator" title="Operator commands">
      <P>From the repository, run <code>node services/runner/cli.mjs --help</code> for the enrollment and service commands. The historical proposal and exhausted-budget examples can be replayed locally with <code>demo --historical</code> and <code>demo --recorded</code>. Each replay identifies its original testnet block.</P>
    </Block>
  </>,
  today: ["A persistent, operator-run testnet repayment monitor with per-account decisions, signed owner controls and proposal revalidation."],
  planned: ["Hosted AI scheduling, periodic cross-protocol rate comparisons and financial submission by the new runner."],
  risks: ["An offline service can miss a trigger. A simulation becomes outdated as prices, balances or grants change."],
  links: [{ href: "/strategies/agent", label: "Open Agent Configuration" }, { href: "/docs/automation", label: "On-chain permissions and budgets" }, { href: "/docs/alpha-hunting", label: "Sentinel Signals and liquidity risk" }],
};
