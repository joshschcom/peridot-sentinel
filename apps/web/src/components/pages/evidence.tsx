/**
 * Evidence (run 10, spec §17): the technical record, moved off the retail surfaces into one view.
 *   status        each claim with the transaction, chain read or manifest behind it (was on the landing page)
 *   swap path     Sentinel v2 deployment check, reference account and public receipts (was on Trade)
 *   mainnet       the closed-pilot capability matrix, pinned specification and circuits (was on Portfolio and Trade)
 *   limits        what works today and what does not, with the six standing disclosures (was on the landing page)
 * Server component: everything here is derived from files in the build. The live parts are client components.
 */
import Link from "next/link";
import { Disclosures } from "@/components/domain/disclosures";
import { MainnetPilotAvailability } from "@/components/domain/mainnet-pilot";
import { type DotTone, Fold, ROWS, StatusDot } from "@/components/domain/log-coverage";
import { Mono } from "@/components/ui/core";
import { TARGET_KIND, explorerTxUrl } from "@/lib/chains";
import { CONNECT, CONNECT_STATUS_LABEL, connectVerified } from "@/lib/connect";
import { mainnetStatusSummary } from "@/lib/environment";
import { EVIDENCE } from "@/lib/evidence";
import { EXPANSION, V2_SWAP_LABEL } from "@/lib/expansion";
import { shortAddress, shortHash } from "@/lib/format";
import { OKX_SWITCHES } from "@/lib/okx-switches";
import { CURATED, templateAvailability } from "@/lib/strategy";
import { STRATEGY_CONTEXT, VAULT_UI_ON } from "@/lib/strategy-context";
import { TAPEOUT } from "@/lib/tapeout";
import { RUNTIME } from "@/services/runtime";
import { EvidenceSwap } from "./evidence-swap";

const SECTIONS = [
  { href: "#status", label: "Status" },
  { href: "#swap", label: "Swap path" },
  { href: "#mainnet-pilot", label: "Mainnet pilot" },
  { href: "#limits", label: "Limits" },
];

const LINK = "font-medium text-fg underline underline-offset-4";

/** `art`: the header illustration, passed in by the server route (the page's swap section is a client component). */
export function EvidencePage({ art }: { art?: React.ReactNode }) {
  // The two lists under "Limits" are derived, so they cannot promise what this build does not do.
  const adopt = (profile: string) => {
    const entry = CURATED.find((item) => item.template.profile === profile);
    return entry ? templateAvailability(entry.template, STRATEGY_CONTEXT) : null;
  };
  const debt = adopt("debt-protection-v1");
  const swap = adopt("restricted-swap-v2");
  const live = RUNTIME.manifest.state === "deployed" && TARGET_KIND === "testnet" && !RUNTIME.fixture;
  return (
    <div className="space-y-14" data-testid="evidence">
      <header className="grid items-center gap-x-12 gap-y-8 md:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0">
          <h1 className="title">Evidence</h1>
          <p className="mt-2 max-w-xl text-[0.9375rem] text-muted">What is real today and what is not, each with the transaction, chain read or manifest behind it.</p>
          <nav aria-label="On this page" className="mt-5">
            <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
              {SECTIONS.map((section) => (
                <li key={section.href}>
                  <a href={section.href} className="inline-flex min-h-8 items-center font-medium text-muted underline-offset-4 hover:text-fg hover:underline">
                    {section.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        {art ? <div className="hidden md:block">{art}</div> : null}
      </header>

      <section id="status" className="scroll-mt-28" data-testid="evidence-status">
        <h2 className="section-title">Status</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">Peridot Sentinel is not sponsored, endorsed or audited by OKX, X Layer or TapeOut.</p>
        <StatusList />
        <p className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <Link href="/circuits" className={LINK}>
            Circuits and native evaluation
          </Link>
          <Link href="/activity" className={LINK}>
            Recorded activity
          </Link>
        </p>
      </section>

      <section id="swap" className="scroll-mt-28" data-testid="evidence-swap">
        <h2 className="section-title">Swap path</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">Sentinel v2 on X Layer testnet: the deployment check, the reference account and the public receipts behind Trade.</p>
        <div className="mt-5">
          <EvidenceSwap />
        </div>
      </section>

      <section>
        <MainnetPilotAvailability />
      </section>

      <section id="limits" className="scroll-mt-28" data-testid="evidence-limits">
        <h2 className="section-title">Limits</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">Testnet only, and what that means.</p>
        <Disclosures className="mt-4" />
        <div className="mt-8 grid gap-x-12 gap-y-10 lg:grid-cols-2">
          <LimitList
            title="What works today"
            tone="done"
            items={[
              ...(live ? ["X Layer testnet (chain 1952): lending markets, Sentinel accounts, policies, operator grants and the emergency stop, from your own wallet.", "Creating a lending market with its own policy circuit in Studio."] : []),
              ...(debt?.canSign ? ["Adopting the debt-protection strategy: you review the exact transactions and sign them yourself."] : []),
              ...(swap?.canSign ? ["Adopting the restricted agent swap on a Sentinel v2 account, through a mock swap venue."] : []),
              ...(connectVerified() ? ["Your own agent over MCP, executing one granted operation. Recorded on testnet."] : []),
              ...(!live ? ["This build shows labelled example data: it is not reading a deployment, and it sends nothing."] : []),
            ]}
          />
          <LimitList
            title="Limits you should know"
            tone="pending"
            items={[
              "Test tokens with no value, a mock price feed and a mock swap venue. No real exchange is connected on testnet.",
              "On testnet, policy circuits run on a development reference processor, not on TapeOut.",
              "Adopting a strategy authorises an operator you choose. Peridot runs no service on testnet that acts for you, so nothing happens until your operator acts.",
              `${swap?.canSign ? "Sentinel v2 swaps go through a mock venue only." : "Sentinel v2 (swaps) can be read in this app but not signed from it."} ${VAULT_UI_ON ? "A vault account deposits into a mock vault that pays no yield." : "Vaults are not available."} Liquidity positions and a hosted AI are not available.`,
              "Not audited. No mainnet deployment holds funds. Automation is not a guarantee: prices, liquidity and the network can prevent an action in time.",
            ]}
          />
        </div>
      </section>
    </div>
  );
}

function LimitList({ title, items, tone }: { title: string; items: string[]; tone: "done" | "pending" }) {
  return (
    <div>
      <h3 className="text-[0.9375rem] font-semibold tracking-tight">{title}</h3>
      <ul className={`mt-3 ${ROWS} text-sm`}>
        {items.map((item) => (
          <li key={item} className="flex gap-3 py-3">
            <span className={`mt-2 size-1.5 shrink-0 rounded-full ${tone === "done" ? "bg-success" : "bg-line-strong"}`} aria-hidden="true" />
            <span className={tone === "done" ? "" : "text-muted"}>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type StatusTone = "done" | "simulated" | "pending" | "none";

/** Derived from the evidence files and the deployment manifest, so this section cannot drift from reality. */
function StatusList() {
  const sample = EVIDENCE.publicSample;
  const fork = EVIDENCE.forkSettlement;
  const deployed = RUNTIME.manifest.state === "deployed" && TARGET_KIND === "testnet";
  const testnetRepay = EVIDENCE.testnetAutoRepay;
  const testnetRepayUrl = testnetRepay.status === "ok" ? explorerTxUrl(testnetRepay.value.chainId, testnetRepay.value.hash) : null;
  const connectTxUrl = CONNECT.transcript.status === "ok" ? explorerTxUrl(CONNECT.transcript.value.chainId, CONNECT.transcript.value.step5.hash) : null;
  const mainnetSummary = mainnetStatusSummary(TAPEOUT, OKX_SWITCHES);
  const publishedCircuits = mainnetSummary.publishedCircuits;
  const rows: Array<{ tone: StatusTone; label: string; title: string; body: React.ReactNode }> = [
    ...(mainnetSummary.okxAvailableNames.length > 0 || mainnetSummary.okxQuoteAvailable
      ? [
          {
            tone: "done" as const,
            label: "Public mainnet · read-only",
            title: "OKX Onchain OS mainnet portfolio and quote reads",
            body: (
              <>
                Live read-only mainnet wallet portfolio reads for {mainnetSummary.okxAvailableNames.join(", ")} (cross-checked against independent RPC reads) and indicative 1 WOKB → USDC quote on X Layer mainnet (chain 196).{" "}
                {mainnetSummary.okxUnavailableNames.length > 0 ? `${mainnetSummary.okxUnavailableNames.join(", ")} is explicitly unavailable and disabled. ` : ""}
                <Link href="/portfolio?env=mainnet" className="font-medium text-fg underline underline-offset-4">
                  Open Mainnet Portfolio
                </Link>
              </>
            ),
          },
        ]
      : []),
    sample.status === "ok"
      ? {
          tone: "done",
          label: "Public, read-only",
          title: "An existing TapeOut circuit evaluated on X Layer mainnet",
          body: (
            <>
              Processor <Mono>{shortAddress(sample.value.processor)}</Mono>, circuit {sample.value.circuitId}, block {Number(sample.value.block).toLocaleString("en-US")}. {sample.value.vectors.filter((vector) => vector.matches).length} of {sample.value.vectors.length} test inputs matched the reference model. This is not a Peridot circuit.
            </>
          ),
        }
      : { tone: "pending", label: "Not recorded", title: "Public TapeOut circuit evaluation", body: "No read-only mainnet evidence is bundled with this build." },
    fork.status === "ok"
      ? {
          tone: "simulated",
          label: "Fork simulation",
          title: "Peridot policies enforced by the real processor code",
          body: "On a local fork of X Layer mainnet, a market policy and an account policy were fabricated and enforced on a borrow, including one rejection by each. These are not public transactions.",
        }
      : { tone: "pending", label: "Not recorded", title: "Peridot policies on the real processor code", body: "No fork evidence is bundled with this build." },
    deployed
      ? {
          tone: "done",
          label: "Testnet",
          title: "Contracts deployed on X Layer testnet",
          body: (
            <>
              Chain 1952, test profile with mock tokens and a mock price feed. Policies are evaluated by a development reference processor, not by TapeOut.
              {testnetRepay.status === "ok" && testnetRepayUrl ? (
                <>
                  {" "}
                  A separate repay-only operator has executed one automated repayment there:{" "}
                  <a href={testnetRepayUrl} target="_blank" rel="noreferrer" className="font-medium text-fg underline underline-offset-4">
                    transaction {shortHash(testnetRepay.value.hash)}
                  </a>
                  .
                </>
              ) : null}
            </>
          ),
        }
      : { tone: "pending", label: "Not deployed", title: "X Layer testnet deployment", body: "No Peridot contract is deployed on chain 1952 yet. The app shows clearly labelled example data and keeps writes disabled." },
    // Sentinel Connect: listed only while the build holds the recorded public testnet run.
    ...(connectVerified() && CONNECT.transcript.status === "ok" && connectTxUrl
      ? [
          {
            tone: "done" as const,
            label: CONNECT_STATUS_LABEL,
            title: "Sentinel Connect: an external agent executed one restricted operation",
            body: (
              <>
                A scripted MCP client, in its own process, read the account, simulated, and repaid debt under a repay-only grant:{" "}
                <a href={connectTxUrl} target="_blank" rel="noreferrer" className="font-medium text-fg underline underline-offset-4">
                  transaction {shortHash(CONNECT.transcript.value.step5.hash)}
                </a>
                . Its attempt to borrow was refused by the account contract in a simulation. Agent-directed: it acts when called, and watches nothing on its own.{" "}
                <Link href="/connect" className="font-medium text-fg underline underline-offset-4">
                  How it works
                </Link>
              </>
            ),
          },
        ]
      : []),
    // Sentinel v2: listed only with the public manifest and the recorded operator swap.
    ...(TARGET_KIND === "testnet" && EXPANSION.manifest.status === "ok" && EXPANSION.demo.status === "ok" && EXPANSION.demo.value.operatorSwap
      ? [
          {
            tone: "done" as const,
            label: "Testnet · mock venue",
            title: "Sentinel v2: an operator swapped inside a typed, budgeted grant",
            body: (
              <>
                {V2_SWAP_LABEL}. On testnet a 101 bps swap was mined and reverted by the execution policy, and a 100 bps swap by the operator settled to the account.{" "}
                <Link href="/evidence#swap" className="font-medium text-fg underline underline-offset-4">
                  See the receipts
                </Link>
              </>
            ),
          },
        ]
      : []),
    {
      tone: publishedCircuits > 0 ? ("done" as const) : ("pending" as const),
      label: publishedCircuits > 0 ? "Public mainnet" : "Not yet published",
      title: "Peridot's own circuits on the TapeOut processor",
      body:
        publishedCircuits > 0 ? (
          <>
            {publishedCircuits} of {mainnetSummary.totalCircuits} Peridot policy circuits are published on X Layer mainnet and can be evaluated read-only from the{" "}
            <Link href="/circuits?env=mainnet" className="font-medium text-fg underline underline-offset-4">
              Circuits page
            </Link>
            :{" "}
            {mainnetSummary.circuits
              .filter((circuit) => circuit.state === "published" && circuit.txUrl && circuit.id)
              .map((circuit, index) => (
                <span key={circuit.name}>
                  {index > 0 ? " · " : ""}
                  <a href={circuit.txUrl!} target="_blank" rel="noreferrer" className="font-medium text-fg underline underline-offset-4">
                    {circuit.name} (#{circuit.id})
                  </a>
                </span>
              ))}
            . That is native evaluation evidence, not enforcement on mainnet accounts.
          </>
        ) : (
          "Peridot's three policy circuits have been rehearsed on a mainnet fork and are awaiting public fabrication IDs in packages/chain-config/expansion/tapeout-196.json. The Circuits page verifies and evaluates each one natively, wallet-free, once published."
        ),
    },
    {
      tone: "simulated",
      label: "Restricted pilot",
      title: "Mainnet pilot scope and user funds",
      body: "The X Layer Mainnet (196) Sentinel swap pilot is closed and funded by the founder only. Third-party deposits are not invited, no public mainnet lending or strategy contract holds user funds, and unverified mainnet writes remain disabled. Nothing here has been audited.",
    },
  ];
  const dot: Record<StatusTone, DotTone> = { done: "success", simulated: "warning", pending: "neutral", none: "neutral" };
  // Each claim is one quiet row: the claim and what kind of evidence it is. What is behind it unfolds under the row.
  return (
    <div className={`mt-4 ${ROWS}`}>
      {rows.map((row) => (
        <Fold key={row.title} title={row.title} right={<StatusDot tone={dot[row.tone]}>{row.label}</StatusDot>}>
          <p className="max-w-3xl">{row.body}</p>
        </Fold>
      ))}
    </div>
  );
}
