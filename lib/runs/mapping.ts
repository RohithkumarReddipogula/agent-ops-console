import { callOutcomes } from "./outcome.ts";
import type { Run, RunDetail, RunStatus, Step } from "./types.ts";

/** The fields of a Langfuse v2 observation that a Run is derived from. */
export interface TraceObservation {
  id: string;
  traceId: string | null;
  parentObservationId: string | null;
  isRootObservation?: boolean;
  type: string;
  name?: string | null;
  traceName?: string | null;
  level?: string;
  startTime: string;
  endTime: string | null;
  totalCost?: number | null;
  model?: string | null;
  usageDetails?: Record<string, number>;
  metadata?: Record<string, unknown>;
  input?: unknown;
  output?: unknown;
}

function stepDuration(o: TraceObservation): number | null {
  // Spans logged after the fact have near-identical start and end times, so a
  // latency measured by the instrumentation wins over the timestamps.
  const latency = o.metadata?.latency_ms;
  if (typeof latency === "number" && Number.isFinite(latency) && latency >= 0) {
    return latency;
  }
  return o.endTime ? Date.parse(o.endTime) - Date.parse(o.startTime) : null;
}

function toStep(o: TraceObservation): Step {
  const provider = o.metadata?.provider;
  return {
    id: o.id,
    name: o.name || "(unnamed)",
    type: o.type,
    startTime: o.startTime,
    durationMs: stepDuration(o),
    model: o.model || null,
    provider: typeof provider === "string" && provider ? provider : null,
    inputTokens: o.usageDetails?.input ?? null,
    outputTokens: o.usageDetails?.output ?? null,
    costUsd: o.totalCost ?? null,
    isError: o.level === "ERROR",
  };
}

function byStartTime(observations: TraceObservation[]): TraceObservation[] {
  return [...observations].sort(
    (a, b) => Date.parse(a.startTime) - Date.parse(b.startTime),
  );
}

/**
 * Observations flagged as roots whose parent isn't in the trace.
 * Instrumentation can flag nested steps as roots too, so the flag alone isn't
 * enough.
 */
function rootObservations(
  observations: TraceObservation[],
): TraceObservation[] {
  const ids = new Set(observations.map((o) => o.id));
  return observations.filter(
    (o) =>
      (o.isRootObservation ?? o.parentObservationId === null) &&
      !ids.has(o.parentObservationId ?? ""),
  );
}

/** A single root that wraps other observations is the run itself, not a step. */
export function stepObservations(sorted: TraceObservation[]): TraceObservation[] {
  const roots = rootObservations(sorted);
  return roots.length === 1 && sorted.length > 1
    ? sorted.filter((o) => o !== roots[0])
    : sorted;
}

export function toRunDetail(
  id: string,
  observations: TraceObservation[],
): RunDetail {
  return {
    ...toRun(id, observations),
    steps: stepObservations(byStartTime(observations)).map(toStep),
  };
}

/** The cost the observations report; null when none reports one. */
export function totalCost(observations: TraceObservation[]): number | null {
  const costs = observations.flatMap((o) =>
    typeof o.totalCost === "number" ? [o.totalCost] : [],
  );
  return costs.length ? costs.reduce((sum, c) => sum + c, 0) : null;
}

/** Derives a Run from all the observations of one trace. */
export function toRun(id: string, observations: TraceObservation[]): Run {
  if (observations.length === 0) {
    throw new Error(`Trace ${id} has no observations`);
  }

  const sorted = byStartTime(observations);
  const roots = rootObservations(sorted);
  const first = sorted[0];

  // Events are instantaneous and never have an end time.
  const running = roots.some((o) => o.type !== "EVENT" && o.endTime === null);
  const status: RunStatus = sorted.some((o) => o.level === "ERROR")
    ? "error"
    : running
      ? "running"
      : "success";

  const endTimes = sorted.flatMap((o) =>
    o.endTime ? [Date.parse(o.endTime)] : [],
  );
  const durationMs =
    running || endTimes.length === 0
      ? null
      : Math.max(
          Math.max(...endTimes) - Date.parse(first.startTime),
          // A run can't be shorter than its longest step.
          ...sorted.map((o) => stepDuration(o) ?? 0),
        );

  // The root's own trace name comes first: a nested step can set a different
  // one. Other observations' trace names are the last resort.
  const root = roots.length === 1 ? roots[0] : undefined;

  return {
    id,
    // Never a step's name: without a root or trace name the agent is unknown.
    agentName:
      root?.traceName ||
      root?.name ||
      sorted.find((o) => o.traceName)?.traceName ||
      "(unnamed)",
    startTime: first.startTime,
    durationMs,
    totalCostUsd: totalCost(sorted),
    stepCount: stepObservations(sorted).length,
    status,
    // Keyed by this run's id, whatever the observations carry.
    outcome:
      callOutcomes(sorted.map((o) => ({ ...o, traceId: id })))[0]?.outcome ??
      null,
  };
}
