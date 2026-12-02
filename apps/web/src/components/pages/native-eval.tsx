"use client";
/**
 * Peridot's own policy circuits on the TapeOut processor on X Layer mainnet (chain 196).
 *
 * Which circuits are published, and under which IDs, comes from ONE file: packages/chain-config/expansion/
 * tapeout-196.json (src/lib/tapeout.ts). A circuit without an ID and a publication receipt there is shown as
 * "Not yet published" and nothing is read for it. A published circuit is verified first (receipt, TapedOut event,
 * dimensions, netlist hash) and only then evaluated, with every read of one result pinned to one block.
 *
 * Wording: this is a NATIVE EVALUATION, read-only. It is evidence, not enforcement. The word "enforced" is kept for
 * the account and market contract paths.
 */
import { ProtocolIcon } from "@/components/marks";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { More, ROWS, Reading, StatusDot } from "@/components/domain/log-coverage";
import { Button, DefinitionRow, Mono, Notice } from "@/components/ui/core";
import { IconAlert, IconArrowUpRight } from "@/components/ui/icons";
import { explorerAddressUrl, explorerTxUrl, xLayerMainnet } from "@/lib/chains";
import { OP_LABEL, Op, type OpId } from "@/lib/policy";
import {
  AAVE_CHECKS,
  AAVE_OPS,
  type CircuitKind,
  EXECUTION_CHECKS,
  FORK_REHEARSAL_LABEL,
  NATIVE_EVAL_LABEL,
  type PeridotCircuit,
  REHEARSAL,
  TAPEOUT,
  type TapeoutConfig,
  VAULT_CHECKS,
  VAULT_OPS,
  encodeAaveV1,
  encodeExecutionV1,
  encodeLendingV1,
  encodeVaultV1,
} from "@/lib/tapeout";
import { evaluatePublished, readProcessorPresence } from "@/services/chain/mainnet-eval";
import type { Address } from "@/services/types";

const num = (value: bigint | number) => Number(value).toLocaleString("en-US");
const KIND_LABEL: Record<CircuitKind, string> = {
  MARKET: "Market policy",
  ACCOUNT: "Account policy",
  EXECUTION: "Execution policy (swap)",
  VAULT: "Vault policy (Spark spUSDC)",
  AAVE: "Lending policy (Aave V3)",
};

export function PeridotMainnetCircuits() {
  if (TAPEOUT.status !== "ok") {
    return (
      <Notice tone="warning" icon={<IconAlert size={18} />} title="Peridot's mainnet circuit list is not in this build" data-testid="peridot-mainnet-circuits">
        {TAPEOUT.reason}. Nothing is shown in its place.
      </Notice>
    );
  }
  const config = TAPEOUT.value;
  const published = config.circuits.filter((circuit) => circuit.publication.state === "published").length;
  const processorUrl = explorerAddressUrl(xLayerMainnet.id, config.processor);
  return (
    <section id="peridot-circuits" className="scroll-mt-28" data-testid="peridot-mainnet-circuits" data-published={published} data-total={config.circuits.length}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="section-title">Peridot circuits</h2>
        <StatusDot tone={published > 0 ? "success" : "neutral"}>{published === 0 ? "Not yet published" : `${published} of ${config.circuits.length} published`}</StatusDot>
      </div>
      {/* The checks read these three phrases as written: the heading, the label and "Evidence, not enforcement". */}
      <p className="mt-1 max-w-2xl text-sm text-muted" data-testid="native-eval-scope">
        {NATIVE_EVAL_LABEL} on the public <span className="inline-flex items-center gap-1 align-middle"><ProtocolIcon protocol="tapeout" size={18} label="" />TapeOut processor</span>, X Layer mainnet (chain 196). <span className="font-medium text-fg">Evidence, not enforcement</span>: calling <Mono>eval</Mono> here moves no funds and authorises nothing.
      </p>
      <More label="What this means">
        <p>Once a circuit is published, your browser asks the processor to evaluate it for inputs you choose. No wallet, no transaction, no cost.</p>
        <p>A native evaluation shows that a circuit exists on TapeOut CPU #410 and what it answers for a given input. Calling eval here authorises nothing on its own: published circuits #4 (Uniswap V3 swap), #5 (Spark spUSDC vault), and #6 (Aave V3 USDC supply/withdraw) are bound inside closed founder-pilot contracts, while #2 and #3 remain published read-only lending circuits. Unrestricted public mainnet writes remain disabled; public interactive flows run on X Layer testnet (1952) with a development reference processor.</p>
        <p>
          IDs and publication receipts are read from <Mono>{config.file}</Mono> and nowhere else. Circuit IDs from a fork rehearsal are never looked up on mainnet.
        </p>
      </More>
      <ul className={`mt-3 ${ROWS}`}>
        {config.circuits.map((circuit) => (
          <li key={circuit.netlistHash}>
            <CircuitPanel circuit={circuit} config={config} />
          </li>
        ))}
      </ul>
      <dl className="divide-y divide-line border-b border-line">
        <DefinitionRow stack label="Processor (TapeOut CPU 410)" mono>
          {processorUrl ? (
            <a href={processorUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 break-all underline underline-offset-4" data-testid="peridot-processor">
              {config.processor} <IconArrowUpRight size={13} />
            </a>
          ) : (
            config.processor
          )}
        </DefinitionRow>
        <ProcessorPresence processor={config.processor} />
      </dl>
    </section>
  );
}

function ProcessorPresence({ processor }: { processor: string }) {
  const presence = useQuery({ queryKey: ["tapeout-processor", processor], queryFn: () => readProcessorPresence(processor as Address), staleTime: 60_000, retry: 1 });
  return (
    <DefinitionRow stack label="Processor on chain">
      <span data-testid="peridot-processor-presence" data-state={presence.isPending ? "loading" : presence.isError ? "error" : presence.data.codeBytes > 0 ? "ok" : "no-code"}>
        {presence.isPending ? (
          "Reading…"
        ) : presence.isError ? (
          <span className="text-danger">Could not be read from the public RPC. This says nothing about the circuits.</span>
        ) : presence.data.codeBytes > 0 ? (
          <>
            {num(presence.data.codeBytes)} bytes of contract code at block <span className="num">{num(presence.data.block.number)}</span>
          </>
        ) : (
          <span className="text-danger">No contract code at this address at block {num(presence.data.block.number)}</span>
        )}
      </span>
    </DefinitionRow>
  );
}

function CircuitPanel({ circuit, config }: { circuit: PeridotCircuit; config: TapeoutConfig }) {
  const state = circuit.publication.state;
  const rehearsed = REHEARSAL.circuits.find((entry) => entry.netlistHash === circuit.netlistHash) ?? null;
  const receiptUrl = circuit.publication.state === "published" ? explorerTxUrl(xLayerMainnet.id, circuit.publication.receipt) : null;
  return (
    <article className="py-4" data-circuit={circuit.kind} data-publication={state} data-circuit-id={circuit.publication.state === "published" ? circuit.publication.id.toString() : ""}>
      <div className="grid gap-x-8 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline">
        <div className="min-w-0">
          <h3 className="text-[0.9375rem] font-medium">{circuit.name}</h3>
          <p className="num mt-1 text-xs text-faint">
            {KIND_LABEL[circuit.kind]} · 20 inputs · 1 output · {circuit.gates} NAND gates
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:flex-col sm:items-end">
          <StatusDot tone={state === "published" ? "success" : state === "incomplete" ? "warning" : "neutral"}>{circuit.publication.state === "published" ? `Published · circuit #${circuit.publication.id}` : "Not yet published"}</StatusDot>
          {receiptUrl ? (
            <a href={receiptUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-fg underline underline-offset-4" data-testid="publication-link">
              Publication transaction <IconArrowUpRight size={13} />
            </a>
          ) : null}
        </div>
      </div>
      {circuit.publication.state === "published" ? (
        <PublishedCircuit circuit={circuit} id={circuit.publication.id} receipt={circuit.publication.receipt} processor={config.processor} />
      ) : (
        <p className="mt-1.5 max-w-2xl text-sm text-muted" data-testid="not-published">
          {circuit.publication.state === "incomplete" ? `Treated as not published: ${circuit.publication.reason}. Nothing is evaluated.` : "No public ID on mainnet yet, so there is nothing to evaluate."}
        </p>
      )}
      <More label={circuit.publication.state !== "published" && rehearsed && rehearsed.vectors.length > 0 ? `Netlist hash and fork rehearsal (${rehearsed.vectors.length} input vectors)` : "Netlist hash"} className="mt-1">
        <p>
          Netlist hash <Mono>{circuit.netlistHash}</Mono>
        </p>
        {circuit.publication.state !== "published" && rehearsed && rehearsed.vectors.length > 0 ? (
          <>
            <p className="text-xs text-warning">{FORK_REHEARSAL_LABEL}. These results come from a local fork of chain 196 running the real processor code. They are not mainnet evaluations.</p>
            <table className="num w-full text-left text-xs">
              <thead className="text-faint">
                <tr className="border-b border-line">
                  <th scope="col" className="py-1.5 font-medium">Scenario</th>
                  <th scope="col" className="py-1.5 font-medium">Input bytes</th>
                  <th scope="col" className="py-1.5 font-medium">Fork result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rehearsed.vectors.map((vector, index) => (
                  <tr key={index}>
                    <td className="py-1.5 pr-3">{describeContext(vector.context)}</td>
                    <td className="py-1.5 pr-3 font-mono">{vector.inputs}</td>
                    <td className="py-1.5 font-mono whitespace-nowrap">
                      {vector.output} · {vector.output === "0x01" ? "allow" : "deny"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-faint">Source: {REHEARSAL.file}</p>
          </>
        ) : null}
      </More>
    </article>
  );
}

function describeContext(context: Record<string, unknown>): string {
  if (typeof context.reason === "string") return `Malformed input: ${context.reason}`;
  if (typeof context.lossBps === "number") return `Swap, checks ${Number(context.checks).toString(2).padStart(4, "0")}, loss ${context.lossBps} bps`;
  const op = OP_LABEL[context.op as OpId] ?? `operation ${String(context.op)}`;
  return `${op}, LTV ${String(context.postLtvBps)} bps, price ${context.oracleFresh ? "fresh" : "stale"}, cash reserve ${context.cashOk ? "intact" : "not intact"}`;
}

/* ---------- a published circuit: scenario inputs and the native result ---------- */

const LENDING_OPS: OpId[] = [Op.BORROW, Op.SUPPLY, Op.REDEEM, Op.REPAY, Op.TRANSFER, Op.EXIT_COLLATERAL, Op.ENTER_COLLATERAL];

function PublishedCircuit({ circuit, id, receipt, processor }: { circuit: PeridotCircuit; id: bigint; receipt: `0x${string}`; processor: string }) {
  const [op, setOp] = useState<number>(
    circuit.schema === "sentinel-vault-v1" ? 6 : circuit.schema === "sentinel-aave-v1" ? 9 : Op.BORROW,
  );
  const [fresh, setFresh] = useState(true);
  const [cash, setCash] = useState(true);
  const [ltvText, setLtvText] = useState(circuit.kind === "ACCOUNT" ? "5500" : "6500");
  const [checks, setChecks] = useState(15);
  const [lossText, setLossText] = useState(circuit.schema === "sentinel-aave-v1" ? "1" : "100");
  const whole = (text: string) => (/^\d{1,6}$/.test(text.trim()) ? Number(text.trim()) : Number.NaN);
  const encoded =
    circuit.schema === "sentinel-execution-swap-v1"
      ? encodeExecutionV1({ checks, lossBps: whole(lossText) })
      : circuit.schema === "sentinel-vault-v1"
        ? encodeVaultV1({ op, checks, slippageBps: whole(lossText) })
        : circuit.schema === "sentinel-aave-v1"
          ? encodeAaveV1({ op, checks, lossBps: whole(lossText) })
          : encodeLendingV1({ op, oracleFresh: fresh, postLtvBps: whole(ltvText), cashOk: cash });
  const input = encoded.status === "ok" ? encoded.value : null;
  // The query key holds the input, so changing any input starts a new evaluation at a newly pinned block.
  const result = useQuery({
    queryKey: ["native-eval", processor, id.toString(), receipt, input],
    queryFn: () => evaluatePublished(processor as Address, { id, receipt, netlistHash: circuit.netlistHash, gates: circuit.gates }, input!),
    enabled: input !== null,
    staleTime: 0,
    gcTime: 0,
    retry: 1,
  });
  const data = result.data;
  const field = "mt-1.5 h-11 w-full rounded-control border border-line-strong bg-bg px-3 text-sm";
  const check = (label: string, checked: boolean, onChange: (value: boolean) => void, testid: string) => (
    <label className="flex min-h-11 items-center gap-2.5 text-sm">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-4" data-testid={testid} />
      {label}
    </label>
  );
  const checkLabels =
    circuit.schema === "sentinel-vault-v1"
      ? VAULT_CHECKS
      : circuit.schema === "sentinel-aave-v1"
        ? AAVE_CHECKS
        : EXECUTION_CHECKS;
  const actionOptions =
    circuit.schema === "sentinel-vault-v1"
      ? VAULT_OPS
      : circuit.schema === "sentinel-aave-v1"
        ? AAVE_OPS
        : null;
  return (
    <div className="mt-4 space-y-4" data-testid="native-eval" data-kind={circuit.kind}>
      <fieldset className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
        <legend className="mb-2 text-[0.8125rem] font-medium text-muted">Scenario inputs</legend>
        {circuit.schema === "lending-v1" ? (
          <>
            <label className="block text-sm">
              Loan-to-value after the operation, in basis points (6500 = 65%)
              <input inputMode="numeric" value={ltvText} onChange={(event) => setLtvText(event.target.value)} className={field} data-testid="native-ltv" />
            </label>
            <label className="block text-sm">
              Operation
              <select value={op} onChange={(event) => setOp(Number(event.target.value))} className={field} data-testid="native-op">
                {LENDING_OPS.map((value) => (
                  <option key={value} value={value}>
                    {OP_LABEL[value]}
                  </option>
                ))}
              </select>
            </label>
            {check("Prices are fresh", fresh, setFresh, "native-fresh")}
            {check("The cash reserve stays intact", cash, setCash, "native-cash")}
          </>
        ) : (
          <>
            <div className="space-y-3">
              {actionOptions ? (
                <label className="block text-sm">
                  Operation
                  <select value={op} onChange={(event) => setOp(Number(event.target.value))} className={field} data-testid="native-op">
                    {actionOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label className="block text-sm">
                {circuit.schema === "sentinel-vault-v1"
                  ? "Vault share slippage, in basis points (0 to 1023; policy max 100)"
                  : circuit.schema === "sentinel-aave-v1"
                    ? "Permitted loss, in basis points (0 to 1023; policy max 100)"
                    : "Permitted loss against the oracle quote, in basis points (0 to 1023)"}
                <input inputMode="numeric" value={lossText} onChange={(event) => setLossText(event.target.value)} className={field} data-testid="native-loss" />
              </label>
            </div>
            <div>
              {checkLabels.map((label, bit) => (
                <div key={label}>{check(label, (checks & (1 << bit)) !== 0, (value) => setChecks((current) => (value ? current | (1 << bit) : current & ~(1 << bit))), `native-check-${bit}`)}</div>
              ))}
            </div>
          </>
        )}
      </fieldset>
      <p className="text-xs text-faint">A scenario you choose. In a real transaction the contracts build these inputs from their own accounting, and nobody can supply them.</p>

      <div aria-live="polite" data-testid="native-result" data-state={input === null ? "bad-input" : result.isPending ? "loading" : result.isError ? "rpc-error" : data?.state === "refused" ? "refused" : data?.decision.kind} data-input={input ?? ""} data-output={data?.state === "evaluated" ? data.output : ""} data-block={data ? data.block.number.toString() : ""}>
        {input === null ? (
          <Notice tone="warning" icon={<IconAlert size={18} />} title="These inputs cannot be encoded">
            {encoded.status === "unavailable" ? encoded.reason : null}. Nothing was evaluated.
          </Notice>
        ) : result.isPending ? (
          <Reading className="border-y border-line py-3.5">Asking the processor…</Reading>
        ) : result.isError || !data ? (
          <Notice tone="danger" icon={<IconAlert size={18} />} title="The evaluation could not be read">
            {result.error instanceof Error ? result.error.message.split("\n")[0] : "The public mainnet RPC did not answer."} This is a read failure, not a decision by the circuit.
          </Notice>
        ) : data.state === "refused" ? (
          <Notice tone="danger" icon={<IconAlert size={18} />} title="Not evaluated: the publication could not be verified">
            {data.check.reason}. Checked at block {num(data.block.number)}. The circuit is evaluated only after its receipt, its event, its dimensions and its netlist hash all match.
          </Notice>
        ) : data.decision.kind === "invalid" ? (
          <Notice tone="danger" icon={<IconAlert size={18} />} title="The processor returned something that is not a decision">
            eval returned <Mono>{data.output}</Mono> at block {num(data.block.number)}. A policy circuit must answer exactly <Mono>0x00</Mono> or <Mono>0x01</Mono>, so this is shown as an error and not as “deny”.
          </Notice>
        ) : (
          <div className="border-y border-line py-3.5">
            <p className="flex items-center gap-2.5 text-sm font-medium">
              <span className={`size-1.5 shrink-0 rounded-full ${data.decision.kind === "allow" ? "bg-success" : "bg-danger"}`} aria-hidden="true" />
              The circuit answers {data.decision.kind === "allow" ? "allow" : "deny"} for this scenario
            </p>
            <p className="num mt-1 text-xs break-all text-faint">
              eval({data.circuitId.toString()}, {data.input}) → {data.output} · block {num(data.block.number)} · chain {xLayerMainnet.id}
            </p>
            <More label="Call, block and what was verified" className="mt-1">
              <dl className="divide-y divide-line">
                <DefinitionRow stack label="Read at block">
                  <span className="num">{num(data.block.number)}</span> · chain {xLayerMainnet.id} · <Mono>{data.block.hash}</Mono>
                </DefinitionRow>
                <DefinitionRow stack label="Verified before evaluating">Publication receipt in block {num(data.publishedInBlock)}, TapedOut event for circuit #{data.circuitId.toString()}, 20 / 1 / 0 / {circuit.gates} dimensions, netlist hash</DefinitionRow>
                <DefinitionRow stack label="Publication transaction" mono>
                  <span className="break-all">{receipt}</span>
                </DefinitionRow>
                <DefinitionRow stack label="Calldata" mono>
                  <span className="break-all">{data.calldata}</span>
                </DefinitionRow>
              </dl>
              <p className="text-xs text-faint">
                {NATIVE_EVAL_LABEL}: every read of this result used that one block, through <Mono>{xLayerMainnet.rpcUrls.default.http[0]}</Mono>. It is an eth_call, so it has no transaction hash; anyone can repeat it at that block. It is not an authorisation and not enforcement.
              </p>
            </More>
          </div>
        )}
      </div>
      <Button size="sm" variant="secondary" onClick={() => void result.refetch()} disabled={input === null || result.isFetching} data-testid="native-refresh">
        {result.isFetching ? "Reading…" : "Evaluate again at the latest block"}
      </Button>
    </div>
  );
}
