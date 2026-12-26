import { OUTCOME_DAYS } from "@/lib/outcomes/daily-outcomes";
import {
  outcomeCosts,
  type CostTotals,
  type OutcomeCosts,
} from "@/lib/outcomes/outcome-costs";
import { getDataSource, isDemoMode, type CallOutcome } from "@/lib/runs";
import { OUTCOME_LABELS } from "@/lib/runs/outcome";
import { formatCost } from "../runs/format";

export function CostSection({ children }: { children: React.ReactNode }) {
  return (
    <section className="mt-10 text-sm tabular-nums">
      <h2 className="mb-2 font-medium text-foreground/60">
        Cost per outcome, last {OUTCOME_DAYS} days
      </h2>
      <p className="mb-3 font-medium">
        {isDemoMode()
          ? "With real praxis-telefon calls, these figures cover language model calls only: it records no cost for speech recognition or synthesis, so real cost per outcome is higher than shown. The made-up demo costs do include both."
          : "These figures cover language model calls only. praxis-telefon records no cost for speech recognition or synthesis, so real cost per outcome is higher than shown."}
      </p>
      {children}
    </section>
  );
}

export async function CostByOutcome({
  calls,
  now,
}: {
  calls: CallOutcome[];
  now: Date;
}) {
  let costs: OutcomeCosts;
  try {
    const ids = calls.map((call) => call.runId);
    costs = outcomeCosts(calls, await getDataSource().getRunCosts(ids), now);
  } catch (error) {
    // Keep the outcomes above usable, and never show a partial total.
    console.error("Could not compute cost per outcome", error);
    return (
      <CostSection>
        <p className="text-red-700 dark:text-red-400">
          Could not load costs. Check the server logs for details.
        </p>
      </CostSection>
    );
  }

  const { rows, total } = costs;
  const all = total.calls + total.unpricedCalls;
  return (
    <CostSection>
      <p
        className={`mb-3 ${total.unpricedCalls ? "text-amber-700 dark:text-amber-400" : "text-foreground/60"}`}
      >
        {total.unpricedCalls === 0
          ? `All ${all} calls have a recorded cost.`
          : `${total.unpricedCalls} of ${all} calls ${total.unpricedCalls === 1 ? "has" : "have"} no recorded cost and ${total.unpricedCalls === 1 ? "is" : "are"} excluded from the calls, spend and cost per call below.`}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-right">
          <thead className="border-b border-foreground/20 text-foreground/60">
            <tr>
              <th scope="col" className="py-2 pr-4 text-left font-medium">
                Outcome
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Total spend
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Calls
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Cost per call
              </th>
              <th scope="col" className="py-2 font-medium">
                Excluded (no cost)
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-foreground/10">
            {rows.toReversed().map((row) => (
              <CostRow
                key={row.outcome}
                label={OUTCOME_LABELS[row.outcome]}
                totals={row}
              />
            ))}
          </tbody>
          <tfoot className="border-t border-foreground/20 font-medium">
            <CostRow label="All outcomes" totals={total} />
          </tfoot>
        </table>
      </div>
      <p className="mt-2 text-xs text-foreground/60">
        A call&apos;s cost is the sum of what its steps report. A step that
        reports none adds nothing.
      </p>
    </CostSection>
  );
}

function CostRow({ label, totals }: { label: string; totals: CostTotals }) {
  return (
    <tr>
      <th scope="row" className="py-2 pr-4 text-left font-normal whitespace-nowrap">
        {label}
      </th>
      <td className="py-2 pr-4">{formatCost(totals.spentUsd)}</td>
      <td className="py-2 pr-4">{totals.calls}</td>
      <td className="py-2 pr-4">{formatCost(totals.perCallUsd)}</td>
      <td className="py-2">{totals.unpricedCalls}</td>
    </tr>
  );
}
