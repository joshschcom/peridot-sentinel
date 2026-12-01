"use client";
/**
 * Step 2, Strategy: how each allocation should be run. Four ways to get a strategy (create a custom one in the
 * strategy wizard, pick one from Discover, import a strategy file, or hold), chosen per allocation where a template
 * applies to that asset. Categories without a template are listed as planned: they can be written into the plan and
 * cannot be activated.
 *
 * Nothing chosen here grants anything. The plan keeps a category and a content hash; the strategy wizard is where
 * the exact operation, budget and expiry are reviewed and signed.
 */
import { useRef, useState } from "react";
import { Button, cx } from "@/components/ui/core";
import { IconChevronDown } from "@/components/ui/icons";
import { Help } from "@/components/ui/tooltip";
import { handoff } from "@/lib/portfolio/capabilities";
import { percentText } from "@/lib/portfolio/plan";
import { type CheckedStrategy, IMPORT_LIMIT, parseStrategy, refusalHints } from "@/lib/strategy";
import { Glyph, HandoffLink, ROWS, StatusMark, TEXT_LINK } from "./bits";
import { type StepProps, assetOf, categoryOf, docsHref, itemOf, strategyKey, strategyOptions } from "./model";

export function StepStrategy({ draft, update, view, imported, go }: StepProps) {
  const modes = { custom: itemOf(view.strategyModes, "custom"), curated: itemOf(view.strategyModes, "curated"), import: itemOf(view.strategyModes, "import"), hold: itemOf(view.strategyModes, "hold") };
  const planned = view.strategyCategories.filter((category) => !category.activatable);

  if (draft.allocations.length === 0) {
    return (
      <p className="border-y border-line py-4 text-sm text-muted" data-testid="builder-strategy-empty">
        Choose your assets first.{" "}
        <button type="button" className={TEXT_LINK} onClick={() => go("1")}>
          Go to assets
        </button>
      </p>
    );
  }

  return (
    <div className="space-y-10">
      <section aria-labelledby="builder-per-asset" data-testid="builder-strategies">
        <h3 id="builder-per-asset" className="text-[0.9375rem] font-semibold">
          For each part of your plan
          <Help label="Strategy" topic="strategy" href={docsHref("strategies-and-sharing")}>
            A strategy is a set of rules for one job, like repaying a loan when it gets risky. It can act only inside limits you sign later.
          </Help>
        </h3>
        <ul className={cx("mt-3", ROWS)}>
          {draft.allocations.map((entry) => {
            const asset = assetOf(view, entry.assetId);
            if (!asset) return null;
            const options = strategyOptions(asset, view, imported);
            const key = strategyKey(entry.strategy);
            const category = categoryOf(view, entry.strategy);
            const groups = ["", "Available", "Imported", "Planned"] as const;
            return (
              <li key={entry.assetId} className="py-4" data-testid={`builder-strategy-row-${entry.assetId}`} data-strategy={key}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <Glyph symbol={asset.symbol} assetClass={asset.assetClass} size={32} muted={!asset.activatable} />
                    <div className="min-w-0">
                      <p className="text-[0.9375rem] font-medium">
                        {asset.symbol} <span className="num font-normal text-muted">· {percentText(entry.weightBps)}%</span>
                      </p>
                      <p className="truncate text-xs text-faint">{asset.label}</p>
                    </div>
                  </div>
                  <label className="relative block min-w-0 sm:w-64">
                    <span className="sr-only">Strategy for {asset.symbol}</span>
                    <select
                      className="h-11 w-full min-w-0 appearance-none truncate rounded-control border border-line-strong bg-bg pr-9 pl-3 text-[0.9375rem] font-medium outline-none focus:border-fg"
                      value={options.some((option) => option.key === key) ? key : "hold"}
                      onChange={(event) => {
                        const next = options.find((option) => option.key === event.target.value);
                        if (next) update((now) => ({ ...now, allocations: now.allocations.map((row) => (row.assetId === entry.assetId ? { ...row, strategy: next.strategy } : row)) }));
                      }}
                      data-testid={`builder-strategy-${entry.assetId}`}
                    >
                      {groups.map((group) => {
                        const list = options.filter((option) => option.group === group);
                        if (list.length === 0) return null;
                        const items = list.map((option) => (
                          <option key={option.key} value={option.key}>
                            {option.label}
                          </option>
                        ));
                        return group === "" ? items : (
                          <optgroup key={group} label={group === "Available" ? "Available on testnet" : group === "Planned" ? "Planned · cannot be activated" : "Imported on this device"}>
                            {items}
                          </optgroup>
                        );
                      })}
                    </select>
                    <IconChevronDown size={16} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted" />
                  </label>
                </div>
                {entry.strategy.choice === "hold" ? null : category ? (
                  <p className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem] text-muted sm:pl-11" data-testid={`builder-strategy-note-${entry.assetId}`}>
                    <StatusMark item={category} />
                    <span className="min-w-0">{category.reason}</span>
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-xs text-faint">A template is offered where it acts on that asset. Choosing one grants nothing.</p>
      </section>

      <section aria-labelledby="builder-ways" data-testid="builder-strategy-ways">
        <h3 id="builder-ways" className="text-[0.9375rem] font-semibold">
          Where strategies come from
        </h3>
        <ul className={cx("mt-3", ROWS)}>
          <Way title="Create a custom strategy" body={modes.custom?.reason ?? ""} item={modes.custom} action={modes.custom?.activatable ? <HandoffLink to={handoff("strategy")} label="Strategy wizard" /> : null} />
          <Way title="Pick from Discover" body={modes.curated?.reason ?? ""} item={modes.curated} action={modes.curated?.activatable ? <HandoffLink to={handoff("discover")} label="Discover" /> : null} />
          <li className="py-4" data-way="import">
            <ImportFile
              status={modes.import ? <StatusMark item={modes.import} /> : null}
              imported={imported}
              onLoaded={(canonical) => update((now) => now.imports.includes(canonical) ? now : { ...now, imports: [...now.imports, canonical] })}
              assignments={(strategy) => draft.allocations.flatMap((entry) => {
                const asset = assetOf(view, entry.assetId);
                if (!asset) return [];
                const option = strategyOptions(asset, view, [strategy]).find((item) => item.key === `import:${strategy.hash}`);
                return option ? [{
                  assetId: entry.assetId,
                  label: asset.symbol,
                  selected: strategyKey(entry.strategy) === option.key,
                  apply: () => update((now) => ({ ...now, allocations: now.allocations.map((row) => row.assetId === entry.assetId ? { ...row, strategy: option.strategy } : row) })),
                }] : [];
              })}
            />
          </li>
          <Way title="Hold without automation" body="Keep the asset. Nothing acts for you and nothing needs a grant." item={null} action={null} />
        </ul>
      </section>

      <section aria-labelledby="builder-planned" data-testid="builder-strategy-planned" data-count={planned.length}>
        <h3 id="builder-planned" className="text-[0.9375rem] font-semibold">
          Planned categories
        </h3>
        <p className="mt-1 text-sm text-muted">You can put these in a plan. None of them can be activated.</p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {planned.map((category) => (
            <li key={category.id} className="rounded-control border border-dashed border-line-strong px-3.5 py-3" data-planned={category.id}>
              <p className="flex items-center justify-between gap-3 text-sm font-medium text-muted">
                {category.label}
                <StatusMark item={category} />
              </p>
              <p className="mt-1 text-xs text-faint">{category.reason}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Way({ title, body, item, action }: { title: string; body: string; item: Parameters<typeof StatusMark>[0]["item"] | null | undefined; action: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.9375rem] font-medium">
          {title}
          {item ? <StatusMark item={item} /> : null}
        </p>
        <p className="mt-0.5 text-sm text-muted">{body}</p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </li>
  );
}

/**
 * Import a strategy file for planning. The text goes through the app's existing `parseStrategy` (the SDK's own
 * validator) and through nothing else. Imported text is untrusted: it is never rendered here, only its content hash.
 */
function ImportFile({ onLoaded, imported, assignments, status }: {
  onLoaded: (canonical: string) => void;
  imported: CheckedStrategy[];
  assignments: (strategy: CheckedStrategy) => { assetId: string; label: string; selected: boolean; apply: () => void }[];
  status: React.ReactNode;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [hints, setHints] = useState<string[]>([]);
  const [last, setLast] = useState<string | null>(null);
  const revision = useRef(0);
  const loadedStrategy = imported.find((entry) => entry.hash === last);
  const matches = loadedStrategy ? assignments(loadedStrategy) : [];
  const check = (source: string) => {
    const outcome = parseStrategy(source);
    if (outcome.ok) {
      if (imported.length >= 10 && !imported.some((entry) => entry.hash === outcome.strategy.hash)) {
        setError("This draft already contains ten strategy files");
        setLast(null);
        setHints([]);
        return;
      }
      onLoaded(outcome.strategy.canonical);
      setLast(outcome.strategy.hash);
      setError(null);
      setHints([]);
      setText("");
    } else {
      setError(outcome.error);
      setHints(refusalHints(source));
      setLast(null);
    }
  };
  const openFile = async (file?: File) => {
    if (!file) return;
    const current = ++revision.current;
    setError(null);
    setLast(null);
    setHints([]);
    if (file.size > IMPORT_LIMIT) {
      setError(`Choose a JSON file smaller than ${IMPORT_LIMIT.toLocaleString("en-US")} bytes`);
      return;
    }
    try {
      const source = await file.text();
      if (current === revision.current) check(source);
    } catch {
      if (current === revision.current) setError("The browser could not read this file. Paste its JSON below");
    }
  };
  return (
    <details className="group" data-testid="builder-import">
      <summary className="flex items-center justify-between gap-3" data-testid="builder-import-toggle">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.9375rem] font-medium">
            Import a strategy file
            {status}
          </span>
          <span className="mt-0.5 block text-sm text-muted">A compatible JSON strategy. It is checked in your browser and grants nothing.{imported.length > 0 ? ` ${imported.length} loaded on this device.` : ""}</span>
        </span>
        <IconChevronDown size={16} className="shrink-0 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-4 space-y-3">
        <label className="block text-sm">
          <span className="font-medium">Choose a JSON file</span>
          <input type="file" accept=".json,application/json" className="mt-2 block w-full text-sm file:mr-3 file:cursor-pointer file:rounded-full file:border file:border-line-strong file:bg-bg file:px-4 file:py-2 file:text-fg" data-testid="builder-import-file" onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void openFile(file);
          }} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Or paste strategy JSON</span>
          <textarea value={text} onChange={(event) => { revision.current++; setText(event.target.value); setError(null); setLast(null); }} rows={4} spellCheck={false} autoComplete="off" maxLength={IMPORT_LIMIT * 2} placeholder='{"schema":"peridot.strategy/v1", …}' className="mt-1.5 w-full min-w-0 rounded-control border border-line-strong bg-bg p-3 font-mono text-xs outline-none focus:border-fg" data-testid="builder-import-text" />
        </label>
        <Button variant="secondary" size="sm" disabled={text.trim() === ""} onClick={() => check(text)} data-testid="builder-import-submit">
          Check pasted JSON
        </Button>
        {last ? (
          <div className="space-y-2 text-sm" role="status" data-testid="builder-import-ok" data-hash={last}>
            <p className="font-medium">Loaded for planning. No authority was granted.</p>
            {matches.length === 0 ? <p className="text-muted">None of your selected assets supports this template. Return to Assets to change your mix.</p> :
              <div className="flex flex-wrap gap-2">{matches.map((target) => (
                <Button key={target.assetId} size="sm" variant="secondary" disabled={target.selected} onClick={target.apply} data-testid={`builder-apply-import-${target.assetId}`}>{target.selected ? "Assigned to" : "Use for"} {target.label}</Button>
              ))}</div>}
            <details><summary className="cursor-pointer text-xs text-muted">Template hash</summary><p className="mt-1 break-all font-mono text-xs">{last}</p></details>
          </div>
        ) : null}
        {error ? (
          <div className="rounded-control border border-danger bg-danger-soft p-3.5 text-sm" role="alert" data-testid="builder-import-error">
            <p className="font-medium">Not loaded: {error}.</p>
            {hints.length > 0 ? (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-muted">
                {hints.map((hint) => (
                  <li key={hint}>{hint}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        <p className="text-xs text-faint">At most {IMPORT_LIMIT.toLocaleString("en-US")} characters. The file is not uploaded anywhere.</p>
      </div>
    </details>
  );
}
