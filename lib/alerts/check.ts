import type { DataSource } from "../runs/types.ts";
import { utcDay } from "../spend/daily-spend.ts";
import {
  outcomeRateAlerts,
  overBudgetAlerts,
  type Alert,
  type AlertRule,
} from "./evaluate.ts";

export interface AlertCheck {
  alerts: Alert[];
  /** Some rules could not be evaluated, so `alerts` may be missing some */
  failed: boolean;
}

/** Evaluates the rules for the UTC day of `now`, reading only what they need. */
export async function checkAlerts(
  source: () => DataSource,
  rules: AlertRule[],
  budgets: Record<string, number>,
  now: Date = new Date(),
): Promise<AlertCheck> {
  const day = utcDay(now);
  const since = `${day}T00:00:00.000Z`;
  const has = (kind: AlertRule["kind"]) => rules.some((r) => r.kind === kind);

  // Apart, so that one kind failing doesn't hide the other's alerts.
  const results = await Promise.allSettled([
    (async () =>
      has("over_budget")
        ? overBudgetAlerts(await source().getRunsSince(since), budgets, day)
        : [])(),
    (async () =>
      has("outcome_rate")
        ? outcomeRateAlerts(await source().getOutcomes(since), rules, day)
        : [])(),
  ]);

  for (const result of results) {
    if (result.status === "rejected") {
      console.error("Could not check alerts", result.reason);
    }
  }
  return {
    alerts: results.flatMap((r) => (r.status === "fulfilled" ? r.value : [])),
    failed: results.some((r) => r.status === "rejected"),
  };
}
