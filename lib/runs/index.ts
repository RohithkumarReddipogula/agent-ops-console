import "server-only";
import { LangfuseClient } from "@langfuse/client";
import { LangfuseDataSource } from "./langfuse-source";
import type { DataSource } from "./types";

export type {
  DataSource,
  ContextLine,
  Escalation,
  EscalationEvent,
  HandoverEvent,
  MessageEvent,
  ReviewDecision,
  Run,
  RunDetail,
  RunsPage,
  RunStatus,
  Step,
  Verdict,
} from "./types";

export function getDataSource(): DataSource {
  const kind = process.env.DATA_SOURCE || "langfuse";
  if (kind !== "langfuse") {
    // A synthetic implementation of DataSource plugs in here.
    throw new Error(`Unsupported DATA_SOURCE "${kind}". Use "langfuse".`);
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
