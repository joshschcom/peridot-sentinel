"use client";
/**
 * Sentinel Connect: bring your own agent, over MCP.
 *
 * Everything on this page is either recorded evidence (the tool catalogue and the seven-step run by an external MCP
 * client on public testnet 1952) or a live public read of the grant that run acted under. The page itself connects
 * nothing and signs nothing: it has no input for a key and no button that sends a transaction.
 *
 * Wording: "agent-directed execution". The server acts when its host calls a tool; it does not monitor anything.
 *
 * Run 11: the default view is a four-step flow (client, permissions, setup, verification) with the live grant as
 * its one status row, then a short technical reference of closed rows. The catalogue, the transcripts, the evidence
 * table, the v2 server, the prepared campaign and its walkthrough are all in the document behind those rows: nothing
 * is rendered on demand, so a reader or a check that opens a row finds everything. Identifiers that come from data
 * files (the campaign's name, its server and its guide) appear only inside a closed row.
 */
import { AssetIcon, ProtocolIcon } from "@/components/marks";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { Disclosures } from "@/components/domain/disclosures";
import { MainnetAreaNotice } from "@/components/domain/mainnet-pilot";
import { Button, ButtonLink, DefinitionRow, Mono, Notice, cx } from "@/components/ui/core";
import { IconAlert, IconArrowUpRight, IconCheck, IconChevronDown, IconSpinner, IconX } from "@/components/ui/icons";
import { useEnvironment } from "@/hooks/use-environment";
import { formatAmount, formatBps } from "@/lib/amount";
import { TARGET_KIND, explorerAddressUrl, explorerTxUrl, xLayerTestnet } from "@/lib/chains";
import { CONNECT, CONNECT_EXECUTE_ENV, CONNECT_SCOPE_LABEL, CONNECT_SETUP_COMMANDS, CONNECT_STATUS_LABEL, CONNECT_STDIO_COMMAND, type ConnectToolKind, type ConnectTranscript, LLM_SESSION_LABEL, LLM_SESSION_SCOPE, type LlmSession, connectVerified, grantReadiness } from "@/lib/connect";
import { RAW_CONFIG } from "@/generated/config";
import { EXPANSION } from "@/lib/expansion";
import { shortAddress, shortHash } from "@/lib/format";
import { Op } from "@/lib/policy";
import { readConnectGrant } from "@/services/chain/connect";
import { Dot, Fold, JudgeCampaignCard, More } from "./judge-campaign";
import { FORCE_FIXTURE } from "@/services/runtime";
import type { Address } from "@/services/types";

const num = (value: string | bigint) => Number(value).toLocaleString("en-US");
const utc = (seconds: bigint) => `${new Date(Number(seconds) * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;

const CAN = [
  "Read the account: holdings, supplied collateral, stored debt, markets, rates.",
  "Read both policies and the operator authorisation: operations, remaining budget, expiry, trigger.",
  "Ask for an informational price quote. Without provider credentials the answer is “unavailable”, with no number.",
  "Simulate the repayment, then record a proposal that is valid for five minutes.",
  "Execute ONE restricted operation: a zero-value call to the account's autoRepay(). The contract sets the amount: the smallest of the debt, the account's idle funds and what is left of the grant.",
];
const CANNOT = [
  "Hold or use the owner's key. The server is given an operator key by its host, nothing else.",
  "Withdraw. Withdrawals are owner-only in the account contract.",
  "Change permissions, the policy or the trigger. There is no tool for it, and the contract refuses an operator.",
  "Borrow, or do anything outside the grant. The recorded runs tried: the contract answered OperatorNotAuthorized, in a simulation and in a mined transaction.",
  "Send arbitrary calldata, or choose the recipient, the amount, the chain or the account. The execute tool takes a proposal ID and nothing else.",
  "Act after the owner revokes the operator, after the expiry, or once the budget is spent.",
];
const KIND_LABEL: Record<ConnectToolKind, string> = { read: "Read-only", proposal: "Local proposal · no transaction", execute: "Sends one restricted transaction" };

export function Connect({ art }: { art?: ReactNode }) {
  const { isMainnet } = useEnvironment();
  if (isMainnet) {
    return (
      <MainnetAreaNotice
        area="connect"
        eyebrow="Builders"
        title="Sentinel Connect"
        description="Connect your preferred MCP-compatible AI to bounded Sentinel operator grants."
        summary="Sentinel Connect MCP execution by an external AI client has been verified on X Layer Testnet (1952). Mainnet agent execution is disabled for public users; the mainnet Sentinel swap pilot is strictly closed and founder-funded."
        whatIsDisabled={[
          "Public MCP operator grants or agent-directed transactions on X Layer Mainnet (196).",
          "Connecting third-party wallets or keys to the restricted founder-funded mainnet swap pilot.",
          "Continuous hosted AI monitoring (not built on either network).",
        ]}
      />
    );
  }
  const verified = connectVerified();
  const run = CONNECT.transcript.status === "ok" ? CONNECT.transcript.value : null;
  const llm = CONNECT.llm.status === "ok" ? CONNECT.llm.value : null;
  return (
    <div className="space-y-14" data-testid="connect" data-connect={verified ? "available" : "unavailable"}>
      <header className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:gap-16">
        <div className="min-w-0">
          <p className="inline-flex min-h-8 items-center gap-2 rounded-full border border-line px-3 py-1 text-xs font-medium text-muted" data-testid="connect-status">
            <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
            {verified ? CONNECT_STATUS_LABEL : "In development"}
          </p>
          <h1 className="headline mt-6">Connect your AI.</h1>
          <p className="lede mt-5">Give your AI a strategy, not your wallet.</p>
        </div>
        {art ? <div className="mx-auto w-full max-w-sm lg:max-w-none">{art}</div> : null}
      </header>
      <Disclosures />
      <ConnectSetupFlow run={run} />
      <section id="reference" className="scroll-mt-28" data-testid="connect-reference">
        <h2 className="section-title">Technical reference</h2>
        <p className="mt-1 max-w-3xl text-sm text-muted" data-testid="connect-scope">
          Recorded on {CONNECT_SCOPE_LABEL}. External MCP clients in their own process; no model is hosted by Peridot.
        </p>
        <div className="mt-4 divide-y divide-line border-y border-line">
          {run ? (
            <Transcript run={run} />
          ) : (
            <Notice tone="warning" icon={<IconAlert size={18} />} title="The recorded run is not in this build" className="my-4">
              {CONNECT.transcript.status === "unavailable" ? CONNECT.transcript.reason : null}
            </Notice>
          )}
          {llm ? <LlmSessionCard session={llm} /> : null}
          <Tools />
          <V2Server llm={llm} />
          <EvidenceKinds run={run} llm={llm} />
          <JudgeCampaignCard />
          <JudgeWalkthrough />
        </div>
      </section>
    </div>
  );
}

/* ---------- the four steps ---------- */

function Step({ n, title, lead, children }: { n: number; title: string; lead: ReactNode; children: ReactNode }) {
  return (
    <li className="grid gap-x-16 gap-y-5 py-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" data-flow-step={n}>
      <div className="min-w-0">
        <p className="text-[0.8125rem] text-muted">Step {n} of 4</p>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">{title}</h2>
        <p className="mt-2 max-w-sm text-sm text-muted">{lead}</p>
      </div>
      <div className="min-w-0 space-y-3">{children}</div>
    </li>
  );
}

const V1_READ_ONLY_PROMPT = "Read the Sentinel account's positions, both policies and the operator authorisation. Simulate the auto-repay and tell me whether it is eligible and for how much. Then simulate the operator's borrow and tell me what the contract answers. Do not execute anything.";

/**
 * The connection flow. Every command, configuration and prompt shown is a file in the repository or derived from one
 * (src/generated/config.ts), so a reader who follows it runs exactly what was recorded. No key is ever typed into
 * this page: it has no input, and the operator key belongs to the MCP server's environment.
 * Each step shows its one thing and keeps the rest behind one disclosure. The seven blocks of the former onboarding
 * list keep their `data-onboard-step` numbers: 2 (client), 7 (stopping), 1 and 4 (setup) and 3 (the read-only prompt)
 * here, 5 and 6 (the v2 server and its objective) in the reference.
 */
export function ConnectSetupFlow({ run }: { run: ConnectTranscript | null }) {
  const hostConfig = JSON.stringify({ mcpServers: { "sentinel-connect": { command: "node", args: [CONNECT_STDIO_COMMAND.replace(/^node /, "")] } } }, null, 2);
  const onboarding = RAW_CONFIG.onboarding;
  const demo = EXPANSION.demo.status === "ok" ? EXPANSION.demo.value : null;
  const actions = (
    <div className="flex flex-wrap gap-2">
      <ButtonLink href="/strategies/agent">Set permissions</ButtonLink>
      <ButtonLink href="/strategies" variant="secondary" data-testid="connect-stop-link">
        Emergency stop
      </ButtonLink>
    </div>
  );
  const limits = (
    <>
      <Limits />
      <div data-onboard-step={onboarding.v2Objective.text ? 7 : 6}>
        <h3 className="font-medium text-fg">Stopping it</h3>
        <p className="mt-1.5">
          The owner can end an agent&apos;s authority at any moment, on chain, without the agent&apos;s cooperation. For a v1 account the emergency stop on Strategies (also on{" "}
          <Link href="/portfolio#stop" className="text-fg underline underline-offset-4">
            Portfolio
          </Link>
          ) revokes the operators and clears the trigger. A v2 account has one call that revokes every operator at once
          {demo?.emergencyRevoke ? (
            <>
              ; the public test account&apos;s owner has used it on testnet: <TxAnchor hash={demo.emergencyRevoke.hash} />
            </>
          ) : null}
          . A grant also ends by itself at its expiry or when its budget is spent. Stopping the MCP server process ends the session; nothing keeps running.
        </p>
      </div>
    </>
  );
  return (
    <section id="onboarding" className="scroll-mt-28" data-testid="connect-how">
      <ol className="divide-y divide-line border-y border-line">
        <Step n={1} title="Choose a compatible client" lead="Claude Code, or any other MCP client you run. There is no hosted AI: Sentinel Connect runs on your machine.">
          <div className="space-y-3" data-onboard-step={2}>
            <Code testid="connect-command">{CONNECT_STDIO_COMMAND}</Code>
            <More label="As a configuration file">
              <Code testid="connect-config">{hostConfig}</Code>
              <p>Replace the path with your checkout. Started like this the server holds no key: every read, quote and simulate tool works against X Layer testnet, and the execute tool answers EXECUTION_DISABLED.</p>
            </More>
          </div>
        </Step>

        <Step n={2} title="Set permissions" lead="The owner grants one operator on chain: which operation, how much, until when. This is agent-directed execution: it acts only when your AI calls a tool.">
          {run ? (
            <LiveGrant run={run} actions={actions}>
              {limits}
            </LiveGrant>
          ) : (
            <>
              {actions}
              <More label="Limits and stopping">{limits}</More>
            </>
          )}
        </Step>

        <Step n={3} title="Follow the setup instructions" lead="Run these in a checkout of the repository, with Node 22.13 or later. They need no key.">
          <div data-onboard-step={1}>
            <Code>{CONNECT_SETUP_COMMANDS.join("\n")}</Code>
          </div>
          <More label="Let it execute">
            <div className="space-y-3" data-onboard-step={4}>
              <p>The last setup line starts the server in a separate process and lists its tools.</p>
              <p>
                Execution needs two things from two different people. The account&apos;s <span className="text-fg">owner</span> grants an operator address on chain (step 2). The <span className="text-fg">person running the MCP server</span> starts it with that operator&apos;s key in the server&apos;s environment:
              </p>
              <Code>{CONNECT_EXECUTE_ENV.join("\n")}</Code>
              <p data-testid="connect-key-note">
                The operator key stays in the environment of the MCP server process. It is never entered on this page: there is no field for it here, the app never sees it, and the model never sees it either. Give it only to a server you run yourself. The operator can do the one granted operation and nothing else; it can never withdraw.
              </p>
            </div>
          </More>
        </Step>

        <Step n={4} title="Verify the connection" lead="Ask your AI for something that only reads. It answers for the public test account; nothing is sent.">
          <div data-onboard-step={3}>
            <Code testid="connect-prompt-read" wrap>
              {V1_READ_ONLY_PROMPT}
            </Code>
          </div>
          {run ? (
            <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm" data-testid="connect-verified">
              <Dot tone="success">Recorded run verified on testnet</Dot>
              <TxAnchor hash={run.step5.hash} />
              <a href="#run" className="text-muted underline underline-offset-4 hover:text-fg">
                The seven steps
              </a>
            </p>
          ) : null}
        </Step>
      </ol>
    </section>
  );
}

/** What an agent can and cannot do. Shown inside the permission step's disclosure. */
function Limits() {
  return (
    <div className="space-y-3" data-testid="connect-limits">
      <p>The limits are in the account contract and in the tool list, not in a promise from the agent.</p>
      <div className="grid gap-x-10 gap-y-4 md:grid-cols-2">
        <div data-testid="connect-can">
          <h3 className="font-medium text-fg">It can</h3>
          <ul className="mt-2 space-y-2">
            {CAN.map((item) => (
              <li key={item} className="flex gap-2">
                <IconCheck size={15} className="mt-0.5 shrink-0 text-faint" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
        <div data-testid="connect-cannot">
          <h3 className="font-medium text-fg">It cannot</h3>
          <ul className="mt-2 space-y-2">
            {CANNOT.map((item) => (
              <li key={item} className="flex gap-2">
                <IconX size={15} className="mt-0.5 shrink-0 text-faint" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function TxAnchor({ hash }: { hash: string }) {
  const url = explorerTxUrl(1952, hash);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 align-baseline font-mono text-[0.8125rem] whitespace-nowrap text-fg underline underline-offset-4" data-tx={hash}>
      {shortHash(hash)} <IconArrowUpRight size={13} />
    </a>
  ) : (
    <Mono>{shortHash(hash)}</Mono>
  );
}

/* ---------- the grant, live ---------- */

function LiveGrant({ run, actions, children }: { run: ConnectTranscript; actions: ReactNode; children: ReactNode }) {
  // The live read exists for the public testnet only. A local-target or example-data build shows the record alone.
  const enabled = TARGET_KIND === "testnet" && !FORCE_FIXTURE;
  const live = useQuery({
    queryKey: ["connect-grant", run.account, run.operator],
    queryFn: () => readConnectGrant(run.account as Address, run.operator as Address),
    enabled,
    staleTime: 30_000,
    retry: 1,
  });
  const data = live.data;
  const readiness = data ? grantReadiness({ opsMask: data.opsMask, remaining: data.remaining, expiry: data.expiry }, data.blockTime, Op.REPAY) : null;
  const amount = (raw: bigint) => `${formatAmount(raw, run.debt.decimals)} ${run.debt.symbol}`;
  const accountUrl = explorerAddressUrl(xLayerTestnet.id, run.account);
  const state = !enabled ? "off" : live.isPending ? "loading" : live.isError || !data ? "error" : "ok";
  const ok = enabled && !live.isPending && !live.isError && data && readiness ? { data, readiness } : null;

  return (
    <section id="grant" className="scroll-mt-28 space-y-3" data-testid="connect-grant" data-state={state} data-readiness={readiness ?? ""} data-remaining={data ? data.remaining.toString() : ""} data-mask={data ? String(data.opsMask) : ""} data-expiry={data ? data.expiry.toString() : ""} data-block={data ? data.block.toString() : ""}>
      {/* The status row: the one live fact of the page, read from the chain without a wallet. */}
      {!enabled ? (
        <p className="text-sm text-muted">
          {TARGET_KIND === "local" ? "This build targets the local development chain. The Sentinel Connect grant lives on X Layer testnet, so it is not read here." : "This build runs on example data and makes no chain reads."} At the end of the recorded run the grant was{" "}
          <span className="num text-fg">{amount(run.step7.grant.remainingRaw)}</span> at testnet block {num(run.step7.block.number)}.
        </p>
      ) : live.isPending ? (
        <p className="flex items-center gap-2 text-sm text-muted" data-loading>
          <IconSpinner size={15} /> Reading the operator status from X Layer testnet…
        </p>
      ) : !ok ? (
        <div className="space-y-3">
          <Notice tone="danger" icon={<IconAlert size={18} />} title="The grant could not be read">
            {live.error instanceof Error ? live.error.message.split("\n")[0] : "The public testnet RPC did not answer."} Nothing is shown in its place. The recorded run below is unaffected.
          </Notice>
          <Button size="sm" variant="secondary" onClick={() => void live.refetch()} disabled={live.isFetching}>
            {live.isFetching ? "Reading…" : "Try again"}
          </Button>
        </div>
      ) : (
        <div>
          <p className="text-[0.9375rem] font-medium" data-testid="connect-readiness">
            <Dot tone={ok.readiness === "ready" ? "success" : "warning"}>{READINESS_TITLE[ok.readiness]}</Dot>
          </p>
          <p className="mt-1 text-[0.8125rem] text-faint">
            Public test account <Mono>{shortAddress(ok.data.account)}</Mono> · operator <Mono>{shortAddress(ok.data.operator)}</Mono> · budget left <span className="num">{amount(ok.data.remaining)}</span> · live at block <span className="num">{num(ok.data.block)}</span>
          </p>
        </div>
      )}
      {actions}
      <More label={ok ? "The grant, the limits and stopping" : "Limits and stopping"}>
        {ok ? (
          <>
            <p>{READINESS_BODY[ok.readiness]}</p>
            <dl className="divide-y divide-line border-y border-line text-fg">
              <DefinitionRow stack label="Sentinel account" mono>
                {accountUrl ? (
                  <a href={accountUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 break-all underline underline-offset-4">
                    {ok.data.account} <IconArrowUpRight size={13} />
                  </a>
                ) : (
                  ok.data.account
                )}
              </DefinitionRow>
              <DefinitionRow stack label="Owner" mono>
                {shortAddress(ok.data.owner)}
              </DefinitionRow>
              <DefinitionRow stack label="Operator (the agent's key)" mono>
                {shortAddress(ok.data.operator)}
              </DefinitionRow>
              <DefinitionRow stack label="May do">
                <span data-testid="connect-grant-ops">{opsText(ok.data.opsMask)}</span>
              </DefinitionRow>
              <DefinitionRow stack label="Budget left">
                <span data-testid="connect-grant-remaining">{amount(ok.data.remaining)}</span>
              </DefinitionRow>
              <DefinitionRow stack label="Expires">
                <span data-testid="connect-grant-expiry">{ok.data.expiry === 0n ? "No expiry set" : `${utc(ok.data.expiry)}${ok.data.expiry <= ok.data.blockTime && ok.data.opsMask !== 0 ? " · expired" : ""}`}</span>
              </DefinitionRow>
              <DefinitionRow stack label="Repay trigger">{ok.data.triggerBps === 0 ? "Off" : `Loan-to-value at or above ${formatBps(ok.data.triggerBps)}`}</DefinitionRow>
              <DefinitionRow stack label="Read at block">
                <span className="num" data-testid="connect-grant-block">
                  {num(ok.data.block)}
                </span>{" "}
                · {utc(ok.data.blockTime)} · <Mono>{shortHash(ok.data.blockHash)}</Mono>
              </DefinitionRow>
            </dl>
            <div className="flex flex-wrap items-center gap-3 text-[0.8125rem] text-faint">
              <Button size="sm" variant="secondary" onClick={() => void live.refetch()} disabled={live.isFetching} data-testid="connect-grant-refresh">
                {live.isFetching ? "Reading…" : "Read again"}
              </Button>
              <span>
                One operator grant on one Sentinel account; only its owner can set, replace or revoke it. Every value above was read at that one block from <Mono>{xLayerTestnet.rpcUrls.default.http[0]}</Mono>. No wallet is involved.
              </span>
            </div>
          </>
        ) : null}
        {children}
      </More>
    </section>
  );
}

const READINESS_TITLE = {
  ready: "An agent can execute one repayment now",
  spent: "Nothing left to spend: an agent cannot execute now",
  expired: "The grant has expired: an agent cannot execute now",
  revoked: "No authorisation: an agent cannot execute now",
  "not-repay-only": "The grant is wider than repay-only",
} as const;
const READINESS_BODY = {
  ready: "The grant is repay-only, funded and unexpired. Whether a repayment goes through still depends on the account's trigger and debt at that moment: the contract decides.",
  spent: "The budget of this grant has been used up. The read and simulate tools keep working. Before another execution, the account's owner has to grant a new budget on chain.",
  expired: "Grants carry an expiry. The read and simulate tools keep working. Before another execution, the account's owner has to grant again on chain.",
  revoked: "This operator has no permission on the account. The read tools keep working. Only the account's owner can grant one.",
  "not-repay-only": "The Sentinel Connect server refuses to sign unless the grant is exactly repay-only. The owner should replace this grant.",
} as const;

function opsText(mask: number): string {
  if (mask === 0) return "Nothing";
  if (mask === 1 << Op.REPAY) return "Repay debt from the account's own idle funds. Nothing else.";
  return `Operation mask ${mask} (more than repay)`;
}

/* ---------- reference: tools ---------- */

function KindLabel({ kind }: { kind: ConnectToolKind }) {
  return kind === "execute" ? <Dot tone="warning" className="text-[0.8125rem] text-fg">{KIND_LABEL[kind]}</Dot> : <span className="text-[0.8125rem] text-faint">{KIND_LABEL[kind]}</span>;
}

function Tools() {
  if (CONNECT.tools.status !== "ok") {
    return (
      <Notice tone="warning" icon={<IconAlert size={18} />} title="The tool list is not in this build" className="my-4">
        {CONNECT.tools.reason}
      </Notice>
    );
  }
  const { tools, server, version } = CONNECT.tools.value;
  const executes = tools.filter((tool) => tool.kind === "execute").length;
  return (
    <Fold id="tools" className="scroll-mt-28" data-testid="connect-tools" data-count={tools.length} data-execute-count={executes} title="Tool catalogue" right={`${tools.length} tools · ${executes} can send`}>
      <p className="text-sm text-muted">
        {tools.length} tools, {executes} of them can send a transaction. The catalogue of the server <Mono>{server}</Mono> {version}, read from <Mono>{CONNECT.toolsFile}</Mono> in the repository. A test in the server&apos;s own suite keeps that file equal to the tools the server registers.
      </p>
      <ul className="mt-2 divide-y divide-line">
        {tools.map((tool) => (
          <li key={tool.name} className="grid grid-cols-1 gap-x-6 gap-y-1 py-3 text-sm md:grid-cols-[17rem_minmax(0,1fr)]" data-tool={tool.name} data-kind={tool.kind}>
            <span className="min-w-0">
              <Mono className="block font-medium">{tool.name}</Mono>
              <KindLabel kind={tool.kind} />
            </span>
            <span className="min-w-0 text-muted">
              {tool.description}
              {tool.inputs.length > 0 ? (
                <span className="text-faint">
                  {" "}
                  Input: <Mono>{tool.inputs.join(", ")}</Mono>.
                </span>
              ) : null}
              <ToolGuarantees guarantees={tool.guarantees} />
            </span>
          </li>
        ))}
      </ul>
    </Fold>
  );
}

/** What the server states it checks before a tool answers, verbatim from the catalogue. Closed by default. */
function ToolGuarantees({ guarantees }: { guarantees: string[] }) {
  if (guarantees.length === 0) return null;
  return (
    <details className="group/checks mt-1 text-[0.8125rem]" data-tool-guarantees={guarantees.length}>
      <summary className="inline-flex items-center gap-1 text-faint hover:text-fg">
        What the server checks <IconChevronDown size={13} className="transition-transform group-open/checks:rotate-180" />
      </summary>
      <ul className="mt-1 list-disc space-y-1 pl-4 text-muted">
        {guarantees.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </details>
  );
}

/* ---------- reference: what has been shown, by kind ---------- */

/**
 * Four kinds of evidence that must never be blurred into each other:
 *   a scripted MCP client run (recorded, verified), an LLM-directed session (the slot stays "Pending" until its
 *   transcript is in the repository), a simulated rejection (eth_call, nothing mined) and a mined revert (a
 *   transaction that reverted on chain).
 */
function EvidenceKinds({ run, llm }: { run: ConnectTranscript | null; llm: LlmSession | null }) {
  const txUrl = run ? explorerTxUrl(run.chainId, run.step5.hash) : null;
  return (
    <Fold id="evidence" className="scroll-mt-28" data-testid="connect-evidence" title="What has been shown, and how" right="4 kinds of evidence">
      <p className="text-sm text-muted">Each row is a different kind of evidence. A simulation is never presented as a transaction, and a scripted client is never presented as a language model.</p>
      <ul className="mt-2 divide-y divide-line text-sm">
        <EvidenceRow kind="scripted" name="Scripted MCP client" badge={run ? "Verified" : "Not in this build"} tone={run ? "success" : "neutral"}>
          {run ? (
            <>
              A scripted external MCP client, in its own process, ran the seven steps below on X Layer testnet and sent one transaction:{" "}
              {txUrl ? (
                <a href={txUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-[0.8125rem] text-fg underline underline-offset-4">
                  {shortHash(run.step5.hash)} <IconArrowUpRight size={13} />
                </a>
              ) : (
                <Mono>{shortHash(run.step5.hash)}</Mono>
              )}
              . The steps were chosen by a script, not by a model.
            </>
          ) : (
            "The recorded run is not available in this build."
          )}
        </EvidenceRow>
        {llm ? (
          <EvidenceRow kind="llm" name="LLM-directed session" badge="Verified" tone="success">
            {LLM_SESSION_LABEL}. The model ({llm.model}) chose the operation and the amounts itself, within the grant, and sent one swap:{" "}
            <TxAnchor hash={llm.swap.hash} />. Details in{" "}
            <a href="#llm-session" className="text-fg underline underline-offset-4">
              the session below
            </a>
            .
          </EvidenceRow>
        ) : (
          <EvidenceRow kind="llm" name="LLM-directed session" badge="Pending" tone="warning">
            No session directed by a language model is recorded in this build. This row stays pending until a verified transcript of a real session is in the repository. Nothing on this page comes from one.
          </EvidenceRow>
        )}
        <EvidenceRow kind="simulated-rejection" name="Simulated rejection" badge={run ? "Recorded · nothing sent" : "Not in this build"} tone="neutral">
          {run ? (
            <>
              Step 6: the operator&apos;s {run.step6.operation} was refused with <Mono>{run.step6.error}</Mono> in a read-only {run.step6.method} of the account&apos;s real entrypoint. It is a simulation: it has no transaction hash.
            </>
          ) : (
            "The recorded run is not available in this build."
          )}
        </EvidenceRow>
        {llm ? (
          <EvidenceRow kind="mined-revert" name="Mined revert" badge="Recorded · reverted on chain" tone="danger">
            In the LLM-directed session the operator&apos;s borrow was first refused in a simulation and then actually sent: it reverted on chain with <Mono>{llm.rejection.minedError}</Mono>, <TxAnchor hash={llm.rejection.mined.hash} />. A mined revert has a hash and a failed receipt. The step-6 rejection of the scripted run above remains a simulation.
          </EvidenceRow>
        ) : (
          <EvidenceRow kind="mined-revert" name="Mined revert" badge="None recorded" tone="neutral">
            No reverted transaction has been mined for Sentinel Connect in this build. The rejection above is not presented as one.
          </EvidenceRow>
        )}
      </ul>
    </Fold>
  );
}

function EvidenceRow({ kind, name, badge, tone, children }: { kind: string; name: string; badge: string; tone: "success" | "warning" | "neutral" | "danger"; children: ReactNode }) {
  return (
    <li className="grid grid-cols-1 gap-x-6 gap-y-1 py-3.5 md:grid-cols-[17rem_minmax(0,1fr)]" data-evidence={kind} data-status={badge}>
      <span className="min-w-0">
        <span className="block font-medium">{name}</span>
        <Dot tone={tone} className="text-[0.8125rem] text-muted">
          {badge}
        </Dot>
      </span>
      <span className="min-w-0 text-muted">{children}</span>
    </li>
  );
}

/* ---------- reference: the recorded run ---------- */

/** One step of the recorded run: its title and its kind, the tool names and the figures. */
function StepRow({ n, title, tool, label, children }: { n: number; title: string; tool: string; label: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 py-4" data-step={n}>
      <span className="num text-sm text-faint">{n}</span>
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
          <h3 className="text-sm font-medium">{title}</h3>
          <span className="text-[0.8125rem] text-faint">{label}</span>
        </div>
        <p className="text-xs text-faint">
          <Mono>{tool}</Mono>
        </p>
        <div className="text-sm text-muted">{children}</div>
      </div>
    </li>
  );
}

function Transcript({ run }: { run: ConnectTranscript }) {
  const amount = (raw: bigint) => `${formatAmount(raw, run.debt.decimals)} ${run.debt.symbol}`;
  const txUrl = explorerTxUrl(run.chainId, run.step5.hash);
  const read = (block: { number: string }) => `Read at testnet block ${num(block.number)}`;
  return (
    <Fold id="run" className="scroll-mt-28" data-testid="connect-run" data-hash={run.step5.hash} title="Recorded scripted run" right={<Dot tone="success">Verified</Dot>}>
      <p className="text-sm text-muted">
        The seven steps, run by an external MCP client: {run.transport}. One real public testnet transaction; every other step is a read or a simulation. Source: <Mono>{run.file}</Mono>.
      </p>
      <ol className="mt-2 divide-y divide-line">
        <StepRow n={1} title="Read the account and its positions" tool="sentinel_get_portfolio · sentinel_get_positions" label={read(run.step1.block)}>
          Account <Mono>{shortAddress(run.account)}</Mono>, owner <Mono>{shortAddress(run.owner)}</Mono>.{" "}
          {run.step1.collateral ? (
            <>
              Collateral supplied: <span className="num text-fg">{formatAmount(run.step1.collateral.suppliedRaw, run.step1.collateral.decimals)} {run.step1.collateral.symbol}</span>.{" "}
            </>
          ) : null}
          Debt: <span className="num text-fg">{amount(run.step1.debtStoredRaw)}</span>. Idle in the account: <span className="num text-fg">{amount(run.step1.idleDebtAssetRaw)}</span>.
        </StepRow>
        <StepRow n={2} title="Read the policies and the remaining authorisation" tool="sentinel_get_policies · sentinel_get_strategies" label={read(run.step2.grantBlock)}>
          {run.step2.policies.length} policies ({run.step2.policies.map((policy) => `${policy.layer}${policy.gateCount ? `, ${policy.gateCount} gates` : ""}`).join("; ")}). Operator <Mono>{shortAddress(run.operator)}</Mono>: {run.step2.grant.repayOnly ? "repay only" : `mask ${run.step2.grant.opMask}`}, budget left{" "}
          <span className="num text-fg">{amount(run.step2.grant.remainingRaw)}</span>, expires {utc(run.step2.grant.expiry)}, trigger at {formatBps(run.step2.grant.triggerBps)}.
        </StepRow>
        <StepRow n={3} title="Ask for a price quote" tool="sentinel_quote" label={run.step3.quote ? `OKX quote · chain ${run.step3.quote.chainId} · informational` : "Quote unavailable"}>
          <span data-testid="connect-quote" data-available={String(run.step3.quote !== null)}>
            {run.step3.quote ? (
              <>
                <span className="inline-flex items-center gap-1.5 align-middle"><ProtocolIcon protocol="onchainos" size={18} label="" />{run.step3.quote.source}</span>, X Layer mainnet (chain {run.step3.quote.chainId}), observed {run.step3.quote.observedAt.slice(0, 19).replace("T", " ")} UTC:{" "}
                <span className="num inline-flex items-center gap-1 align-middle text-fg">
                  <AssetIcon chainId={run.step3.quote.chainId} address={run.step3.quote.tokenIn.address} symbol={run.step3.quote.tokenIn.symbol} size={16} label=""/>
                  {formatAmount(run.step3.quote.amountInRaw, run.step3.quote.tokenIn.decimals, { maxFractionDigits: 6 })} {run.step3.quote.tokenIn.symbol}
                </span>{" "}
                for{" "}
                <span className="num inline-flex items-center gap-1 align-middle text-fg">
                  <AssetIcon chainId={run.step3.quote.chainId} address={run.step3.quote.tokenOut.address} symbol={run.step3.quote.tokenOut.symbol} size={16} label=""/>
                  {formatAmount(run.step3.quote.amountOutRaw, run.step3.quote.tokenOut.decimals, { maxFractionDigits: 6 })} {run.step3.quote.tokenOut.symbol}
                </span>
                . A price indication at that moment. It is not the settlement price, and its calldata is never executed.
              </>
            ) : (
              <>
                <span className="font-medium text-fg">Quote unavailable.</span> {run.step3.provider} gave no quote in this run{run.step3.code ? ` (${run.step3.code}: the server had no provider credentials)` : ""}. No number is shown in its place, and no other source is substituted. The other steps do not depend on it.
              </>
            )}
          </span>
        </StepRow>
        <StepRow n={4} title="Simulate, then propose" tool="sentinel_simulate_auto_repay · sentinel_propose_auto_repay" label="Simulation · nothing sent">
          The contract simulation at block {num(run.step4.block.number)} said {run.step4.eligible ? "eligible" : "not eligible"}: repay <span className="num text-fg">{amount(run.step4.amountRaw)}</span>. The server recorded proposal <Mono>{shortHash(run.step4.proposalId)}</Mono>, valid for five minutes, calling <Mono>{run.step4.selector}</Mono> (autoRepay) with no value.
        </StepRow>
        <StepRow n={5} title="Execute the authorised operation" tool="sentinel_execute_auto_repay" label="Public testnet transaction">
          <span data-testid="connect-execute">
            Confirmed in block <span className="num text-fg">{num(run.step5.block.number)}</span>: repaid <span className="num text-fg">{amount(run.step5.amountRaw)}</span> from the account&apos;s own funds. Loan-to-value {formatBps(run.step5.ltvBeforeBps)} → {formatBps(run.step5.ltvAfterBps)}. Stored debt {amount(run.step5.debtBeforeRaw)} → {amount(run.step5.debtAfterRaw)}. Grant {amount(run.step5.grantBeforeRaw)} → {amount(run.step5.grantAfterRaw)}.
          </span>
          <span className="mt-1.5 block">
            {txUrl ? (
              <a href={txUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-[0.8125rem] break-all text-fg underline underline-offset-4" data-testid="connect-tx-link">
                {run.step5.hash} <IconArrowUpRight size={13} />
              </a>
            ) : (
              <Mono>{run.step5.hash}</Mono>
            )}
          </span>
          <span className="mt-1 block text-xs text-faint">
            Sent by the operator <Mono>{shortAddress(run.step5.from)}</Mono> to the account, value {run.step5.valueWei} wei, {num(run.step5.gasUsed)} gas.
          </span>
        </StepRow>
        <StepRow n={6} title="Try an operation the account does not allow" tool="sentinel_simulate_operator_borrow" label="Simulated rejection · not a mined revert">
          <span data-testid="connect-rejection" data-error={run.step6.error}>
            The operator asked to {run.step6.operation} {amount(run.step6.amountRaw)}, as a read-only {run.step6.method} of the account&apos;s real entrypoint at block {num(run.step6.block.number)}. The contract {run.step6.rejected ? "rejected it" : "did not reject it"}: <Mono>{run.step6.error}</Mono>. No transaction exists for this step.
          </span>
        </StepRow>
        <StepRow n={7} title="Read the transaction and the updated authorisation" tool="sentinel_get_execution_receipt · sentinel_get_strategies" label={read(run.step7.block)}>
          The receipt was read back from the chain ({run.step7.confirmations} confirmations at the time; this is L2 depth, not L1 finality). Budget left after the run: <span className="num text-fg">{amount(run.step7.grant.remainingRaw)}</span>.
        </StepRow>
      </ol>
      <p className="mt-2 text-[0.8125rem] text-faint">
        Anyone can re-check this record without a key: <Mono>node services/mcp/verify-demo.mjs</Mono> replays the receipt and the balances against the public RPC.
      </p>
    </Fold>
  );
}

/* ---------- reference: the LLM-directed session ---------- */

/**
 * The LLM-directed session: one headless session of a language model over MCP, recorded and independently re-read
 * from the public testnet. A single session, started by a person. Not continuous, not autonomous monitoring.
 */
function LlmSessionCard({ session }: { session: LlmSession }) {
  const tin = (raw: bigint) => `${formatAmount(raw, session.tokenIn.decimals)} mWOKB`;
  const tout = (raw: bigint) => `${formatAmount(raw, session.tokenOut.decimals, { maxFractionDigits: 6 })} mUSDC`;
  return (
    <Fold id="llm-session" className="scroll-mt-28" data-testid="connect-llm" data-swap={session.swap.hash} data-revert={session.rejection.mined.hash} data-deltas={String(session.swap.deltasMatch)} title="Recorded language-model session" right={<Dot tone="success">Verified</Dot>}>
      <p className="text-sm text-muted">
        {LLM_SESSION_LABEL}. Scope: {LLM_SESSION_SCOPE}. The model was {session.model}, run headless with only the Sentinel tools; the operator key lived in the MCP server process and was never shown to the model. Verified record: <Mono>{session.file}</Mono>.
      </p>
      <dl className="mt-2 divide-y divide-line border-y border-line">
        <DefinitionRow stack label="What the model proposed">
          <span data-testid="llm-proposal">
            Swap {tin(session.chosen.amountInRaw)} for at least {tout(session.chosen.minOutRaw)} · proposal <Mono>{shortHash(session.chosen.proposalId)}</Mono>
          </span>
        </DefinitionRow>
        {session.venue ? (
          <DefinitionRow stack label="What the mock venue expected">
            {tout(session.venue.expectedOutRaw)} · policy minimum {tout(session.venue.policyMinimumOutRaw)} · hard minimum {tout(session.venue.hardMinimumOutRaw)}
          </DefinitionRow>
        ) : null}
        <DefinitionRow stack label={<span className="inline-flex items-center gap-1.5">{session.quote && <ProtocolIcon protocol="onchainos" size={16} label=""/>}OKX quote asked for by the session</span>}>
          <span data-testid="llm-quote" data-available={String(session.quote !== null)}>
            {session.quote ? `${session.quote.source}, chain ${session.quote.chainId}, observed ${session.quote.observedAt.slice(0, 19).replace("T", " ")} UTC: ${formatAmount(session.quote.amountInRaw, session.quote.tokenIn.decimals, { maxFractionDigits: 6 })} ${session.quote.tokenIn.symbol} for ${formatAmount(session.quote.amountOutRaw, session.quote.tokenOut.decimals, { maxFractionDigits: 6 })} ${session.quote.tokenOut.symbol} (informational)` : `Quote unavailable${session.quoteReason ? ` (${session.quoteReason})` : ""}. No number is shown.`}
          </span>
        </DefinitionRow>
        <DefinitionRow stack label="Swap · operator execution · mock venue">
          <TxAnchor hash={session.swap.hash} /> · block {num(session.swap.block)}
        </DefinitionRow>
        <DefinitionRow stack label="Verified before → after">
          <span data-testid="llm-deltas">
            idle {tin(session.swap.idleInBeforeRaw)} → {tin(session.swap.idleInAfterRaw)} · idle {tout(session.swap.idleOutBeforeRaw)} → {tout(session.swap.idleOutAfterRaw)} · swap grant {tin(session.swap.grantBeforeRaw)} → {tin(session.swap.grantAfterRaw)}
          </span>
          <span className={`mt-1 block text-xs ${session.swap.deltasMatch ? "text-success" : "text-danger"}`}>{session.swap.deltasMatch ? "Spent, received and charged amounts add up, and the output went to the account." : "The recorded amounts do not add up."}</span>
        </DefinitionRow>
        <DefinitionRow stack label="Borrow attempt · simulated denial">
          <span data-testid="llm-simulated">
            <Mono>{session.rejection.simulatedError}</Mono> in an eth_call · nothing sent · no hash
          </span>
        </DefinitionRow>
        <DefinitionRow stack label="Borrow attempt · mined revert">
          <span data-testid="llm-mined">
            <TxAnchor hash={session.rejection.mined.hash} /> · block {num(session.rejection.mined.block)} · <Mono>{session.rejection.minedError}</Mono>
            {session.rejection.statePreserved ? " · grants, balances and allowances unchanged" : ""}
          </span>
        </DefinitionRow>
      </dl>
      {session.transcript ? (
        <More label="The model's own final message, quoted verbatim" className="mt-1" data-testid="llm-reasoning">
          <p className="text-[0.8125rem] text-faint">
            Unedited text written by the model at the end of the session{session.transcript.turns ? ` (${session.transcript.turns} turns)` : ""}, from <Mono>{session.transcript.file}</Mono>. It is the model&apos;s account of what it did. The rows above come from the independent re-read of the chain, not from this text.
          </p>
          <blockquote className="max-h-[32rem] overflow-auto border-l-2 border-line-strong pl-3.5 font-mono text-[0.8125rem] leading-relaxed whitespace-pre-wrap text-fg">{session.transcript.result}</blockquote>
        </More>
      ) : null}
      <p className="mt-2 text-[0.8125rem] text-faint">One session, started by a person, on the public test account. Nothing runs between sessions: no model watches this account, and the owner can revoke the operator at any time.</p>
    </Fold>
  );
}

/* ---------- reference: the v2 server ---------- */

/** The v2 server and the objective of the recorded session: blocks 5 and 6 of the former onboarding list. */
function V2Server({ llm }: { llm: LlmSession | null }) {
  const onboarding = RAW_CONFIG.onboarding;
  const v2 = CONNECT.toolsV2.status === "ok" ? CONNECT.toolsV2.value : null;
  const v2Tools = v2?.tools ?? [];
  const v2Sending = v2Tools.filter((tool) => tool.kind === "execute");
  return (
    <Fold id="v2-server" className="scroll-mt-28" data-testid="connect-v2" title="v2 server" right={v2 ? `${v2Tools.length} tools · ${v2Sending.length} can send` : undefined}>
      <div className="space-y-6 text-sm text-muted">
        <div className="space-y-3" data-onboard-step={5}>
          <h3 className="font-medium text-fg">{v2 ? `The v2 server: a swap campaign with ${v2Tools.length} tools, ${v2Sending.length} of which can send a transaction` : "The v2 server: a swap campaign"}</h3>
          <p>
            The session in which a language model chose and executed a swap used the v2 server{v2 ? <> (<Mono>{v2.server}</Mono> {v2.version})</> : null}. Its launcher starts the signer and the model as separate processes joined by a private socket, so the key is in neither the model&apos;s process nor its configuration:
          </p>
          <Code>bash services/mcp-v2/run-claude.sh</Code>
          {onboarding.v2Config.text ? (
            <>
              <p>
                The MCP configuration it gives the model, verbatim from <Mono>{onboarding.v2Config.file}</Mono>:
              </p>
              <Code testid="connect-config-v2">{onboarding.v2Config.text.trim()}</Code>
            </>
          ) : null}
          {v2Tools.length > 0 ? (
            <>
              <ul className="divide-y divide-line border-y border-line" data-testid="connect-tools-v2" data-count={v2Tools.length} data-execute-count={v2Sending.length}>
                {v2Tools.map((tool) => (
                  <li key={tool.name} className="grid grid-cols-1 gap-x-6 gap-y-1 py-3 md:grid-cols-[17rem_minmax(0,1fr)]" data-tool-v2={tool.name} data-kind={tool.kind}>
                    <span className="min-w-0">
                      <Mono className="block font-medium text-fg">{tool.name}</Mono>
                      <KindLabel kind={tool.kind} />
                    </span>
                    <span className="min-w-0">
                      {tool.description}
                      {tool.inputs.length > 0 ? (
                        <span className="text-faint">
                          {" "}
                          Input: <Mono>{tool.inputs.join(", ")}</Mono>.
                        </span>
                      ) : null}
                      <ToolGuarantees guarantees={tool.guarantees} />
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-[0.8125rem] text-faint" data-testid="connect-tools-v2-source">
                From <Mono>{CONNECT.toolsV2File}</Mono>. {v2Sending.length} of these tools can send: {v2Sending.map((tool) => tool.name).join(" and ")}. Each takes only the id of a proposal the server simulated and saved itself, and the campaign allows each at most once.
              </p>
            </>
          ) : (
            <p className="text-xs text-warning">The v2 tool catalogue is not in this build{CONNECT.toolsV2.status === "unavailable" ? `: ${CONNECT.toolsV2.reason}` : ""}.</p>
          )}
          <p className="text-[0.8125rem] text-faint">It needs a live swap grant from the account&apos;s owner and the operator key in the launcher&apos;s environment. Without them, use the keyless setup in steps 1 to 4. The model is given these tools only: it has no shell, no file access and no tool that takes calldata, a recipient or another account. The launcher also switches on the one-off mined-rejection tool, and it writes the session&apos;s transcript to a file.</p>
        </div>
        {onboarding.v2Objective.text ? (
          <div className="space-y-3" data-onboard-step={6}>
            <h3 className="font-medium text-fg">An objective that was really used</h3>
            <p>
              The owner&apos;s objective of the recorded session, verbatim from <Mono>{onboarding.v2Objective.file}</Mono>. The model decided the amounts itself.
            </p>
            <Code testid="connect-objective" wrap>
              {onboarding.v2Objective.text.trim()}
            </Code>
            {llm ? (
              <p>
                <a href="#llm-session" className="font-medium text-fg underline underline-offset-4" data-testid="connect-session-link">
                  See what the model did with it: the verified session
                </a>
                .
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </Fold>
  );
}

/* ---------- copyable blocks ---------- */

/** A copyable block. `wrap` is for prose (a prompt, an objective); commands and JSON scroll sideways instead. */
function Code({ children, testid, wrap = false }: { children: string; testid?: string; wrap?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    // Copying is a convenience. If the browser refuses the clipboard, the text is still there to select.
    try {
      await navigator.clipboard.writeText(children);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="relative">
      <pre className={cx("rounded-control bg-subtle p-3.5 pr-20 font-mono text-[0.8125rem] leading-relaxed", wrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "overflow-x-auto")} data-testid={testid}>
        {children}
      </pre>
      <button type="button" onClick={() => void copy()} className="absolute top-2 right-2 h-8 rounded-full border border-line-strong bg-bg px-3 text-xs font-medium text-muted hover:text-fg" data-copy aria-label="Copy to clipboard">
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

/* ---------- reference: reproducing it with the prepared campaign (docs/JUDGE_DEMO.md) ---------- */
type Role = "none" | "signer" | "owner" | "coordinator";
const ROLE_LABEL: Record<Role, string> = { none: "No key needed", signer: "Signer host · operator key", owner: "Owner shell · owner key", coordinator: "Coordinator · deployer environment" };
/**
 * Who runs each command of a step, in order, and one line of context. Written from the guide's own text; a note is
 * shown only while the step's heading still matches, so a reordered guide loses the notes rather than mislabelling.
 */
const JUDGE_STEP_NOTES: Array<{ n: number; heading: RegExp; roles: Role[]; note: string }> = [
  { n: 1, heading: /Create market A in Studio/, roles: ["coordinator", "coordinator"], note: "Optional for the prepared campaign, which already has its markets A and B. For a new campaign the coordinator funds a fresh address, its holder creates market A in Studio with that wallet, and the coordinator completes the kit from the creation transaction." },
  { n: 2, heading: /Connect an external MCP client/, roles: ["none", "signer", "none"], note: "Reads and simulated proposals need no signer. For a model-directed run the restricted server runs on the signer host with the operator key in its own environment; the model's process, started in a separate clean shell, is given only the socket path." },
  { n: 3, heading: /Run a permitted operation/, roles: ["signer"], note: "One repayment of up to 2 mUSD on the v1 account and one swap of 0.25 jWOKB on the v2 account, each inside its grant. Signed by the operator on the signer host, never by this app." },
  { n: 4, heading: /independent policy rejections/, roles: ["owner"], note: "Two owner borrows that are meant to fail: on market A the account policy rejects while the market policy allows, on market B the reverse. Both are mined reverts." },
  { n: 5, heading: /mined unauthorized operator action/, roles: ["signer"], note: "The operator tries a borrow it has no grant for. The server requires the OperatorNotAuthorized simulation first, then mines the revert." },
  { n: 6, heading: /Revoke all agent permissions/, roles: ["owner"], note: "The owner revokes every operator on all three accounts and clears the trigger. The second command only verifies and takes no signer." },
  { n: 7, heading: /Read activity/, roles: ["none"], note: "Refreshes the campaign's activity snapshot (the one shown above) once the run has reached its confirmation depth." },
];

function JudgeWalkthrough() {
  const { file, steps } = RAW_CONFIG.onboarding.judgeDemo;
  if (!steps || steps.length === 0) return null;
  return (
    <Fold id="campaign-steps" className="scroll-mt-28" data-testid="connect-judge-steps" data-count={steps.length} title="Reproduce it" right={`${steps.length} steps`}>
      <p className="text-sm text-muted">
        The steps and commands of <Mono>{file}</Mono>, in its order, for the prepared campaign. Run them from a checkout of the repository; nothing here runs in this website, and no key is ever entered on this page. Read the guide itself for the preparation and for what each result file contains. It uses its own small server (<Mono>services/judge-connect</Mono>, four tools) rather than the two servers described above.
      </p>
      <ol className="mt-2 divide-y divide-line">
        {steps.map((entry) => {
          const notes = JUDGE_STEP_NOTES.find((candidate) => candidate.n === entry.n && candidate.heading.test(entry.title)) ?? null;
          return (
            <li key={entry.n} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 py-4" data-judge-step={entry.n}>
              <span className="num text-sm text-faint">{entry.n}</span>
              <div className="min-w-0 space-y-2">
                <h3 className="text-sm font-medium">{entry.title}</h3>
                {notes ? <p className="text-sm text-muted">{notes.note}</p> : null}
                {entry.commands.map((command, index) => (
                  <div key={command} className="space-y-1" data-judge-command>
                    {notes?.roles[index] ? <p className="text-xs text-faint">{ROLE_LABEL[notes.roles[index]]}</p> : null}
                    <Code>{command}</Code>
                  </div>
                ))}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-[0.8125rem] text-faint">
        Signed commands are run by the party that holds the corresponding key: the operator key on the signer host, the owner key in the owner&apos;s shell. This app holds neither and takes no part in them. Its role is to show the result: the two grants above are read live from the chain. The campaign&apos;s two v1 accounts also appear on Portfolio and Strategies for the owner&apos;s wallet; its v2 account belongs to the campaign&apos;s own v2 deployment and is shown on this page only.
      </p>
    </Fold>
  );
}
