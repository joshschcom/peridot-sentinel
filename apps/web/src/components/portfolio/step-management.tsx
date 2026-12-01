"use client";
/**
 * Step 4, Management: who runs the plan. Hosted Sentinel AI is planned and stays quiet. "Bring your own AI" is the
 * only branch that shows the Sentinel Connect onboarding (a short summary read from the Connect records in this
 * build, and a link to the Connect page); no other branch mentions an AI client or its set-up. Execution modes are
 * offered only in the branch where an AI acts.
 *
 * Nothing here implies that a portfolio is watched: the matrix says for every method that no continuous monitoring
 * is active, and the page says so in words.
 */
import Link from "next/link";
import { ConnectSetupFlow } from "@/components/pages/connect";
import type { AutonomyMode, ManagementMethod } from "@/lib/portfolio/plan";
import { Help } from "@/components/ui/tooltip";
import { Choice, HandoffLink, StatusMark, TEXT_LINK } from "./bits";
import { type StepProps, docsHref, itemOf } from "./model";

const BODY: Record<string, string> = {
  "hosted-ai": "An AI run by Peridot that would look after the plan for you.",
  "byo-ai": "Your own AI client works for you through Sentinel Connect, inside limits you sign.",
  "rule-based": "A fixed rule, such as repaying a loan at a set risk level. No AI involved.",
  manual: "You make every move yourself in Earn, Borrow and Trade.",
};
const MODE_BODY: Record<string, string> = {
  "read-only": "It reads your account and suggests. It needs no grant and sends nothing.",
  "approval-required": "It prepares a step and you sign it yourself.",
  "bounded-independent": "It acts alone, only inside the operation, budget and expiry you sign.",
};
/** A rule acts within its grant; a person acting alone needs no mode. Only an AI has a choice to make. */
const FIXED_MODE: Partial<Record<ManagementMethod, AutonomyMode>> = { "rule-based": "bounded-independent", manual: "read-only" };

export function StepManagement({ draft, update, view, env }: StepProps) {
  const method = draft.management.method;
  const chosen = itemOf(view.management, method);
  const select = (next: ManagementMethod) => update((now) => ({ ...now, management: { method: next, autonomyMode: FIXED_MODE[next] ?? (now.management.method === next ? now.management.autonomyMode : "read-only") } }));
  const monitored = view.management.some((entry) => entry.continuousMonitoringActive);

  return (
    <div className="space-y-10">
      <div role="radiogroup" aria-label="Management method" className="grid gap-2" data-testid="builder-management">
        {view.management.map((entry) => {
          const selected = method === entry.id;
          return (
            <Choice key={entry.id} selected={selected} onSelect={() => select(entry.id as ManagementMethod)} title={entry.label} body={BODY[entry.id] ?? entry.reason} aside={<StatusMark item={entry} />} quiet={entry.status === "planned"} testid={`builder-method-${entry.id}`}>
              {selected ? (
                <div data-testid={`builder-method-detail-${entry.id}`}>
                  <p className="text-sm text-muted">{entry.reason}</p>
                  {entry.embedsMcpOnboarding ? <ConnectOnboarding activatable={entry.activatable} env={env} /> : null}
                  {entry.handoff && !entry.embedsMcpOnboarding ? (
                    <div className="mt-3">
                      <HandoffLink to={entry.handoff} />
                    </div>
                  ) : null}
                </div>
              ) : null}
            </Choice>
          );
        })}
      </div>

      {method === "byo-ai" || method === "hosted-ai" ? (
        <section aria-labelledby="builder-mode-title" data-testid="builder-autonomy">
          <h3 id="builder-mode-title" className="text-[0.9375rem] font-semibold">
            How much may it do?
            <Help label="Execution mode" topic="execution-mode" href={docsHref(method === "byo-ai" ? "sentinel-connect" : "sentinel-ai")}>
              How far an AI may go: only suggest, prepare steps for you to sign, or act alone inside limits you sign. The limits that count are in the grant, not in this choice.
            </Help>
          </h3>
          <div role="radiogroup" aria-label="Execution mode" className="mt-3 grid gap-2">
            {view.autonomy.map((mode) => (
              <Choice key={mode.id} selected={draft.management.autonomyMode === mode.id} onSelect={() => update((now) => ({ ...now, management: { ...now.management, autonomyMode: mode.id as AutonomyMode } }))} title={mode.label} body={MODE_BODY[mode.id]} aside={method === "hosted-ai" ? <StatusMark item={chosen ?? mode} /> : mode.status === "planned" ? <StatusMark item={mode} /> : mode.requiresOnChainGrant ? <span className="shrink-0 text-xs whitespace-nowrap text-muted">Needs a grant you sign</span> : <span className="shrink-0 text-xs whitespace-nowrap text-muted">No grant</span>} quiet={method === "hosted-ai"} testid={`builder-mode-${mode.id}`} />
            ))}
          </div>
          <p className="mt-3 text-sm text-muted">Grant scopes, budgets and expiry are reviewed in <Link href="/strategies/agent" className={TEXT_LINK}>Agent configuration</Link>.</p>
        </section>
      ) : null}

      <p className="flex items-start gap-2 text-sm text-muted" data-testid="builder-monitoring" data-continuous={String(monitored)}>
        <span className="mt-2 size-1.5 shrink-0 rounded-full bg-line-strong" aria-hidden="true" />
        <span>
          Nothing watches your portfolio around the clock. An AI works while you run it, and a rule runs when its operator calls it.{" "}
          <Link href={docsHref("automation")} className={TEXT_LINK}>
            How automation works
          </Link>
        </span>
      </p>
    </div>
  );
}

/**
 * The Connect onboarding, shown in the "Bring your own AI" branch only. Read-only: three steps in plain words and
 * what this build's own Connect records say (tool counts by kind). Set-up itself happens on the Connect page.
 */
function ConnectOnboarding({ activatable, env }: { activatable: boolean; env: string }) {
  return (
    <div className="mt-4" data-testid="builder-connect">
      {activatable ? (
        <details className="rounded-control bg-subtle px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">Set up Sentinel Connect</summary>
          <div className="mt-4"><ConnectSetupFlow run={null} /></div>
          <Link href="/connect" className={TEXT_LINK} data-testid="builder-handoff-connect">Open Connect reference</Link>
        </details>
      ) : <p className="text-sm text-muted">{env === "mainnet" ? "Client setup is available on testnet." : "Connect is unavailable in this build."}</p>}
    </div>
  );
}
