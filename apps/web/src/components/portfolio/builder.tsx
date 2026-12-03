"use client";
/**
 * The Portfolio Builder (/portfolio/create): a planning flow in seven steps, with the plan drawn live next to it.
 *
 * Plan versus execute, the rule everything here follows:
 *   - Planning is complete and open to everyone, with or without a wallet. The draft lives on this device.
 *   - This component, and everything under src/components/portfolio, builds no transaction and asks no wallet to
 *     sign or send anything. Where a part of the plan can run today, the Builder LINKS to the existing page that
 *     does it (account creation, Earn, the strategy wizard, Connect, Trade), and the person reviews and signs there.
 *   - Everything else is shown as planned or read-only: it can be saved in the plan and cannot be activated.
 *
 * The step is in the URL (`?step=1` … `?step=7`), so every step can be linked, reloaded and tested. Steps stay
 * mounted only while shown; what was entered lives in the draft, so moving between steps loses nothing.
 */
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, ButtonLink, cx } from "@/components/ui/core";
import { useEnvironment } from "@/hooks/use-environment";
import { parseAppEnvironment } from "@/lib/network-selection";
import { CAPABILITIES } from "@/lib/portfolio/capabilities";
import { type PortfolioDraft, allocationProblem, emptyDraft, evaluatePortfolioFeasibility, optInProblem, parseMoney, toPortfolioConfig } from "@/lib/portfolio/plan";
import { type CheckedStrategy, parseStrategy } from "@/lib/strategy";
import { BUILDER_STEPS, type BuilderStepId, type StepProps, isStepId } from "./model";
import { clearDeviceDraft, readDeviceDraft, saveDeviceDraft, saveDeviceStep } from "@/lib/portfolio/device-draft";
import { DraftPlanner } from "./draft-planner";
import { StepActivation } from "./step-activation";
import { StepAssets } from "./step-assets";
import { MonitoringPreferences, alphaProblem } from "./research-preferences";
import { StepAutomation } from "./step-automation";
import { StepFunding } from "./step-funding";
import { StepManagement } from "./step-management";
import { StepReview } from "./step-review";
import { StepStrategy } from "./step-strategy";
import { PlanSummary, StepPreview } from "./summary";

/** One draft per network on this device. It holds the plan only: no address, no key, nothing a wallet gave. */
const newSeed = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

export function PortfolioBuilder({ art = {} }: { art?: StepProps["art"] }) {
  const { env } = useEnvironment();
  const sessionDrafts = useRef<Partial<Record<PortfolioDraft["environment"], PortfolioDraft>>>({});
  return <NetworkBuilder key={env} env={env} art={art} sessionDrafts={sessionDrafts.current} />;
}

function NetworkBuilder({ env, art = {}, sessionDrafts }: {
  env: PortfolioDraft["environment"];
  art: StepProps["art"];
  sessionDrafts: Partial<Record<PortfolioDraft["environment"], PortfolioDraft>>;
}) {
  const params = useSearchParams();
  const { locked, setEnv } = useEnvironment();
  const requested = params.get("step");
  const step: BuilderStepId = isStepId(requested) ? requested : "1";
  const at = BUILDER_STEPS.findIndex((entry) => entry.id === step);
  const current = BUILDER_STEPS[at]!;
  const view = CAPABILITIES[env];

  const [draft, setDraft] = useState<PortfolioDraft>(() => emptyDraft(env));
  // "loading" until the device's storage has been read; the page renders an empty plan meanwhile and never waits.
  const [storage, setStorage] = useState<"loading" | "empty" | "restored" | "saved" | "unavailable">("loading");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const dirty = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let restored: PortfolioDraft | null = sessionDrafts[env] ?? null;
    let available = true;
    try {
      restored ??= readDeviceDraft(window.localStorage, env);
    } catch {
      available = false;
      restored = sessionDrafts[env] ?? null;
    }
    setDraft(restored ?? emptyDraft(env, newSeed()));
    setStorage(!available || sessionDrafts[env] ? "unavailable" : restored ? "restored" : "empty");
  }, [env, sessionDrafts]);

  const persist = useCallback((next: PortfolioDraft): boolean => {
    try {
      saveDeviceDraft(window.localStorage, next);
      delete sessionDrafts[next.environment];
      return true;
    } catch {
      sessionDrafts[next.environment] = next;
      return false;
    }
  }, [sessionDrafts]);

  // Every change is kept on the device as it is made. Without storage the Builder works the same for this visit.
  useEffect(() => {
    if (storage === "loading" || !dirty.current) return;
    setStorage(persist(draft) ? "saved" : "unavailable");
  }, [draft, storage, persist]);

  const update = useCallback<StepProps["update"]>((change) => {
    setSavedAt(null);
    dirty.current = true;
    setDraft((now) => change(now));
  }, []);
  useEffect(() => {
    if (storage !== "saved" && storage !== "restored") return;
    const url = new URL(window.location.href);
    const active = parseAppEnvironment(url.searchParams.get("env"));
    const target = url.searchParams.get("step");
    if ((!locked && active && active !== env) || step !== (isStepId(target) ? target : "1")) return;
    try { saveDeviceStep(window.localStorage, env, step); } catch { /* In-memory navigation still works. */ }
  }, [env, locked, step, storage]);

  const go = useCallback((next: BuilderStepId, ruleAsset?: string) => {
    const query = new URLSearchParams(window.location.search);
    query.delete("assistant");
    query.set("step", next);
    if (next === "3" && ruleAsset) query.set("ruleAsset", ruleAsset);
    else query.delete("ruleAsset");
    window.history.pushState(null, "", `${window.location.pathname}?${query.toString()}`);
    window.scrollTo({ top: 0 });
  }, []);
  // After a step change the heading takes focus, so a screen reader announces where the person is.
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current) heading.current?.focus({ preventScroll: true });
    mounted.current = true;
  }, [step]);

  const save = () => {
    dirty.current = true;
    const ok = persist(draft);
    setStorage(ok ? "saved" : "unavailable");
    if (ok) {
      try { saveDeviceStep(window.localStorage, env, step); } catch { /* The draft itself is already saved. */ }
    }
    setSavedAt(ok ? new Date().toISOString() : null);
    return ok;
  };
  const startOver = () => {
    try {
      clearDeviceDraft(window.localStorage, env);
    } catch {
      // Nothing was stored, so there is nothing to clear.
    }
    dirty.current = false;
    delete sessionDrafts[env];
    setDraft(emptyDraft(env, newSeed()));
    setStorage((now) => (now === "unavailable" ? now : "empty"));
    setSavedAt(null);
    setConfirmReset(false);
    go("1");
  };

  const imported = useMemo(() => draft.imports.flatMap((text): CheckedStrategy[] => { const parsed = parseStrategy(text); return parsed.ok ? [parsed.strategy] : []; }), [draft.imports]);
  const plan = useMemo(() => toPortfolioConfig(draft), [draft]);
  const feasibility = useMemo(() => (plan.ok ? evaluatePortfolioFeasibility(plan.config, env) : null), [plan, env]);
  const mainnet = env === "mainnet";
  const testnetWallet = CAPABILITIES.testnet.funding.some(rail => rail.id === "wallet" && rail.activatable);
  const switchToTestnet = mainnet && !locked && testnetWallet && storage !== "loading" ? () => {
    if ((!dirty.current && !sessionDrafts[env]) || save()) setEnv("testnet");
  } : undefined;
  const title = mainnet && step === "6" ? "Plan your funding." : mainnet && step === "7" ? "Finish your draft." : current.title;
  let direction: string = current.line;
  if (step === "1") {
    direction = mainnet
      ? "Plan an allocation without a wallet. Public mainnet funding and activation are closed."
      : testnetWallet ? "Build a portfolio with test tokens. Supported actions have a separate wallet review."
        : "Plan an allocation with test tokens. Wallet funding is unavailable in this build.";
  } else if (mainnet && step === "6") {
    direction = "Choose a preferred source for your draft. Public deposits are closed on X Layer mainnet.";
  } else if (mainnet && step === "7") {
    direction = "Save your mainnet plan on this device. You can reopen it from Portfolio.";
  }
  const props: StepProps = { art, draft, update, env, view, plan, feasibility, imported, go };

  const blocked = step === "1" ? (allocationProblem(draft) ?? (draft.targetAmount !== "" && parseMoney(draft.targetAmount) === null ? "Enter a valid budget or leave it blank." : null)) : step === "3" ? (optInProblem(draft.automation) ?? alphaProblem(draft.alpha)) : step === "5" && !plan.ok ? plan.error : null;
  const previous = at > 0 ? BUILDER_STEPS[at - 1]! : null;
  const following = at < BUILDER_STEPS.length - 1 ? BUILDER_STEPS[at + 1]! : null;

  if (params.get("assistant") === "draft") return <DraftPlanner key={env} environment={env} restoring={storage === "loading"} existing={storage === "restored" || storage === "saved" || dirty.current} onClose={() => go(step)} onApply={(next) => { update(() => next); go("5"); }} />;

  const mobilePreview = step !== "1" && step !== "5" ? (
    <details key={step} className="mt-4 rounded-control border border-line bg-surface text-sm lg:hidden">
      <summary className="cursor-pointer px-3 py-2.5 font-medium">View {current.label.toLowerCase()} preview</summary>
      <StepPreview {...props} step={step} />
    </details>
  ) : null;

  return (
    <div className="grid items-start gap-x-10 gap-y-6 pb-32 lg:grid-cols-[minmax(0,1.65fr)_minmax(17rem,.9fr)] lg:pb-6 xl:gap-x-16" data-testid="portfolio-builder" data-step={step} data-step-key={current.key} data-env={env} data-storage={storage} data-plan={plan.ok ? "valid" : "incomplete"} data-plan-hash={plan.ok ? plan.hash : ""}>
      <div className="min-w-0">
        <header className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className={cx("text-[0.9375rem] font-medium text-muted",step === "2" && "max-sm:[@media(max-height:640px)]:sr-only")}>Portfolio Builder</p>
            {step === "2" && <label className="hidden max-sm:[@media(max-height:640px)]:block">
              <span className="sr-only">Portfolio Builder step</span>
              <select aria-label="Portfolio Builder step" data-testid="builder-compact-step" className="h-11 max-w-full rounded-control border border-line bg-surface px-2 text-sm font-medium" value={step} onChange={event=>{if(isStepId(event.target.value)) go(event.target.value);}}>
                {BUILDER_STEPS.map(item=><option key={item.id} value={item.id}>{item.id} of {BUILDER_STEPS.length} · {item.label}</option>)}
              </select>
            </label>}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {confirmReset ? (
              <>
                <Button variant="ghost" size="sm" onClick={() => setConfirmReset(false)} data-testid="builder-start-over-cancel">
                  Keep it
                </Button>
                <Button variant="danger" size="sm" onClick={startOver} data-testid="builder-start-over-confirm">
                  Clear the draft
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" size="sm" onClick={() => setConfirmReset(true)} data-testid="builder-start-over">
                  Start over
                </Button>
                <ButtonLink href="/portfolio" variant="ghost" size="sm" data-testid="builder-close">
                  Close
                </ButtonLink>
              </>
            )}
          </div>
        </header>

        <nav aria-label="Steps" className={step === "2" ? "mt-2 sm:mt-5 max-sm:[@media(max-height:640px)]:hidden" : "mt-5"}>
          <p className="num text-[0.8125rem] text-muted sm:hidden" data-testid="builder-progress-text">
            Step {at + 1} of {BUILDER_STEPS.length} · <span className="font-medium text-fg">{current.label}</span>
          </p>
          <ol className="mt-2.5 grid grid-cols-7 gap-1.5 sm:mt-0 sm:gap-2" data-testid="builder-steps">
            {BUILDER_STEPS.map((entry, index) => (
              <li key={entry.id}>
                <button type="button" onClick={() => go(entry.id)} aria-current={step === entry.id ? "step" : undefined} aria-label={`Step ${index + 1} of ${BUILDER_STEPS.length}: ${entry.label}`} className="flex min-h-11 w-full flex-col justify-center py-1 text-left" data-testid={`builder-step-${entry.id}`}>
                  <span className={cx("block h-0.5 w-full rounded-full", at >= index ? "bg-fg" : "bg-line")} aria-hidden="true" />
                  <span className={cx("mt-2.5 hidden truncate text-[0.8125rem] sm:block", step === entry.id ? "font-medium text-fg" : "text-muted")} aria-hidden="true">
                    {entry.label}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <section className={step === "2" ? "mt-1.5 sm:mt-5" : "mt-5"} aria-labelledby="builder-step-title" data-testid={`builder-step-root-${current.key}`}>
          <h1 id="builder-step-title" ref={heading} tabIndex={-1} className="title outline-none">
            {title}
          </h1>
          <p className={cx("mt-1 text-sm text-muted",step === "2" && "max-sm:[@media(max-height:640px)]:sr-only")}>{direction}</p>
          {step === "1" && <div className="flex flex-wrap items-center gap-x-5">
            {switchToTestnet && <button onClick={switchToTestnet} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4" data-testid="builder-start-testnet">Try the testnet demo</button>}
            <button className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4" onClick={() => { const url = new URL(location.href); url.searchParams.set("assistant","draft"); history.pushState(null,"",url); }}>Build with Sentinel AI</button></div>}

          {(step === "1" || step === "5") && draft.allocations.length > 0 ? (
            <div className="mt-5 rounded-card border border-line bg-surface p-3 lg:hidden">
              <PlanSummary draft={draft} view={view} env={env} compact />
            </div>
          ) : step !== "1" && step !== "2" && step !== "5" ? mobilePreview : null}

          <div className={step === "2" ? "mt-2 sm:mt-7 max-sm:[@media(max-height:640px)]:mt-0" : "mt-7"}>
            {step === "1" ? <StepAssets {...props} /> : null}
            {step === "2" ? <StepStrategy {...props} requestedProfile={params.get("template")} /> : null}
            {step === "3" ? <StepAutomation {...props} /> : null}
            {step === "4" ? <div className="space-y-10"><StepManagement {...props} /><MonitoringPreferences {...props} /></div> : null}
            {step === "5" ? <StepReview {...props} reviewArt={art?.["product-portfolio"]} onSave={save} savedAt={savedAt} storage={storage} /> : null}
            {step === "6" ? <StepFunding {...props} /> : null}
            {step === "7" ? <StepActivation {...props} switchToTestnet={switchToTestnet} /> : null}
          </div>
          {step === "2" && mobilePreview}
        </section>

        <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:sticky lg:inset-x-auto lg:bottom-0 lg:mt-7 lg:rounded-t-card lg:border lg:px-4">
          {blocked ? (
            <p className="mb-3 text-sm text-muted sm:text-right" id="builder-blocked" data-testid="builder-blocked">
              {blocked}
            </p>
          ) : null}
          <div className="flex items-center justify-between gap-3">
            {previous ? (
              <Button variant="secondary" onClick={() => go(previous.id)} data-testid="builder-back">
                Back
              </Button>
            ) : (
              <span />
            )}
            {following ? (
              <Button variant={step === "5" ? "secondary" : "primary"} onClick={() => go(following.id)} disabled={blocked !== null} aria-describedby={blocked ? "builder-blocked" : undefined} data-testid="builder-next">
                {mainnet && step === "6" ? "Review draft" : "Continue"} <span aria-hidden="true">→</span>
              </Button>
            ) : mainnet && plan.ok && !savedAt ? (
              <Button onClick={save} disabled={storage === "loading"} data-testid="builder-finish-save">Save draft</Button>
            ) : (
              <ButtonLink href="/portfolio" variant={savedAt ? "primary" : "secondary"} data-testid="builder-done">
                Back to Portfolio
              </ButtonLink>
            )}
          </div>
          {step === "7" && mainnet && savedAt && <p role="status" className="mt-2 text-sm text-muted">Mainnet draft saved on this device.</p>}
          {storage === "unavailable" && <p role="status" className="mt-2 text-sm text-warning">This browser couldn’t save your draft. Leaving the Builder may lose your changes.</p>}
          <p className="mt-2 hidden text-xs text-faint lg:block" data-testid="builder-storage-note">
            {storage === "unavailable" ? "" : storage === "loading" ? "Looking for a draft on this device…" : "Your draft is kept on this device only."}
          </p>
        </footer>
      </div>

      <aside className="hidden min-w-0 overflow-hidden rounded-widget border border-line bg-surface lg:sticky lg:top-20 lg:block lg:self-start" aria-label="Your plan">
        {step === "1" ? <div className="p-6"><PlanSummary draft={draft} view={view} env={env} art={art?.["product-portfolio"]} /></div> : <StepPreview {...props} step={step} />}
      </aside>
    </div>
  );
}
