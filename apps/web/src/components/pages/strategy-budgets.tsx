"use client";
/**
 * Per-grant budgets. Moved from the Portfolio overview to Strategies in run 10: the overview keeps the balance and
 * the list of active strategies, and the grant-by-grant ceiling table sits with the strategies it belongs to.
 */
import { Help } from "@/components/ui/tooltip";
import { ACTIVE_STATUS_LABEL, useActiveStrategies } from "@/components/domain/strategy-bits";
import { ExampleTag } from "@/components/ui/core";
import { IconChevronDown } from "@/components/ui/icons";

/**
 * Capital a strategy may still move. These are the contracts' own numbers: the budget left on each grant, and the
 * most that could move right now given the funds actually in the account. It is an upper bound, not a forecast.
 * One quiet disclosure under the list of strategies: the list already shows what is left, this adds what is usable.
 */
export function Budgets({ market }: { market?: string } = {}) {
  const active = useActiveStrategies();
  const rows = market ? active.strategies.filter((entry) => entry.id.startsWith(`v1:${market}:`)) : active.strategies;
  if (active.loading || rows.length === 0) return null;
  return (
    <details id="budgets" className="group scroll-mt-28 text-sm" data-testid="strategy-budgets">
      <summary className="inline-flex min-h-9 items-center gap-1.5 font-medium text-muted hover:text-fg">
        Usable right now, per grant <IconChevronDown size={14} className="transition-transform group-open:rotate-180" />
        {rows.some((entry) => entry.example) ? <ExampleTag className="ml-1" /> : null}
      </summary>
      <ul className="mt-1 divide-y divide-line border-y border-line">
        {rows.map((entry) => (
          <li key={entry.id} className="flex items-start justify-between gap-4 py-3.5" data-budget-row={entry.id}>
            <div className="min-w-0">
              <p className="font-medium">{entry.title}</p>
              <p className="mt-0.5 text-[0.8125rem] text-faint">
                {entry.accountKind.replace("Sentinel account ", "")} · ends {entry.expires}
              </p>
            </div>
            <div className="num shrink-0 text-right">
              <p className="font-medium">{entry.status !== "active" ? <span className="font-normal text-faint">{ACTIVE_STATUS_LABEL[entry.status]}</span> : (entry.usableNow ?? <span className="font-normal text-faint">Not derivable</span>)}</p>
              <p className="mt-0.5 text-[0.8125rem] text-faint">
                of {entry.budgetLeft} left
                {entry.budgetOf ? ` (granted ${entry.budgetOf})` : ""}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 max-w-2xl text-[0.8125rem] text-faint">
        Remaining budget<Help label="Remaining budget" href="/docs/automation#enforced">This is how much the operator can still use before the grant runs out.</Help> limits what an operator can spend. &quot;Usable right now&quot; is the smallest of the budget left and the funds the grant can spend: for a repayment, idle funds and outstanding debt once the trigger is met; for a swap, the per-swap limit and the idle input token. The granted amount is shown only when the grant&apos;s event is in the blocks this app has read.
      </p>
    </details>
  );
}
