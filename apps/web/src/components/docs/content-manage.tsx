/**
 * Docs, part two: automation, Sentinel AI, Sentinel Connect, funding and withdrawals.
 * Every statement is taken from the pages themselves, the strategy SDK's README and capability matrix, or docs/.
 * Server components.
 */
import { FAUCET_URL } from "@/lib/chains";
import { A, B, Block, type DocContent, P, Points, Steps, Terms } from "./parts";

export const automation: DocContent = {
  lede: "What the contracts enforce today, and what is still only a setting in a plan.",
  body: (
    <>
      <Block id="enforced" title="Enforced today, on testnet">
        <Terms
          items={[
            ["One operation", "A grant names the single thing an operator may do, for example repay or one swap route. Anything else is refused by the account."],
            ["Budget", "The most an operator may use in total, and for a swap per call. It only goes down."],
            ["Expiry", "A grant ends by itself: seven days at most for a testnet strategy."],
            ["Debt protection", "A repay-only grant and a loan-to-value trigger. Below the trigger the operator cannot act."],
            ["Swap price limit", "The swap circuit refuses a price more than 1% below the reference price."],
            ["Emergency stop", "You revoke every operator of an account yourself, at any time."],
          ]}
        />
        <P>
          Enforced means the account contract checks it inside the transaction. The deterministic testnet runner can monitor an enrolled account and prepare a repayment proposal. A separate authorized process must submit any transaction.
        </P>
      </Block>

      <Block id="planned" title="Planned: portfolio automation">
        <P>The Builder lets you record these settings in a plan. The available testnet schedule covers debt protection. Scheduled portfolio rebalancing is planned.</P>
        <Points
          items={[
            "Rebalancing back to your target shares, with daily, weekly or monthly checks.",
            "A maximum drift before anything is traded, and a maximum cost per transaction.",
            "Reinvesting rewards.",
            "A list of approved protocols and a minimum reserve kept liquid.",
            "Leverage and lending loops, each behind its own opt-in and risk warning.",
          ]}
        />
      </Block>

      <Block id="conditions" title="No unconditional trades">
        <P>
          A check is not a trade. Planned rebalancing acts only when the portfolio has really drifted past your limit, the cost is inside your limit, there is enough liquidity, and a grant you signed still covers it. A date on the calendar is never a reason to trade.
        </P>
      </Block>
    </>
  ),
  today: ["Operation, budget and expiry on every grant. Debt protection. The 1% swap price limit. The emergency stop.", "On mainnet, the founder pilot separately demonstrated bounded swaps on Uniswap, Spark vault deposits and redemptions, and Aave supply and withdrawal."],
  planned: ["Scheduled rebalancing, drift and cost limits, reward compounding, reserves.", "Leverage and lending loops."],
  risks: [
    "Automation is not a guarantee: prices, liquidity and the network can prevent an action in time.",
    "Debt protection needs a fresh price. During a price outage it can fail; you can still repay yourself.",
    "A trigger applies to the whole account, so changing it affects every repay operator of that account.",
  ],
  links: [
    { href: "/docs/continuous-automation", label: "Set up continuous monitoring" },
    { href: "/strategies", label: "Your strategies and the emergency stop" },
    { href: "/docs/security-and-risks", label: "Security and financial risks" },
  ],
};

export const sentinelAi: DocContent = {
  lede: "A hosted Sentinel AI is planned. It is not built, and nothing here runs a model for you.",
  body: (
    <>
      <Block id="status" title="Where it stands">
        <P>
          Hosted AI is planned. An enrolled testnet account can use the separate deterministic runner between visits.
        </P>
        <P>
          Where the app says <B>Hosted Sentinel AI</B>, it is always marked Planned. You can choose it in a plan; it cannot be switched on.
        </P>
      </Block>

      <Block id="design" title="What it is meant to be">
        <P>The design is a read-only assistant that explains and proposes:</P>
        <Points
          items={[
            "It reads your portfolio and the limits on your account, and explains them.",
            "It drafts a proposal with a plain preview. You sign it in your own wallet, or you do not.",
            "It never holds your key or an operator key, and never sends a transaction for you.",
          ]}
        />
      </Block>

      <Block id="meanwhile" title="What you can use today">
        <Terms
          items={[
            ["Your own AI", <>Connect a model you run yourself through <A href="/docs/sentinel-connect">Sentinel Connect</A>.</>],
            ["A rule", <>Adopt a rule-based strategy such as debt protection. See <A href="/docs/automation">Automation</A>.</>],
            ["Yourself", "Act from your own wallet on Earn, Borrow and Trade."],
          ]}
        />
      </Block>
    </>
  ),
  today: ["Deterministic testnet monitoring is available to enrolled accounts with an operator-run service."],
  planned: ["A read-only assistant that explains your portfolio and drafts proposals for you to sign.", "Always-on hosted model reasoning is planned."],
  risks: ["An assistant can be wrong. A proposal is a suggestion until you have read and signed it.", "It is planned, and no date is promised. Anything that presents itself as a live Sentinel AI today is not this product."],
  links: [
    { href: "/connect", label: "Connect your own AI" },
    { href: "/docs/sentinel-connect", label: "Sentinel Connect" },
  ],
};

export const sentinelConnect: DocContent = {
  lede: "Choose what your agent can read and which actions it may take.",
  body: (
    <>
      <Block id="what" title="What it is">
        <P>
          Sentinel Connect is a small server that speaks <B>MCP</B>, the protocol AI clients use to call tools. It runs on your machine, next to your model. Peridot hosts no model.
        </P>
        <P>
          An <B>agent-directed</B> MCP client calls tools during a session. A background schedule requires a running service and account enrollment.
        </P>
      </Block>

      <Block id="how" title="How it works">
        <Steps
          items={[
            ["You grant", "You sign a grant for an operator address: one operation, a per-call and a total limit, an expiry."],
            ["Your agent proposes", "It reads your account and tests the action first. It cannot name a recipient or reach another account."],
            ["The account decides", "The contract checks the grant and the policy circuit on every call. Anything outside the grant reverts."],
          ]}
        />
      </Block>

      <Block id="setup" title="Setting it up">
        <Steps
          items={[
            ["Choose a compatible client", "Claude Code, or any other MCP client you run."],
            ["Set permissions", "As the owner, grant one operator on chain: which operation, how much, until when."],
            ["Follow the setup instructions", "A few commands in a checkout of the repository. They need no key."],
            ["Verify the connection", "Ask your AI for something that only reads. Nothing is sent."],
          ]}
        />
        <P>
          The commands, the configuration file and a first prompt are on <A href="/connect">Connect</A>.
        </P>
      </Block>

      <Block id="agent-permissions" title="Agent permissions">
        <Terms items={[
          ["Read only", "Your agent can read balances, rules and grants without an operator key."],
          ["Owner approval", "Review the proposed action in your wallet. You choose whether to sign."],
          ["Act within limits", "A signed grant specifies the operator, account, operation, input asset, spending limit and expiry. A per-call limit caps one action. A cumulative limit caps everything the operator can spend under that grant."],
        ]} />
        <P>Permissions belong to individual accounts. A swap permission gives an operator no access to a vault. Review each account and confirm each required signature separately. To stop an operator that acts on multiple accounts, revoke its access on each one.</P>
      </Block>

      <Block id="limits" title="What your AI can and cannot do">
        <Terms
          items={[
            ["It can", "Read the account, its policies and what is left of the grant. Simulate. Execute the one granted operation."],
            ["It cannot", "Withdraw, change permissions, pick a recipient, send arbitrary calls, or act after the grant is revoked, expired or spent."],
            ["Keys", "The operator key stays with the server you run. It is never typed into this site, and the model never sees it. Your owner key is never involved."],
            ["Stopping", "Revoke the operator with the emergency stop. Closing the server ends the session; nothing keeps running."],
          ]}
        />
        <P>The limits are in the account contract and in the tool list, not in a promise from the agent.</P>
      </Block>
    </>
  ),
  today: ["Available on X Layer testnet, agent-directed.", "Without a key every read, quote and simulate tool works, and the execute tool is disabled."],
  planned: ["Agent execution for visitors on mainnet is not offered.", "Continuous execution by a hosted model is planned."],
  risks: ["Whoever holds the operator key can use the whole grant. Give it only to a server you run yourself.", "The account can change between a simulation and the transaction, so a simulated result is not a promise.", "Keep grants small and short."],
  links: [
    { href: "/connect", label: "Open Connect" },
    { href: "/strategies/agent", label: "Review agent permissions" },
  ],
};

export const fundingAndWithdrawals: DocContent = {
  lede: "Today you fund from your own wallet. Only the owner can ever withdraw.",
  body: (
    <>
      <Block id="today" title="Funding today">
        <Steps
          items={[
            [
              "Get test OKB for fees",
              FAUCET_URL ? (
                <>
                  From the{" "}
                  <a href={FAUCET_URL} target="_blank" rel="noreferrer" className="font-medium text-fg underline underline-offset-4">
                    X Layer faucet
                  </a>
                  . It pays for testnet transactions.
                </>
              ) : (
                "It pays for testnet transactions."
              ),
            ],
            ["Mint test tokens", "On a market page, with one transaction. They have no value."],
            ["Supply", <>Through <A href="/markets?view=earn">Earn</A>, into your Sentinel account or straight from your wallet.</>],
          ]}
        />
        <P>
          On mainnet nothing can be funded here. The mainnet pilot is closed and founder-funded, and no deposits are invited.
        </P>
      </Block>

      <Block id="fees" title="Transaction fees">
        <P>Saving a plan is free. When you send a transaction, your wallet shows the network fee. A swap can also include a venue fee in its quoted price.</P>
      </Block>

      <Block id="withdraw" title="Withdrawals">
        <Points
          items={[
            "Only the owner of an account can withdraw from it, and a withdrawal always pays the owner.",
            "An operator or an AI can act inside the limits you sign. No grant includes a permission to withdraw.",
            "Repayment is never blocked. With open debt, taking collateral out must leave the position inside its limits.",
          ]}
        />
      </Block>

      <Block id="planned" title="Planned, not enabled">
        <Terms
          items={[
            ["Crypto transfer", "Sending tokens to a deposit address for a plan. No such address is issued today, so nothing here receives a transfer."],
            ["Bank transfer", "Paying in euro by bank transfer through Bridge. Not enabled. It will need identity checks, and which network it settles on is not confirmed."],
          ]}
        />
        <P>
          <B>This app shows no bank details of any kind.</B> Until bank transfer is enabled and announced on this page, treat any bank details presented in Sentinel&apos;s name as not ours.
        </P>
      </Block>
    </>
  ),
  today: ["Funding from your wallet on X Layer testnet, with test tokens.", "Owner-only withdrawal, enforced by the account contract."],
  planned: ["Crypto transfer to a deposit address.", "Bank transfer in euro through Bridge, and later paying out to a bank account."],
  risks: ["Test tokens have no value. Do not send real assets to a testnet address.", "A withdrawal can be limited by the market's available liquidity and by your own open debt.", "Funding, allocation and authorisation are separate steps. One can succeed while the next has not happened."],
  links: [
    { href: "/markets?view=earn", label: "Open Earn" },
    { href: "/portfolio", label: "Portfolio" },
  ],
};
