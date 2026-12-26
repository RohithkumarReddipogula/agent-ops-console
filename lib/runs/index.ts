import "server-only";
import { LangfuseClient } from "@langfuse/client";
import { dailyBudgetsUsd } from "../../budgets.config.ts";
import { demoBudgetsUsd } from "./demo-data.ts";
import { DemoDataSource, newDemoState, type DemoState } from "./demo-source.ts";
import { LangfuseDataSource } from "./langfuse-source.ts";
import { dataSourceKind } from "./source-kind.ts";
import type { DataSource } from "./types.ts";

export type {
  CallOutcome,
  DataSource,
  ContextLine,
  Escalation,
  EscalationEvent,
  HandoverEvent,
  MessageEvent,
  Outcome,
  ReviewDecision,
  Run,
  RunDetail,
  RunsPage,
  RunStatus,
  Step,
  Verdict,
} from "./types.ts";

// On globalThis so that pages and server actions, which can be bundled apart,
// see the same demo review decisions.
const shared = globalThis as typeof globalThis & { demoState?: DemoState };

export function isDemoMode(): boolean {
  return dataSourceKind(process.env) === "demo";
}

/** Daily budgets for whichever agents the data source reports. */
export function getDailyBudgets(): Record<string, number> {
  return isDemoMode() ? demoBudgetsUsd : dailyBudgetsUsd;
}

export function getDataSource(): DataSource {
  const kind = dataSourceKind(process.env);
  if (kind === "demo") {
    return new DemoDataSource((shared.demoState ??= newDemoState()));
  }
  if (kind !== "langfuse") {
    throw new Error(
      `Unsupported DATA_SOURCE "${kind}". Use "langfuse" or "demo".`,
    );
  }

  const missing = ["LANGFUSE_PUBLIC_KEY", "LANGFUSE_SECRET_KEY"].filter(
    (name) => !process.env[name],
  );
  if (missing.length) {
    throw new Error(`Missing environment variables: ${missing.join(", ")}`);
  }

  // The client reads the keys and LANGFUSE_BASE_URL from the environment.
  const { observations, scores } = new LangfuseClient().api;
  return new LangfuseDataSource(observations, scores);
}
