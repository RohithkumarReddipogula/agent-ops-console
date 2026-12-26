import type { Run } from "../runs/types.ts";

export interface AgentDaySpend {
  agentName: string;
  /** UTC, YYYY-MM-DD */
  day: string;
  spentUsd: number;
  runCount: number;
  /** Runs with no reported cost, so `spentUsd` may be an undercount */
  unpricedRunCount: number;
}

export interface BudgetRow extends AgentDaySpend {
  /** null when the agent has no configured budget */
  budgetUsd: number | null;
  isOver: boolean;
}

export function utcDay(time: string | Date): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** Totals run costs per agent per day. A run counts on the day it started. */
export function dailySpend(runs: Run[]): AgentDaySpend[] {
  const totals = new Map<string, AgentDaySpend>();
  for (const run of runs) {
    const day = utcDay(run.startTime);
    const key = JSON.stringify([run.agentName, day]);
    let total = totals.get(key);
    if (!total) {
      total = {
        agentName: run.agentName,
        day,
        spentUsd: 0,
        runCount: 0,
        unpricedRunCount: 0,
      };
      totals.set(key, total);
    }
    total.runCount += 1;
    if (run.totalCostUsd === null) total.unpricedRunCount += 1;
    else total.spentUsd += run.totalCostUsd;
  }
  return [...totals.values()];
}

// Compare in whole nano-dollars, so float error in a sum can't flag an agent.
const nanoUsd = (usd: number) => Math.round(usd * 1e9);

/**
 * One row per agent that has a budget or ran on `day`. Over-budget agents come
 * first, then by name. Spending exactly the budget is not over.
 */
export function budgetRows(
  runs: Run[],
  budgets: Record<string, number>,
  day: string,
): BudgetRow[] {
  const spent = new Map(
    dailySpend(runs)
      .filter((s) => s.day === day)
      .map((s) => [s.agentName, s]),
  );
  const agents = new Set([...Object.keys(budgets), ...spent.keys()]);

  return [...agents]
    .map((agentName): BudgetRow => {
      const spend = spent.get(agentName) ?? {
        agentName,
        day,
        spentUsd: 0,
        runCount: 0,
        unpricedRunCount: 0,
      };
      // Own keys only: an agent could be named "constructor".
      const budgetUsd = Object.hasOwn(budgets, agentName)
        ? budgets[agentName]
        : null;
      if (budgetUsd !== null && !(Number.isFinite(budgetUsd) && budgetUsd >= 0)) {
        throw new Error(`Invalid daily budget for "${agentName}": ${budgetUsd}`);
      }
      const isOver =
        budgetUsd !== null && nanoUsd(spend.spentUsd) > nanoUsd(budgetUsd);
      return { ...spend, budgetUsd, isOver };
    })
    .sort(
      (a, b) =>
        Number(b.isOver) - Number(a.isOver) ||
        a.agentName.localeCompare(b.agentName),
    );
}
