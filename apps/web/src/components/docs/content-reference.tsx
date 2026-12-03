/**
 * Docs, part three: financial products, multichain, security and financial risks, creator and developer tools,
 * technical evidence. Every statement is taken from the pages themselves, the strategy SDK's README and capability
 * matrix, or docs/. Server components.
 */
import { DISCLOSURES } from "@/components/domain/disclosures";
import { AAVE_RECEIPTS, SPARK_RECEIPTS } from "@/services/chain/venue-preview";
import { xLayerMainnet, xLayerTestnet } from "@/lib/chains";
import { mainnetStatusSummary } from "@/lib/environment";
import { OKX_SWITCHES } from "@/lib/okx-switches";
import { TAPEOUT } from "@/lib/tapeout";
import { A, B, Block, type DocContent, DocLinks, P, Points, Steps, Terms } from "./parts";

export const financialProducts: DocContent = {
  lede: "Explore lending, swaps and vaults. Choose a network to see testnet transactions or mainnet market data.",
  body: (
    <>
      <Block id="lending" title="Lending markets">
        <P>
          A market pairs one collateral token with one token you can borrow. Markets are <B>isolated</B>: what happens in one cannot touch another.
        </P>
        <Terms
          items={[
            ["Earn", "Lend the borrowable token and receive the supply rate. It is variable and comes from the market's interest model."],
            ["Borrow", "Supply collateral, then borrow against it up to the market's borrowing limit."],
            ["APR and APY", "APR expresses the simple annual rate. APY estimates an annual return with compounding. Both can change with market conditions."],
            ["Loan-to-value", "Your debt as a share of your collateral's value. The higher it is, the closer you are to liquidation."],
            ["Liquidation", "Above the market's liquidation threshold anyone may repay part of your debt and take collateral for it, at a discount to them."],
            ["Limits", "Borrowing limit, liquidation threshold, supply and borrow caps and a cash reserve. They are fixed when the market is created."],
          ]}
        />
      </Block>

      <Block id="swap" title="Swap">
        <P>
          A Sentinel v2 account can swap one pair of test tokens through one fixed venue. The testnet venue uses a mock price. In the closed mainnet pilot, a separate account executed a bounded WOKB to USDC swap on Uniswap V3. You can inspect the receipt on <A href="/evidence?env=mainnet">Evidence</A>.
        </P>
        <P>Slippage measures the difference between the expected price and the execution price. An operator you authorise executes the swap inside your grant. The output always goes to your account, and the swap circuit refuses a price more than 1% below the reference.</P>
      </Block>

      <Block id="vault" title="Vault">
        <P>
          A separate vault account can deposit into one test vault. The vault is a mock and pays no yield. You set a position cap and a minimum share rate before the first deposit, and you can change both.
        </P>
        <P>Vault availability depends on the build. Managed vaults remain planned.</P>
      </Block>

      <Block id="mainnet-products" title="Mainnet market data">
        <Terms items={[
          ["Uniswap V3", <><A href="/trade?env=mainnet">Trade</A> shows an indicative WOKB to USDC quote. A founder-funded account executed this route under a bounded grant.</>],
          ["Spark Savings", <><A href="/markets?view=earn&amp;env=mainnet">Earn</A> previews how many spUSDC vault shares a USDC deposit would receive. The founder-funded pilot deposited USDC and redeemed part of its spUSDC using separate permissions.</>],
          ["Aave V3", <><A href="/markets?view=borrow&amp;env=mainnet">Borrow</A> reads the native USDC reserve. You can inspect its liquidity without a wallet. The founder’s account supplied 1 USDC and withdrew 0.5 USDC. Public borrowing and repayment remain gated.</>],
        ]} />
        <P>The public app is read-only on mainnet. See the <A href="/evidence#mainnet-proof">mainnet proof record</A> for all three protocols, their settled transactions and their policy checks.</P>
      </Block>
    </>
  ),
  today: ["Earn and Borrow on X Layer testnet lending markets.", "A test swap and a test vault on a Sentinel v2 account, each through a mock.", "Read-only Uniswap quotes, Spark share previews and Aave reserve data on mainnet."],
  planned: ["Lending, swaps and vaults for visitors on mainnet. No public Peridot lending market exists there.", "Yield farming, liquidity positions, tokenized stocks, funds and other real-world assets."],
  risks: [
    "Borrowing can end in liquidation. Leave room between your loan-to-value and the threshold.",
    "Rates change with use. They are not a forecast or a promise of return.",
    "Prices come from a mock feed set by the test deployer. A stale price blocks new risk, never repayment.",
    "There is no guaranteed backstop if a liquidation does not cover a debt.",
  ],
  links: [
    { href: "/markets?view=earn", label: "Earn" },
    { href: "/markets?view=borrow", label: "Borrow" },
    { href: "/trade", label: "Trade" },
  ],
};

export function multichain(): DocContent {
  const mainnet = mainnetStatusSummary(TAPEOUT, OKX_SWITCHES);
  const others = mainnet.okxAvailableNames.filter((name) => !/x layer/i.test(name));
  return {
    lede: "Two X Layer networks, and read-only balances elsewhere.",
    body: (
      <>
        <Block id="networks" title="The networks">
          <Terms
            items={[
              [`X Layer testnet · ${xLayerTestnet.id}`, "Where everything you can sign runs. Test tokens, mock prices and mock venues."],
              [`X Layer mainnet · ${xLayerMainnet.id}`, "Visitors have read-only access. The founder-funded pilot executed a Uniswap swap, Spark deposits and redemptions, and Aave supply and withdrawal."],
              ["Other networks", others.length > 0 ? `Wallet balances on ${others.join(" and ")} can be looked up, read-only.` : "No balance lookup on another network is switched on in this build."],
            ]}
          />
        </Block>

        <Block id="mainnet" title="What read-only means on mainnet">
          <Points
            items={[
              mainnet.okxAvailableNames.length > 0 ? `Wallet balances on ${mainnet.okxAvailableNames.join(", ")} are read through OKX Onchain OS, for one public address, only when you press Look up.` : "No wallet balance lookup is switched on in this build.",
              ...(mainnet.okxQuoteAvailable ? ["An indicative WOKB to USDC price is shown. It is information, not a quote you can trade on here."] : []),
              "Policy circuits can be inspected and evaluated on Circuits, without a wallet.",
              "The app sends no mainnet transaction, and testnet balances are never shown in the mainnet view.",
            ]}
          />
        </Block>

        <Block id="switch" title="Switching">
          <P>
            The network switch in the header changes what the app shows. If your wallet is on a different network than the one you are about to sign on, a banner says so and offers to switch.
          </P>
        </Block>
      </>
    ),
    today: ["Signing on X Layer testnet.", "Reading on X Layer mainnet and, where switched on, on other networks."],
    planned: ["Executing for visitors on mainnet.", "Acting on any network other than X Layer. Nothing is moved across chains."],
    risks: ["Balances on other networks are estimates from a third party and count wallet tokens only.", "The same address can hold different things on different networks. Check the network before you rely on a number."],
    links: [
      { href: "/portfolio", label: "Portfolio" },
      { href: "/circuits", label: "Circuits" },
    ],
  };
}

export const securityAndRisks: DocContent = {
  lede: "Understand who can move funds, how account limits work and when you can lose collateral.",
  body: (
    <>
      <Block id="standing" title="Testnet disclosures">
        <dl className="divide-y divide-line border-y border-line" data-testid="docs-standing">
          {DISCLOSURES.map((item) => (
            <div key={item.key} className="grid gap-x-6 gap-y-0.5 py-3.5 sm:grid-cols-[11rem_1fr]">
              <dt className="text-[0.9375rem] font-medium">{item.short}</dt>
              <dd className="min-w-0 text-sm leading-6 text-muted">{item.long}</dd>
            </div>
          ))}
        </dl>
      </Block>

      <Block id="roles" title="Who can do what">
        <Terms
          items={[
            ["You, the owner", "Set the policy, sign and revoke grants, and withdraw. Nobody else can do any of these."],
            ["Approved protocols", "A grant applies to a particular operation and venue. The closed pilot used separate accounts for Uniswap swaps, Spark vault operations and Aave supply or withdrawal."],
            ["An operator", "An address you authorise, for a keeper or an AI. It can do the one granted operation inside its budget until the expiry. It can never withdraw or change permissions."],
            ["A market owner", "Can replace the market's policy with another registered one. Cannot move user funds, change limits or the price feed."],
            ["A strategy author", "Has no access to anything. Publishing or sharing a strategy grants nothing."],
          ]}
        />
      </Block>

      <Block id="stop" title="The emergency stop">
        <P>
          One action ends what software may do on an account. On a Sentinel v2 account a single transaction revokes every operator. On a v1 lending account the stop revokes the operators and clears the repay trigger.
        </P>
        <P>Your tokens and positions are not touched. A stop is on Portfolio and on Strategies.</P>
      </Block>

      <Block id="financial" title="Financial risks">
        <Terms
          items={[
            ["Liquidation", "If your loan-to-value rises above the market's threshold, anyone can liquidate part of the position. You lose collateral, at a discount to the liquidator."],
            ["Prices", "Testnet prices are a mock feed set by the test deployer. They are not market prices, and they can be stale."],
            ["Rates", "Supply and borrow rates are variable. They are not a promise of return."],
            ["Automation", "A rule or an agent may fail to act in time. Prices, liquidity and the network can all prevent it."],
            ["Leverage", "Leverage and lending loops multiply gains and losses. They are planned, and will sit behind a separate opt-in."],
          ]}
        />
      </Block>

      <Block id="software" title="Software risks">
        <Points
          items={[
            "No audit has been performed. The checks the app runs in your browser confirm it reads the expected contracts; they are not an audit.",
            "On testnet the policy circuits are evaluated by a development reference processor, not by TapeOut.",
            "If the processor cannot answer, actions that add risk stop. Repayment and liquidation do not depend on it.",
            "The app reads public RPC endpoints, which can lag. Read again before relying on a figure.",
          ]}
        />
      </Block>
    </>
  ),
  today: ["Limits checked on chain on every risk-increasing action.", "Owner-only withdrawal and a one-step emergency stop.", "Testnet only for visitors: no real funds are at stake."],
  planned: ["Before any funded release: verified assets and price feeds, a delay on configuration changes, and independent testing."],
  risks: ["Experimental software. Do not treat anything here as an offer, a yield promise or financial advice.", "Mainnet is a closed pilot. Do not send funds to any Sentinel contract."],
  links: [
    { href: "/strategies#stop", label: "The emergency stop" },
    { href: "/evidence", label: "Evidence" },
  ],
};

export const creatorAndDeveloperTools: DocContent = {
  lede: "Build a market, a policy or a strategy of your own, and share it for others to adopt.",
  body: (
    <>
      <Block id="studio" title="Studio">
        <P>
          <A href="/studio">Studio</A> creates an isolated lending market with your own policy on top of the protocol limits.
        </P>
        <Steps
          items={[
            ["Create", "One transaction. The market starts inactive, with immutable limits."],
            ["Seed liquidity", "Supply the borrowable asset and make sure the price feed is fresh."],
            ["Activate", "You confirm. Borrowing opens under your policy circuit."],
          ]}
        />
        <P>On testnet the factory creates markets for one approved pair of test tokens. A market owner cannot move user funds.</P>
      </Block>

      <Block id="circuits" title="Policy circuits">
        <P>
          A policy is a small stateless circuit. The contracts build its inputs, ask the processor for one bit, and enforce it. Changing a rule means a new circuit with a new hash.
        </P>
        <P>
          <A href="/circuits">Circuits</A> compiles sample rule sets in your browser and shows what a circuit sees. Publishing, importing and paid circuit listings are not implemented.
        </P>
      </Block>

      <Block id="sdk" title="The strategy SDK">
        <P>
          Strategies are plain JSON in the <B>peridot.strategy/v1</B> format. The SDK in the repository at packages/strategy-sdk does three things:
        </P>
        <Terms
          items={[
            ["Validate", "Checks an imported file against the known profiles and refuses anything else. A file is at most 8,192 characters."],
            ["Identify", "Gives each strategy a content hash. The hash names the text; it grants no authority."],
            ["Plan", "Builds the owner's unsigned transactions for adopting or revoking, from a read of the account. Signing is always the owner's."],
          ]}
        />
        <P>The same package reads and verifies the public strategy registry.</P>
      </Block>

      <Block id="publish" title="Publishing a strategy">
        <P>
          The last step of the <A href="/strategies?create=1">strategy wizard</A> can export a strategy as a file or publish it to the registry on X Layer testnet. Publishing is one transaction. It stores text and changes nothing else, and it cannot be undone.
        </P>
      </Block>
    </>
  ),
  today: ["Studio markets, policy circuits and strategy publishing on X Layer testnet.", "The strategy SDK and the Sentinel Connect server, in the repository."],
  planned: ["Managed vaults: no contract exists.", "A circuit marketplace, and any fee for creators.", "Creating markets on mainnet."],
  risks: ["Market limits are immutable after creation. A higher limit is not a safer market.", "What you publish is public and permanent. Publish only what is meant to stay public.", "Text in a strategy is shown as plain text and is never trusted as an instruction."],
  links: [
    { href: "/studio", label: "Open Studio" },
    { href: "/circuits", label: "Circuits" },
    { href: "/connect", label: "Connect" },
  ],
};

export const technicalEvidence: DocContent = {
  lede: "Every claim in the app points at a transaction, a chain read or a file you can check.",
  body: (
    <>
      <Block id="where" title="Where to look">
        <DocLinks
          links={[
            { href: "/evidence", label: "Evidence: what is real today and what is not, with the record behind each line" },
            { href: "/circuits", label: "Circuits: the policy circuits, compiled and evaluated" },
            { href: "/activity", label: "Activity: what happened on your accounts" },
          ]}
        />
      </Block>

      <Block id="spark-pilot" title="Spark Savings pilot">
        <P>On X Layer mainnet, a restricted operator deposited 1 USDC and redeemed part of the resulting spUSDC. TapeOut circuit #5 enforced the vault price limit. A separate account check enforced the spending limit.</P>
        <DocLinks links={SPARK_RECEIPTS} />
        <P>The receipts establish execution with founder funds. The public Earn screen offers a read-only share preview.</P>
      </Block>

      <Block id="aave-pilot" title="Aave V3 pilot">
        <P>A restricted operator supplied 1 USDC to the reserve and withdrew 0.5 USDC. Native circuit #6 rejected the deliberate 101-basis-point loss. The account rejected a call above its spending grant. The owner-only withdrawal was tested with a read-only simulation.</P>
        <DocLinks links={AAVE_RECEIPTS} />
      </Block>

      <Block id="owner-recovery" title="Revocation and recovery">
        <P>After the founder revoked all swap operators, another operator call reverted on-chain. The owner then recovered 0.05 WOKB and 2.572654 USDC. The <A href="/evidence#mainnet-proof">public receipt list</A> includes both withdrawals. Outage recovery was separately tested on a local fork.</P>
      </Block>

      <Block id="read" title="How to read it">
        <Points
          items={[
            "Each record names its network. A testnet record says nothing about mainnet.",
            "A simulation is never presented as a transaction, and a scripted client is never presented as a language model.",
            "A record of a fork or a local run is labelled as one. Only public transactions and reads are publicly verifiable.",
            "Peridot Sentinel is not sponsored, endorsed or audited by OKX, X Layer or TapeOut.",
          ]}
        />
      </Block>

      <Block id="references" title="References">
        <DocLinks
          links={[
            { href: xLayerTestnet.blockExplorers.default.url, label: "X Layer testnet explorer" },
            { href: xLayerMainnet.blockExplorers.default.url, label: "X Layer explorer" },
            { href: "https://web3.okx.com/onchainos/dev-docs/xlayer/developer/build-on-xlayer/about-xlayer", label: "X Layer developer docs" },
            { href: "https://github.com/TapeOutProtocol/TAPs", label: "TapeOut TAP specifications" },
          ]}
        />
      </Block>
    </>
  ),
  today: ["Deployment checks, account records and receipts on X Layer testnet.", "Read-only circuit evaluation and verified founder-funded Uniswap, Spark and Aave pilot receipts on X Layer mainnet."],
  planned: [],
  risks: ["Evidence shows what happened once. It is not an audit and not a guarantee about the future."],
};
