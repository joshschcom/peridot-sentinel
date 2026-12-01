"use client";
/**
 * Sentinel v2 on X Layer testnet, the technical record (moved here from Trade in run 10; shown on /evidence):
 * the in-browser deployment check against the published manifest, the reference v2 account read at one block (idle
 * tokens, lending exposure, every operator and its swap grant) and the recorded public receipts, each labelled by
 * kind (owner action, operator execution, mined revert, simulated rejection). Read-only: nothing here can be sent.
 *
 * The venue on testnet is an inventory-backed MOCK. It is never called Uniswap here.
 */
import { useQuery } from "@tanstack/react-query";
import { type ReactNode } from "react";
import { type DotTone, More, ROWS, Reading, StatusDot } from "@/components/domain/log-coverage";
import { Button, DefinitionRow, Mono, Notice } from "@/components/ui/core";
import { IconAlert, IconArrowUpRight } from "@/components/ui/icons";
import { formatAmount } from "@/lib/amount";
import { TARGET_KIND, explorerAddressUrl, explorerTxUrl, xLayerTestnet } from "@/lib/chains";
import { EXPANSION, type ExpansionManifest, V2_OP_LABEL, V2_SCOPE_LABEL, V2_SWAP_LABEL, type V2Demo } from "@/lib/expansion";
import { shortAddress, shortHash } from "@/lib/format";
import { readV2Account, verifyV2Deployment } from "@/services/chain/expansion";
import { FORCE_FIXTURE } from "@/services/runtime";
import type { Address } from "@/services/types";

const num = (value: bigint | number) => Number(value).toLocaleString("en-US");
const utc = (seconds: bigint) => `${new Date(Number(seconds) * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
/** v2 reads exist for the public testnet only. */
const V2_READS_ON = TARGET_KIND === "testnet" && !FORCE_FIXTURE;

/** Everything recorded and verifiable about the testnet swap path. Receipts are shown even when live reads are off. */
export function V2Evidence() {
  const manifest = EXPANSION.manifest.status === "ok" ? EXPANSION.manifest.value : null;
  const demo = EXPANSION.demo.status === "ok" ? EXPANSION.demo.value : null;
  return (
    <div className="space-y-10" data-testid="v2-evidence" data-v2={manifest ? "deployed" : "absent"}>
      {/* The mock-venue label stays in view as written; what it means is one tap away. */}
      <div>
        <StatusDot tone="warning" strong>
          {V2_SWAP_LABEL}
        </StatusDot>
        <More label="What this means">
          <p>{V2_SCOPE_LABEL}. The venue pays out of an inventory at a price set by its owner: it is not a market, and nothing here is a real price. The same swap path against the real Uniswap v3 pool was run on a private fork of X Layer mainnet only; no mainnet transaction exists.</p>
        </More>
      </div>
      {!manifest ? (
        <div className="border-y border-line py-5">
          <h3 className="text-[0.9375rem] font-medium">Sentinel v2 is not in this build</h3>
          {EXPANSION.manifest.status === "unavailable" ? <p className="mt-1 max-w-2xl text-sm text-muted [overflow-wrap:anywhere]">{EXPANSION.manifest.reason}</p> : null}
        </div>
      ) : !V2_READS_ON ? (
        <>
          <div className="border-y border-line py-5">
            <h3 className="text-[0.9375rem] font-medium">Live reads are off</h3>
            <p className="mt-1 max-w-2xl text-sm text-muted">{TARGET_KIND === "local" ? "This build targets the local development chain. Sentinel v2 lives on X Layer testnet, so it is not read here." : "This build runs on example data and makes no chain reads."} The recorded public receipts below are unaffected.</p>
          </div>
          {demo ? <Receipts manifest={manifest} demo={demo} /> : null}
        </>
      ) : (
        <LiveRecords manifest={manifest} demo={demo} />
      )}
    </div>
  );
}

function LiveRecords({ manifest, demo }: { manifest: ExpansionManifest; demo: V2Demo | null }) {
  const owner = demo?.owner ?? null;
  const check = useQuery({ queryKey: ["v2-deployment", manifest.contracts.factory, owner], queryFn: () => verifyV2Deployment(manifest, owner as Address), enabled: owner !== null, staleTime: 120_000, retry: 1 });
  const verified = check.data?.ok === true;
  return (
    <>
      <section data-testid="v2-deployment" data-state={owner === null ? "no-record" : check.isPending ? "loading" : check.isError ? "error" : verified ? "ok" : "mismatch"}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="text-[0.9375rem] font-semibold tracking-tight">Deployment check</h3>
          <StatusDot tone={verified ? "success" : check.isPending && owner ? "neutral" : "danger"}>{verified ? "Verified" : check.isPending && owner ? "Checking…" : "Not verified"}</StatusDot>
        </div>
        <div className="mt-3 border-y border-line py-4 text-sm">
          {owner === null ? (
            <p className="text-muted">The recorded receipts that name the reference account&apos;s owner are not in this build, so the factory mapping cannot be checked. No v2 data is shown.</p>
          ) : check.isPending ? (
            <Reading>Comparing the chain with the published v2 manifest…</Reading>
          ) : check.isError || !check.data ? (
            <Notice tone="danger" icon={<IconAlert size={18} />} title="The deployment could not be checked">
              {check.error instanceof Error ? check.error.message.split("\n")[0] : "The public testnet RPC did not answer."} No v2 data is shown.
              <Button size="sm" variant="secondary" className="mt-3" onClick={() => void check.refetch()}>
                Try again
              </Button>
            </Notice>
          ) : verified ? (
            <>
              <p className="text-muted">
                At block <span className="num text-fg">{num(check.data.block.number)}</span> the chain matches the published v2 manifest. Nothing below is shown before this holds.
              </p>
              <More label="What was compared" className="mt-1">
                <p>
                  The code at all {check.data.contracts} manifest addresses hashes to the recorded runtime code; the v2 factory maps the owner <Mono>{shortAddress(owner)}</Mono> to the reference account; the account is pinned to the manifest&apos;s swap adapter, lending adapter, execution policy, lending market and token pair. Source: <Mono>{manifest.file}</Mono>.
                </p>
              </More>
            </>
          ) : (
            <Notice tone="danger" icon={<IconAlert size={18} />} title="The chain does not match the v2 manifest">
              <ul className="list-disc pl-5">
                {check.data.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
              No v2 data is shown.
            </Notice>
          )}
        </div>
      </section>
      {verified ? <DemoAccount manifest={manifest} /> : null}
      {demo ? <Receipts manifest={manifest} demo={demo} /> : null}
    </>
  );
}

function DemoAccount({ manifest }: { manifest: ExpansionManifest }) {
  const account = manifest.contracts.account;
  const state = useQuery({ queryKey: ["v2-account", account], queryFn: () => readV2Account(manifest, account), staleTime: 30_000, retry: 1 });
  const data = state.data;
  const { wokb, usdc } = manifest.tokens;
  const token = (address: string) => (address.toLowerCase() === wokb.address.toLowerCase() ? wokb : usdc);
  const url = explorerAddressUrl(xLayerTestnet.id, account);
  return (
    <section data-testid="v2-account" data-state={state.isPending ? "loading" : state.isError ? "error" : "ok"} data-block={data ? data.block.number.toString() : ""} data-usdc={data ? data.idleUsdc.toString() : ""} data-wokb={data ? data.idleWokb.toString() : ""} data-operators={data ? data.operators.length : ""}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-[0.9375rem] font-semibold tracking-tight">Reference v2 account</h3>
        <StatusDot>Read-only</StatusDot>
      </div>
      <p className="mt-1 max-w-2xl text-sm text-muted">The reference account of the testnet deployment. It is not yours; it shows the swap path on real state.</p>
      {state.isPending ? (
        <Reading className="mt-3 border-y border-line py-4">Reading the account…</Reading>
      ) : state.isError || !data ? (
        <Notice tone="danger" icon={<IconAlert size={18} />} title="The account could not be read" className="mt-3">
          {state.error instanceof Error ? state.error.message.split("\n")[0] : "The public testnet RPC did not answer."} Nothing is shown in its place.
        </Notice>
      ) : (
        <>
          <dl className={`mt-3 ${ROWS}`}>
            <DefinitionRow stack label="Idle tokens (mock)">
              <span className="font-medium" data-testid="v2-idle">
                {formatAmount(data.idleWokb, wokb.decimals)} {wokb.symbol} · {formatAmount(data.idleUsdc, usdc.decimals)} {usdc.symbol}
              </span>
            </DefinitionRow>
            <DefinitionRow stack label="Peridot lending (through the lending adapter)">
              <span data-testid="v2-exposure">
                collateral shares {data.collateralShares.toString()} · debt {data.debtRaw.toString()} (raw units, as the account reports them)
              </span>
            </DefinitionRow>
            <DefinitionRow stack label="Operators listed by the account">
              <span className="font-medium">{data.operators.length}</span>
            </DefinitionRow>
          </dl>
          <More label="Address, block and grants" className="mt-2">
            <dl className="divide-y divide-line">
              <DefinitionRow stack label="Account" mono>
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 break-all underline underline-offset-4">
                    {account} <IconArrowUpRight size={13} />
                  </a>
                ) : (
                  account
                )}
              </DefinitionRow>
              <DefinitionRow stack label="Owner" mono>
                {shortAddress(data.owner)}
              </DefinitionRow>
              <DefinitionRow stack label="Read at block">
                <span className="num">{num(data.block.number)}</span> · {utc(data.block.timestamp)}
              </DefinitionRow>
            </dl>
            {data.operators.length === 0 ? (
              <p>The account lists no operator.</p>
            ) : (
              <ul className="divide-y divide-line border-y border-line">
                {data.operators.map((operator) => {
                  const grants = data.swapGrants.filter((grant) => grant.operator.toLowerCase() === operator.toLowerCase());
                  return (
                    <li key={operator} className="py-2.5" data-v2-operator={operator}>
                      <Mono>{operator}</Mono>
                      {grants.length === 0 ? (
                        <span className="block">No swap grant.</span>
                      ) : (
                        grants.map((grant) => (
                          <span key={grant.inputAsset} className="num block" data-v2-grant={grant.inputAsset} data-remaining={grant.remaining.toString()}>
                            {V2_OP_LABEL[grant.op]} of {token(grant.inputAsset).symbol}: up to {formatAmount(grant.maxPerCall, token(grant.inputAsset).decimals)} per call, {formatAmount(grant.remaining, token(grant.inputAsset).decimals)} left in total, {grant.expired ? "expired" : "expires"} {utc(grant.expiry)}.
                          </span>
                        ))
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="text-xs text-faint">A v2 account enumerates its operators on chain, so this list is complete at that block. A spent or expired grant stays listed until the owner revokes it. An operator can never withdraw, and the swap output always goes to the account.</p>
          </More>
        </>
      )}
    </section>
  );
}

/**
 * One receipt as a row: its kind (who sent it, and what sort of evidence it is) as a dot and a label, one sentence,
 * and the transaction link. The link is the row's only anchor, and a simulation has none: the checks read both.
 */
function Row({ kind, label, tone, hash, children }: { kind: string; label: string; tone: DotTone; hash: string | null; children: ReactNode }) {
  const url = hash ? explorerTxUrl(xLayerTestnet.id, hash) : null;
  return (
    <li className="grid gap-x-8 gap-y-1.5 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline" data-receipt={kind} data-hash={hash ?? ""}>
      <div className="min-w-0">
        <StatusDot tone={tone} strong>
          {label}
        </StatusDot>
        <p className="mt-1 max-w-3xl text-sm text-muted">{children}</p>
      </div>
      {hash ? (
        url ? (
          <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs break-all text-muted underline underline-offset-4 hover:text-fg">
            {shortHash(hash, 10, 8)} <IconArrowUpRight size={12} />
          </a>
        ) : (
          <Mono className="text-xs">{hash}</Mono>
        )
      ) : (
        <span className="text-xs text-faint">No transaction</span>
      )}
    </li>
  );
}

function Receipts({ manifest, demo }: { manifest: ExpansionManifest; demo: V2Demo }) {
  const { wokb, usdc } = manifest.tokens;
  const w = (raw: bigint) => `${formatAmount(raw, wokb.decimals)} ${wokb.symbol}`;
  const u = (raw: bigint) => `${formatAmount(raw, usdc.decimals, { maxFractionDigits: 6 })} ${usdc.symbol}`;
  return (
    <section id="receipts" className="scroll-mt-28" data-testid="v2-receipts">
      <h3 className="text-[0.9375rem] font-semibold tracking-tight">Public receipts</h3>
      <p className="mt-1 max-w-2xl text-sm text-muted">Public X Layer testnet (chain 1952) transactions of the reference account. Each row says who sent it and what kind of evidence it is.</p>
      <ul className={`mt-3 ${ROWS}`}>
        {demo.operatorSwap ? (
          <Row kind="operator-swap" label="Operator execution · mock venue" tone="success" hash={demo.operatorSwap.hash}>
            The operator <Mono>{shortAddress(demo.operator)}</Mono> swapped <span className="num text-fg">{w(demo.operatorSwap.amountIn)}</span> for <span className="num text-fg">{u(demo.operatorSwap.amountOut)}</span> under a swap-only grant, block {num(demo.operatorSwap.block)}. The output was paid to the account, not to the operator. Grant left afterwards: {w(demo.operatorSwap.remaining)}.
          </Row>
        ) : null}
        {demo.minedDenial ? (
          <Row kind="mined-denial" label="Mined revert" tone="danger" hash={demo.minedDenial.hash}>
            A swap that would accept a {demo.minedDenial.lossBps} bps loss was sent by the owner and reverted on chain with <Mono>{demo.minedDenial.error}</Mono>, block {num(demo.minedDenial.block)}: the execution policy allows at most {demo.minedDenial.policyMaxBps} bps.
          </Row>
        ) : null}
        {manifest.simulatedDenial ? (
          <Row kind="simulated-denial" label="Simulated rejection · nothing sent" tone="neutral" hash={null}>
            The same {manifest.simulatedDenial.lossBps} bps denial as a read-only eth_call at block {num(manifest.simulatedDenial.block)} (revert selector <Mono>{manifest.simulatedDenial.selector}</Mono>).
          </Row>
        ) : null}
        {demo.emergencyRevoke ? (
          <Row kind="emergency-revoke" label="Owner action · emergency stop" tone="warning" hash={demo.emergencyRevoke.hash}>
            The owner revoked every operator at once (<Mono>revokeAllOperators</Mono>), block {num(demo.emergencyRevoke.block)}. Afterwards the account listed {demo.emergencyRevoke.operatorCountAfter.toString()} operators.
          </Row>
        ) : null}
        {demo.grant ? (
          <Row kind="owner-grant" label="Owner action" tone="neutral" hash={demo.grant.hash}>
            The owner granted the operator {V2_OP_LABEL[demo.grant.op] ?? `operation ${demo.grant.op}`}: {w(demo.grant.maxPerCall)} per call, {w(demo.grant.cumulative)} in total, until {utc(demo.grant.expiry)}.
          </Row>
        ) : null}
        {demo.ownerSupply ? (
          <Row kind="owner-supply" label="Owner action" tone="neutral" hash={demo.ownerSupply.hash}>
            The owner supplied collateral to the Peridot lending market through the v2 account&apos;s lending adapter, block {num(demo.ownerSupply.block)}.
          </Row>
        ) : null}
        {manifest.ownerSetupSwap ? (
          <Row kind="owner-setup-swap" label="Owner action · not operator execution" tone="neutral" hash={manifest.ownerSetupSwap.hash}>
            Deployment setup: the owner swapped {w(manifest.ownerSetupSwap.amountIn)} for {u(manifest.ownerSetupSwap.amountOut)} on the mock venue, block {num(manifest.ownerSetupSwap.block)}.
          </Row>
        ) : null}
      </ul>
      <More label="Source and how to read these" className="mt-2">
        <p>
          Recorded in <Mono>{demo.file}</Mono> and the v2 manifest. A reverted transaction has a hash and no events. A simulation is an eth_call: no transaction exists for it. An operator appears on the account again only if the owner grants a new one.
        </p>
      </More>
    </section>
  );
}
