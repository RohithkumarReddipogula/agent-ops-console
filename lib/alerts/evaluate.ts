import { OUTCOME_LABELS, OUTCOMES } from "../runs/outcome.ts";
import type { CallOutcome, Outcome, Run } from "../runs/types.ts";
import { budgetRows, utcDay } from "../spend/daily-spend.ts";

export type AlertRule =
  /** An agent has spent more than its daily budget */
  | { kind: "over_budget" }
  /** One outcome's share of the day's calls is above a threshold */
  | {
      kind: "outcome_rate";
      outcome: Outcome;
      /** A share from 0 to 1; exactly this much does not fire */
      above: number;
      /** Don't judge a day with fewer calls than this */
      minCalls: number;
    };

export interface Alert {
  /** The same for as long as the same thing is wrong on the same day */
  key: string;
  kind: AlertRule["kind"];
  /** UTC, YYYY-MM-DD */
  day: string;
  message: string;
}

function validate(rule: AlertRule): void {
  if (rule.kind === "over_budget") return;
  if (
    rule.kind !== "outcome_rate" ||
    !OUTCOMES.includes(rule.outcome) ||
    !(rule.above >= 0 && rule.above < 1) ||
    !(Number.isInteger(rule.minCalls) && rule.minCalls >= 1)
  ) {
    throw new Error(`Invalid alert rule: ${JSON.stringify(rule)}`);
  }
}

const percent = (share: number) => `${Math.round(share * 1000) / 10}%`;

export function overBudgetAlerts(
  runs: Run[],
  budgets: Record<string, number>,
  day: string,
): Alert[] {
  return budgetRows(runs, budgets, day)
    .filter((row) => row.isOver)
    .map((row) => ({
      key: JSON.stringify([day, "over_budget", row.agentName]),
      kind: "over_budget",
      day,
      message: `${row.agentName} is over its daily budget: $${row.spentUsd.toFixed(4)} spent of $${row.budgetUsd!.toFixed(4)}`,
    }));
}

export function outcomeRateAlerts(
  calls: CallOutcome[],
  rules: AlertRule[],
  day: string,
): Alert[] {
  const today = calls.filter((call) => utcDay(call.time) === day);
  return rules.flatMap((rule): Alert[] => {
    validate(rule);
    if (rule.kind !== "outcome_rate" || today.length < rule.minCalls) return [];
    const count = today.filter((c) => c.outcome === rule.outcome).length;
    const share = count / today.length;
    if (share <= rule.above) return [];
    return [
      {
        key: JSON.stringify([day, rule.kind, rule.outcome, rule.above]),
        kind: rule.kind,
        day,
        message: `${OUTCOME_LABELS[rule.outcome]} rate is ${percent(share)} today (${count} of ${today.length} calls), above ${percent(rule.above)}`,
      },
    ];
  });
}
