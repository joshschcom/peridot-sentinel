"use client";
import { LiveMainnetEval } from "./live-eval";
import { PeridotMainnetCircuits } from "./native-eval";
import { MainnetPilotAvailability } from "@/components/domain/mainnet-pilot";
import { SwitchToTestnetButton } from "@/components/shell/environment-switcher";
import { PolicyIdentity, PolicyRules, capText } from "@/components/domain/policy-card";
import { Fold, ROWS, Reading, StatusDot } from "@/components/domain/log-coverage";
import { DefinitionRow, ExampleTag, Mono } from "@/components/ui/core";
import { IconArrowUpRight } from "@/components/ui/icons";
import { useRegisteredPolicies, useTemplates } from "@/hooks/use-data";
import { useEnvironment } from "@/hooks/use-environment";
import { TARGET_KIND, explorerTxUrl } from "@/lib/chains";
import { EVIDENCE, FORK_LABEL, PUBLIC_READ_LABEL } from "@/lib/evidence";
import { resolveManifest } from "@/lib/manifest";
import { DEV_PROCESSOR_LABEL } from "@/lib/policy";
import { RAW_MANIFESTS } from "@/generated/manifests";
import { services } from "@/services";

const LAYOUT = [
  { bits: "0–3", width: 4, name: "op", note: "Operation id, least significant bit first" },
  { bits: "4", width: 1, name: "oracleFresh", note: "Prices are fresh" },
  { bits: "5–18", width: 14, name: "postLtvBps", note: "Loan-to-value after the operation, 0–10000" },
  { bits: "19", width: 1, name: "cashOk", note: "Borrow leaves the cash reserve intact" },
];

export function Circuits({ mainnetProof }: { mainnetProof?: React.ReactNode }) {
  const { isMainnet } = useEnvironment();
  const templates = useTemplates();
  const registered = useRegisteredPolicies();
  const fixture = services.policy.source === "fixture";
  const compiledHashes = new Set((templates.data ?? []).flatMap((template) => (template.sample.compiled.status === "ok" ? [template.sample.compiled.value.netlistHash] : [])));
  const local = resolveManifest(31337, RAW_MANIFESTS["31337"]);

  if (isMainnet) {
    return (
      <div className="space-y-14" data-testid="mainnet-circuits" data-env="mainnet">
        <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h1 className="title">Circuits</h1>
            <p className="mt-2 max-w-2xl text-[0.9375rem] text-muted">Native TapeOut circuit verification and evaluation on X Layer Mainnet (chain 196). Read-only, no wallet needed.</p>
          </div>
          <SwitchToTestnetButton size="sm" variant="secondary" className="shrink-0 self-start sm:self-auto">
            Switch to Testnet (1952)
          </SwitchToTestnetButton>
        </header>

        {mainnetProof}
        <PeridotMainnetCircuits />
        <LiveMainnetEval />

        <section>
          <h2 className="section-title">Recorded evidence</h2>
          <div className={`mt-4 ${ROWS}`}>
            <RecordedRead />
          </div>
        </section>

        <MainnetPilotAvailability />
      </div>
    );
  }

  return (
    <div className="space-y-14">
      <header>
        <h1 className="title">Circuits</h1>
        <p className="mt-2 max-w-2xl text-[0.9375rem] text-muted">A policy is a small stateless circuit. The contracts build its inputs, ask the processor for one bit, and enforce it.</p>
      </header>

      <PeridotMainnetCircuits />
      <LiveMainnetEval />

      {/* Templates */}
      <section>
        <h2 className="section-title">Policy templates</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">Sample rule sets, compiled in your browser. Changing a rule means a new circuit with a new hash.</p>
        {templates.isPending ? (
          <Reading className="mt-4 border-y border-line py-4">Compiling the templates…</Reading>
        ) : (
          <div className={`mt-4 ${ROWS}`}>
            {(templates.data ?? []).map((template) => (
              <Fold
                key={template.templateId}
                title={template.title}
                sub={`${template.kind === "MARKET" ? "Market policy" : "Account policy"} · sample · ${template.summary}`}
                right={template.sample.compiled.status === "ok" ? <span className="num text-[0.8125rem] text-muted">{template.sample.compiled.value.gateCount} gates</span> : undefined}
              >
                <div className="max-w-3xl space-y-4 text-fg">
                  <PolicyRules record={template.sample} />
                  <PolicyIdentity record={template.sample} open />
                </div>
              </Fold>
            ))}
            <Fold title="What a policy circuit sees" sub="Twenty input wires packed into three bytes by the market contract. One output bit.">
              <div className="max-w-3xl space-y-4">
                <div className="flex h-11 overflow-hidden rounded-control border border-line-strong text-xs font-medium text-fg" aria-hidden="true">
                  {LAYOUT.map((field, index) => (
                    <div key={field.name} className={`grid min-w-0 place-items-center border-r border-line-strong px-1 last:border-r-0 ${index % 2 === 0 ? "bg-raised" : "bg-surface"}`} style={{ flexGrow: field.width, flexBasis: 0, minWidth: "2.25rem" }}>
                      <span className="truncate">{field.width > 1 ? field.name : field.name === "cashOk" ? "cash" : "fresh"}</span>
                    </div>
                  ))}
                </div>
                <dl className="divide-y divide-line">
                  {LAYOUT.map((field) => (
                    <div key={field.name} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2.5 text-sm">
                      <dt className="text-fg">
                        <Mono>{field.name}</Mono> <span className="num text-xs text-faint">wire {field.bits}</span>
                      </dt>
                      <dd className="text-muted">{field.note}</dd>
                    </div>
                  ))}
                </dl>
                <p>
                  Nobody, including the market owner or an agent, can supply these values. One output bit: <Mono>01</Mono> allow, <Mono>00</Mono> deny. Example: a borrow at 50% with both flags set encodes as <Mono>0x12710a</Mono>. Thresholds and allowed actions are constants inside each circuit.
                </p>
              </div>
            </Fold>
          </div>
        )}
      </section>

      {/* Registry */}
      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="section-title">Policies in use</h2>
          {fixture ? <ExampleTag /> : <StatusDot tone={TARGET_KIND === "local" ? "warning" : "success"}>{TARGET_KIND === "local" ? "Local chain" : "Testnet · live"}</StatusDot>}
        </div>
        {registered.isPending ? (
          <Reading className="mt-4 border-y border-line py-4">Reading the policy registry…</Reading>
        ) : registered.data?.status === "ok" ? (
          <ul className={`mt-4 ${ROWS}`}>
            {registered.data.value.map((record, index) => (
              <li key={index} className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1 py-3.5">
                <div className="min-w-0">
                  <div className="text-sm font-medium">
                    {record.identified ? (record.spec.label ?? record.spec.templateId) : "Unidentified policy"} <span className="font-normal text-muted">· {record.spec.kind === "MARKET" ? "market" : "account"} · cap {capText(record)}</span>
                  </div>
                  <div className="num mt-0.5 text-xs text-faint">
                    {record.compiled.status === "ok" ? (
                      <>
                        {record.compiled.value.gateCount} gates · config <Mono className="text-xs">{record.compiled.value.configHash.slice(0, 18)}…</Mono>
                      </>
                    ) : (
                      "Does not compile"
                    )}
                  </div>
                </div>
                <span className="num text-[0.8125rem] text-muted">{record.registration.status === "ok" ? `Circuit #${record.registration.value.circuitId.toString()}` : "Not registered on chain"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 border-y border-line py-4 text-sm break-words text-faint">Unavailable: {registered.data?.status === "unavailable" ? registered.data.reason : "could not be loaded"}</p>
        )}
        <p className="mt-3 max-w-2xl text-xs text-faint">Publishing, importing and paid circuit listings are not implemented. Owning a processor NFT gives no control over any Peridot market or account.</p>
      </section>

      {/* Evidence */}
      <section>
        <h2 className="section-title">Recorded evidence</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">Each record names its environment. Only the public mainnet reads and founder-pilot receipts are publicly verifiable; unrestricted public mainnet writes remain disabled.</p>
        <div className={`mt-4 ${ROWS}`}>
          <RecordedRead />

          <Fold title="Peridot policies on the real TapeOut processor code" sub="Both sample policies fabricated and evaluated on a local fork of X Layer mainnet." right={<StatusDot tone="warning">Fork simulation</StatusDot>}>
            {EVIDENCE.forkPolicies.status === "ok" ? (
              <div className="max-w-3xl space-y-4">
                <p className="text-xs font-medium text-warning">{FORK_LABEL}</p>
                <dl className="divide-y divide-line">
                  <DefinitionRow stack label="Forked from">
                    X Layer mainnet ({EVIDENCE.forkPolicies.value.sourceChainId}), block {Number(EVIDENCE.forkPolicies.value.sourceBlock).toLocaleString("en-US")}
                  </DefinitionRow>
                  <DefinitionRow stack label="Processor" mono>
                    {EVIDENCE.forkPolicies.value.processor}
                  </DefinitionRow>
                </dl>
                <ul className="divide-y divide-line border-y border-line">
                  {EVIDENCE.forkPolicies.value.policies.map((policy) => {
                    const matches = compiledHashes.has(policy.netlistHash as `0x${string}`);
                    return (
                      <li key={policy.circuitId} className="py-3.5 text-sm">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                          <span className="font-medium text-fg">{policy.kind === "MARKET" ? "Market policy" : "Account policy"}</span>
                          <span className="num text-[0.8125rem] text-muted">Fork-only circuit #{policy.circuitId}</span>
                        </div>
                        <p className="num mt-1 text-[0.8125rem] text-muted">
                          {policy.gates} NAND gates · fabrication gas {Number(policy.fabricationGas).toLocaleString("en-US")} · {policy.vectors} test vectors evaluated on the fork
                        </p>
                        <p className="mt-1 text-[0.8125rem] break-all text-muted">
                          netlist <Mono className="text-xs">{policy.netlistHash}</Mono>
                        </p>
                        {templates.data ? (
                          <p className="mt-1.5">
                            <StatusDot tone={matches ? "success" : "danger"}>{matches ? "Netlist hash equals the circuit compiled in this browser" : "Netlist hash differs from the circuit compiled in this browser"}</StatusDot>
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                <p className="text-xs text-faint">Source: {EVIDENCE.forkPolicies.value.file}. The settlement run (an allowed borrow and one rejection by each policy) is listed under Activity.</p>
              </div>
            ) : (
              <p className="text-faint">Unavailable: {EVIDENCE.forkPolicies.reason}</p>
            )}
          </Fold>

          <Fold title="Development reference processor" sub="The unforked local stack uses a test interpreter, so the product runs without the TapeOut contracts." right={<StatusDot>Local</StatusDot>}>
            {local.state === "deployed" && local.manifest.tapeout.mode === "development-reference" ? (
              <div className="max-w-3xl space-y-4">
                <p className="text-xs font-medium text-warning">{DEV_PROCESSOR_LABEL}</p>
                <dl className="divide-y divide-line">
                  <DefinitionRow stack label="Chain">Anvil, 31337 (local profile)</DefinitionRow>
                  <DefinitionRow stack label="Processor" mono>
                    {local.manifest.tapeout.processor ?? "none"}
                  </DefinitionRow>
                  {local.manifest.tapeout.circuits.map((circuit) => (
                    <DefinitionRow stack key={circuit.policyId} label={`${circuit.kind === "MARKET" ? "Market" : "Account"} policy · circuit #${circuit.circuitId}`} mono>
                      {circuit.policyId}
                    </DefinitionRow>
                  ))}
                </dl>
                <p className="text-xs text-faint">Source: packages/chain-config/deployments/31337.json. Addresses exist only on a developer&apos;s machine.</p>
              </div>
            ) : (
              <p className="text-faint">No local deployment manifest is bundled with this build.</p>
            )}
          </Fold>
        </div>
      </section>
    </div>
  );
}

/** The recorded read of a circuit that already existed on the official TapeOut deployment, as one row that unfolds. */
function RecordedRead() {
  return (
    <Fold title={PUBLIC_READ_LABEL} sub="A circuit that already existed on the official TapeOut deployment. Read with eth_call only: no transaction was sent." right={<StatusDot tone="success">Public</StatusDot>}>
      {EVIDENCE.publicSample.status === "ok" ? <PublicSample /> : <p className="text-faint">Unavailable: {EVIDENCE.publicSample.reason}</p>}
    </Fold>
  );
}

function PublicSample() {
  if (EVIDENCE.publicSample.status !== "ok") return null;
  const sample = EVIDENCE.publicSample.value;
  const fabricationUrl = sample.fabricationTx ? explorerTxUrl(196, sample.fabricationTx) : null;
  return (
    <div className="max-w-3xl space-y-4">
      <dl className="divide-y divide-line">
        <DefinitionRow stack label="Processor" mono>
          {sample.processor}
        </DefinitionRow>
        <DefinitionRow stack label="Circuit">
          #{sample.circuitId} · {sample.dimensions.nIn} inputs · {sample.dimensions.nOut} output · {sample.dimensions.nState} state bits · {sample.dimensions.gates} gates
        </DefinitionRow>
        <DefinitionRow stack label="Read at block">{Number(sample.block).toLocaleString("en-US")} (chain 196)</DefinitionRow>
        <DefinitionRow stack label="Netlist hash" mono>
          {sample.netlistHash}
        </DefinitionRow>
        {fabricationUrl ? (
          <DefinitionRow stack label="Original fabrication">
            <a href={fabricationUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline underline-offset-4">
              View transaction <IconArrowUpRight size={13} />
            </a>
          </DefinitionRow>
        ) : null}
      </dl>
      {/* Inputs evaluated on chain compared with the TAP reference model: two-column rows, nothing scrolls sideways. */}
      <ul className="num divide-y divide-line border-y border-line" aria-label="Inputs evaluated on chain compared with the TAP reference model">
        {sample.vectors.map((vector, index) => (
          <li key={index} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 py-2">
            <span className="font-mono text-[0.8125rem] text-fg">
              {vector.input === "0x" ? "0x (empty)" : vector.input} → {vector.output}
            </span>
            <span className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
              <span>
                reference <span className="font-mono">{vector.reference}</span> · gas estimate {Number(vector.gas).toLocaleString("en-US")}
              </span>
              <StatusDot tone={vector.matches ? "success" : "danger"}>
                {vector.matches ? "Match" : "Differs"}
              </StatusDot>
            </span>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted">
        This recorded sample belongs to a third party. The <a href="#peridot-circuits" className="font-medium text-fg underline underline-offset-4">Peridot circuits</a> section shows publication records for Peridot’s processor. The TapeOut factory reports <Mono>isSealed = {sample.factory.sealed ?? "unknown"}</Mono>, so its implementation can still be upgraded by its owner: an external trust dependency.
      </p>
      <p className="text-xs text-faint">Source: {sample.file}</p>
    </div>
  );
}
