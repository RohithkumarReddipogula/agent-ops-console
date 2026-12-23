import type { Run, RunStatus } from "./types.ts";

/** The fields of a Langfuse v2 observation that a Run is derived from. */
export interface TraceObservation {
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
}

export function isRoot(o: TraceObservation): boolean {
  return o.isRootObservation ?? o.parentObservationId === null;
}

/** Derives a Run from all the observations of one trace. */
export function toRun(id: string, observations: TraceObservation[]): Run {
  if (observations.length === 0) {
    throw new Error(`Trace ${id} has no observations`);
  }

  const sorted = [...observations].sort(
    (a, b) => Date.parse(a.startTime) - Date.parse(b.startTime),
  );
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
      : Math.max(...endTimes) - Date.parse(first.startTime);

  const costs = sorted.flatMap((o) =>
    typeof o.totalCost === "number" ? [o.totalCost] : [],
  );

  // A single root that wraps other observations is the run itself, not a step.
  const hasWrapper = roots.length === 1 && sorted.length > 1;

  return {
    id,
    agentName:
      sorted.find((o) => o.traceName)?.traceName || roots[0]?.name || "(unnamed)",
    startTime: first.startTime,
    durationMs,
    totalCostUsd: costs.length ? costs.reduce((sum, c) => sum + c, 0) : null,
    stepCount: hasWrapper ? sorted.length - 1 : sorted.length,
    status,
  };
}
