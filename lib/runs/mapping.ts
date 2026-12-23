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
}

export function isRoot(o: TraceObservation): boolean {
  return o.isRootObservation ?? o.parentObservationId === null;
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

/** A single root that wraps other observations is the run itself, not a step. */
function stepObservations(sorted: TraceObservation[]): TraceObservation[] {
  const roots = sorted.filter(isRoot);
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

/** Derives a Run from all the observations of one trace. */
export function toRun(id: string, observations: TraceObservation[]): Run {
  if (observations.length === 0) {
    throw new Error(`Trace ${id} has no observations`);
  }

  const sorted = byStartTime(observations);
  const roots = sorted.filter(isRoot);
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

  const costs = sorted.flatMap((o) =>
    typeof o.totalCost === "number" ? [o.totalCost] : [],
  );

  return {
    id,
    agentName:
      sorted.find((o) => o.traceName)?.traceName || roots[0]?.name || "(unnamed)",
    startTime: first.startTime,
    durationMs,
    totalCostUsd: costs.length ? costs.reduce((sum, c) => sum + c, 0) : null,
    stepCount: stepObservations(sorted).length,
    status,
  };
}
