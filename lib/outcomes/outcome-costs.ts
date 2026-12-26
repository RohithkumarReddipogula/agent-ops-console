import { OUTCOMES } from "../runs/outcome.ts";
import type { CallOutcome, Outcome } from "../runs/types.ts";
import { utcDay } from "../spend/daily-spend.ts";
import { dailyOutcomes, OUTCOME_DAYS } from "./daily-outcomes.ts";

export interface CostTotals {
  /** Calls with a recorded cost: what `spentUsd` and `perCallUsd` cover */
  calls: number;
  /** Calls left out because they have no recorded cost */
  unpricedCalls: number;
  /** null when no call has a recorded cost */
  spentUsd: number | null;
  perCallUsd: number | null;
}

export interface OutcomeCosts {
  /** One row per outcome, including those without calls */
  rows: (CostTotals & { outcome: Outcome })[];
  total: CostTotals;
}

function totals(costs: (number | null)[]): CostTotals {
  const priced = costs.filter((c) => c !== null);
  const spentUsd = priced.length ? priced.reduce((sum, c) => sum + c, 0) : null;
  return {
    calls: priced.length,
    unpricedCalls: costs.length - priced.length,
    spentUsd,
    perCallUsd: spentUsd === null ? null : spentUsd / priced.length,
  };
}

/**
 * Spend per outcome over the same window as `dailyOutcomes`. A call counts if
 * its outcome was recorded in the window, with its whole cost. `costs` is by
 * run id; a run that is missing has no recorded cost.
 */
export function outcomeCosts(
  calls: CallOutcome[],
  costs: Map<string, number | null>,
  now: Date,
  days = OUTCOME_DAYS,
): OutcomeCosts {
  const window = new Set(dailyOutcomes([], now, days).map((d) => d.day));
  const included = calls.filter((call) => window.has(utcDay(call.time)));
  const costOf = (call: CallOutcome) => costs.get(call.runId) ?? null;
  return {
    rows: OUTCOMES.map((outcome) => ({
      outcome,
      ...totals(included.filter((c) => c.outcome === outcome).map(costOf)),
    })),
    total: totals(included.map(costOf)),
  };
}
