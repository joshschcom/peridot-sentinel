/**
 * Docs, part one: getting started, portfolio creation, assets and allocations, strategies and sharing.
 * Every statement is taken from the pages themselves, the strategy SDK's README and capability matrix, or docs/.
 * Server components.
 */
import { FAUCET_URL } from "@/lib/chains";
import { A, B, Block, type DocContent, P, Points, StatusDot, Steps, Terms } from "./parts";
import { ACTIVATION_STATES, MATRIX_ASSETS, PLANNED_STRATEGY_CATEGORIES, STATUS_ORDER, STATUS_TEXT } from "./sections";

export const gettingStarted: DocContent = {
  lede: "You set the rules. Your account enforces them on every action.",
  body: (
    <>
      <Block id="what" title="What Sentinel is">
        <P>
          A <B>Sentinel account</B> is a smart account that you own. It holds your position and checks your rules each time something would add risk.
        </P>
        <P>
          Software can act for you: a fixed rule, or an AI you run yourself. It acts only inside a <B>grant</B> that you sign: one operation, a budget and an expiry. Only you can withdraw.
        </P>
      </Block>

      <Block id="first-steps" title="Your first steps">
        <Steps
          items={[
            [
              "Connect a wallet on X Layer testnet",
              <>
                Transactions need a little test OKB for fees
                {FAUCET_URL ? (
                  <>
                    {" "}
                    (
                    <a href={FAUCET_URL} target="_blank" rel="noreferrer" className="font-medium text-fg underline underline-offset-4">
                      faucet
                    </a>
                    )
                  </>
                ) : null}
                . Test tokens have no value.
              </>,
            ],
            ["Create a Sentinel account", "One per lending market. Your policy is attached from the first block."],
            ["Fund it and open a position", "Supply collateral or lend through Earn, or borrow through Borrow."],
            ["Put a strategy on it", "Adopt a template by signing a bounded, expiring grant for an operator you choose."],
          ]}
        />
        <P>
          Prefer to plan first? The <A href="/portfolio/create">Portfolio Builder</A> needs no wallet.
        </P>
      </Block>

      <Block id="authorisation" title="How a policy is enforced">
        <P>The account checks your permissions and the market rules before a transaction can settle.</P>
        <Steps
          items={[
            ["Define", "A rule is a small typed policy: a loan-to-value cap, allowed actions, a price limit on a swap."],
            ["Compile", "It compiles to a stateless TapeOut-format circuit with a deterministic hash."],
            ["Enforce", "Every risk-increasing transaction is checked against the circuits. Repayment and safe exits are never blocked."],
          ]}
        />
        <P>
          <A href="/circuits">Inspect the circuits</A>
        </P>
      </Block>

      <Block id="accounts" title="How a Sentinel account works">
        <Steps
          items={[
            ["Create", "One account per market, with your policy attached."],
            ["Fund", "Supply test tokens from your wallet through Earn."],
            ["Supply and borrow", "The account holds the collateral and the debt."],
            ["Stay in control", "Withdrawals always pay the owner. Repayment is never blocked."],
          ]}
        />
      </Block>
    </>
  ),
  today: ["Everything you can sign runs on X Layer testnet, with test tokens that have no value.", "Lending markets, Sentinel accounts, two strategies, a test swap and your own AI over Sentinel Connect."],
  planned: ["Funding and running a whole portfolio from one plan.", "A hosted Sentinel AI, bank transfers and more asset types."],
  risks: ["The software is experimental and has not been audited.", "Prices on testnet come from a mock feed. Nothing here is an offer, a yield promise or financial advice."],
  links: [
    { href: "/portfolio", label: "Open Portfolio" },
    { href: "/discover", label: "Explore strategies" },
  ],
};

export const portfolioCreation: DocContent = {
  lede: "Plan a portfolio step by step. No wallet is needed until you decide to act.",
  body: (
    <>
      <Block id="builder" title="The Portfolio Builder">
        <P>
          The Builder at <A href="/portfolio/create">Portfolio, Create</A> asks one question at a time and draws your plan as you go.
        </P>
        <Steps
          items={[
            ["Assets", "Pick what you want to hold and give each a share of the whole."],
            ["Strategy", "Hold, pick a strategy from Discover, import one, or create your own."],
            ["Automation", "Choose which rules should apply. Each one says whether it is enforced today or planned."],
            ["Management", "Yourself, a rule, or your own AI. A hosted Sentinel AI is planned."],
            ["Review", "Everything in one place, with the planned parts kept apart."],
            ["Funding", "From your wallet today. Transfers are planned."],
            ["Activation", "Each part that can run today opens the page where you review and sign it."],
          ]}
        />
      </Block>

      <Block id="plan" title="A plan is not a permission">
        <P>
          A plan is a description: assets, shares, strategies and settings. It holds no key and no signature, and saving it authorises nothing.
        </P>
        <P>Your draft is kept in this browser only, as a convenience. You can start over at any time.</P>
      </Block>

      <Block id="activation" title="Activation hands off">
        <P>The Builder sends no transaction of its own. It links to the pages that already do the work, and you sign there:</P>
        <Terms
          items={[
            ["Account", <>Created on <A href="/portfolio#accounts">Portfolio</A>.</>],
            ["Funding", <>Supplied through <A href="/markets?view=earn">Earn</A>.</>],
            ["Strategy", <>Reviewed and authorised in the <A href="/strategies?create=1">strategy wizard</A>, with its exact operation, budget and expiry.</>],
            ["Your own AI", <>Set up on <A href="/connect">Connect</A>.</>],
            ["Swap", <>The testnet swap on <A href="/trade">Trade</A>.</>],
          ]}
        />
        <P>Anything else in a plan is marked Planned or Read-only. It can be saved, never activated.</P>
      </Block>
    </>
  ),
  today: ["Planning without a wallet.", "Hand-off to the existing account, Earn, strategy, Connect and Trade pages on X Layer testnet."],
  planned: [
    "Funding and allocating a whole plan in one guided run.",
    <>
      Tracking a plan through its states: <span className="lowercase">{ACTIVATION_STATES.join(", ")}</span>. Funding, allocation and authorisation stay separate steps, never one transaction.
    </>,
    "Several named portfolios.",
  ],
  risks: ["A plan can contain parts that cannot run yet. Read the status of each part before you rely on it.", "On mainnet a plan stays a plan: visitors cannot execute there."],
  links: [
    { href: "/portfolio/create", label: "Open the Portfolio Builder" },
    { href: "/portfolio", label: "Portfolio" },
  ],
};

export const assetsAndAllocations: DocContent = {
  lede: "What you can put in a plan, how shares are counted, and what each availability label means.",
  body: (
    <>
      <Block id="allocations" title="Allocations">
        <P>
          You give each asset a share of the portfolio in percent. Shares are stored in <B>basis points</B>: one basis point is a hundredth of a percent, so 25% is 2,500 and the whole portfolio is 10,000.
        </P>
        <P>Whole numbers add up exactly. A plan must come to 100%, or name the part it leaves aside as a reserve.</P>
      </Block>

      <Block id="kinds" title="Things that sound alike and are not">
        <Terms
          items={[
            ["Fiat and stablecoin", "Fiat is money at a bank. A stablecoin is a token that aims at the price of a currency. It is not a bank deposit."],
            ["Tokenized security and share", "A tokenized stock or fund is a token that tracks a share or a fund. It is not the share: it carries no shareholder vote, and it depends on its issuer, on custody and on where you live."],
            ["Test token and token", "On testnet every token is a stand-in without value, and anyone can mint it."],
          ]}
        />
      </Block>

      <Block id="status" title="Availability">
        <Terms items={STATUS_ORDER.map((status) => [<StatusDot key={status} tone={STATUS_TEXT[status].tone}>{STATUS_TEXT[status].label}</StatusDot>, STATUS_TEXT[status].meaning] as const)} />
      </Block>

      <Block id="catalogue" title="The catalogue">
        <P>From the capability list the Builder reads. A status is a fact about this build, not a forecast.</P>
        <ul className="divide-y divide-line border-y border-line" data-testid="docs-assets">
          {MATRIX_ASSETS.map((asset) => (
            <li key={asset.id} className="flex items-center justify-between gap-4 py-3" data-asset={asset.id} data-status={asset.status}>
              <div className="min-w-0">
                <div className="text-[0.9375rem] font-medium">{asset.symbol ? `${asset.symbol} · ${asset.name}` : asset.name}</div>
                <div className="text-xs text-faint">{asset.network}</div>
              </div>
              <span className="shrink-0 text-[0.8125rem] text-muted">
                <StatusDot tone={STATUS_TEXT[asset.status].tone}>{STATUS_TEXT[asset.status].label}</StatusDot>
              </span>
            </li>
          ))}
        </ul>
      </Block>
    </>
  ),
  today: ["Test tokens on X Layer testnet can be supplied, lent, borrowed and swapped.", "Wallet balances on mainnet networks can be read. Nothing is moved."],
  planned: ["Euro and other fiat, bitcoin, tokenized stocks, funds and other real-world assets.", "Amounts in a display currency are offered only where the app reads a real price."],
  risks: ["A stablecoin is not a bank deposit, and a tokenized security depends on its issuer.", "Testnet prices are set by the test deployer and are not market prices."],
  links: [
    { href: "/portfolio/create", label: "Open the Portfolio Builder" },
    { href: "/docs/financial-products", label: "Financial products" },
  ],
};

export const strategiesAndSharing: DocContent = {
  lede: "A strategy is a short, readable template. Adopting one is always your own signature.",
  body: (
    <>
      <Block id="what" title="What a strategy is">
        <P>
          A strategy names one operation, a budget and an expiry. Two are ready on testnet:
        </P>
        <Terms
          items={[
            ["Debt protection", "Rule-based. When your loan-to-value reaches the trigger you chose, an operator may repay debt from the account's own idle funds. It can do nothing else."],
            ["Restricted agent swap", "For your own AI. An operator may swap one test token for another on one venue, up to a limit per swap and in total, at a price no more than 1% below the reference. The result always goes to your account."],
          ]}
        />
        <P>
          The <A href="/strategies?create=1">strategy wizard</A> has four steps: choose, set the limits, choose how it runs, review and authorise.
        </P>
      </Block>

      <Block id="run" title="Who runs it">
        <Terms
          items={[
            ["Rule-based", "A fixed rule the contract checks. An operator you choose sends the transaction when the rule is met."],
            ["Bring your own AI", <>Your own agent proposes and acts through <A href="/docs/sentinel-connect">Sentinel Connect</A>, when you run it.</>],
          ]}
        />
        <P>Either way the operator is an address you enter yourself. Adopting authorises it and runs nothing by itself.</P>
      </Block>

      <Block id="sharing" title="Import, export and the public registry">
        <Points
          items={[
            "Export a strategy as a small file, or import one someone sent you. A file is checked before it is shown: unknown fields, addresses and anything that looks like a key are refused.",
            "Publish a strategy to the public registry on X Layer testnet, and find published ones on Discover. The registry has no owner, cannot be upgraded and charges no fee.",
            "A published version can never be changed. A new version is a new entry, shown with the address that published it.",
            "A listing says which text an address published. It is not a recommendation.",
          ]}
        />
      </Block>

      <Block id="authority" title="Sharing never grants authority">
        <P>
          A shared strategy is text. It gives its author no access to your account, and importing it signs nothing. If you adopt it, you choose the operator, set the limits and sign for your own account.
        </P>
        <P>Performance figures are not shown, because none exist yet.</P>
      </Block>

      <Block id="fees" title="Creator fees: a proposal, not a feature">
        <P>
          A fee model for strategy creators has been proposed: free strategies, a subscription or licence, or a performance fee shared between the creator and Peridot. One illustration is 10% of eligible net profit above the high-water mark (the previous high), with 70% of that to the creator and 30% to Peridot.
        </P>
        <P>
          <B>None of this is implemented.</B> No fee is charged or collected today, and adopting a strategy pays no one. It would first need reliable accounting across deposits and withdrawals, and a legal review.
        </P>
      </Block>
    </>
  ),
  today: ["Two curated strategies on X Layer testnet, adopted from your own wallet.", "Import, export, publishing to the registry and reading it on Discover."],
  planned: [
    <>
      More kinds of strategy: {PLANNED_STRATEGY_CATEGORIES.map((category) => category.label).join(", ")}.
    </>,
    PLANNED_STRATEGY_CATEGORIES.some((category) => category.optIn) ? (
      <>
        {PLANNED_STRATEGY_CATEGORIES.filter((category) => category.optIn).map((category) => category.label).join(" and ")} need a separate opt-in with their own risk warning, even in a plan.
      </>
    ) : (
      "Strategies on mainnet."
    ),
    "Any fee for creators.",
  ],
  risks: ["Read what a strategy allows before you sign. A strategy text can be misleading; the grant you sign is what binds the operator.", "Anything you publish is public and permanent.", "A new grant for the same operator replaces the old one and refills its budget."],
  links: [
    { href: "/discover", label: "Discover strategies" },
    { href: "/strategies", label: "Your strategies" },
  ],
};
