import type { AlertRule } from "./lib/alerts/evaluate.ts";

/**
 * What to alert on. Rules look at the current UTC day.
 * Budgets for `over_budget` are in budgets.config.ts.
 */
export const alertRules: AlertRule[] = [
  { kind: "over_budget" },
  // More than 20% of today's calls handed over, once there are 10 to judge by.
  { kind: "outcome_rate", outcome: "handover", above: 0.2, minCalls: 10 },
];
