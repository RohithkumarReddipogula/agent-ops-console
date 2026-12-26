import type { TraceObservation } from "./mapping.ts";
import type { CallOutcome, Outcome } from "./types.ts";

/** The span praxis-telefon records as a call ends; `metadata.outcome` says how. */
const OUTCOME_STEP = "outcome";

/** Every outcome, in the order the outcomes chart stacks them, bottom first. */
export const OUTCOMES: readonly Outcome[] = [
  "handover",
  "error",
  "abandoned",
  "message_taken",
  "info_given",
  "cancelled",
  "booked",
];

export const OUTCOME_LABELS: Record<Outcome, string> = {
  handover: "Handover",
  error: "Error",
  abandoned: "Abandoned",
  message_taken: "Message taken",
  info_given: "Info given",
  cancelled: "Cancelled",
  booked: "Booked",
};

/** null unless this is an outcome span with a label the console knows. */
function readOutcome(o: TraceObservation): Outcome | null {
  if (o.name !== OUTCOME_STEP) return null;
  return OUTCOMES.find((known) => known === o.metadata?.outcome) ?? null;
}

/** One entry per trace that recorded an outcome; the latest one wins. */
export function callOutcomes(observations: TraceObservation[]): CallOutcome[] {
  const byRun = new Map<string, CallOutcome>();
  for (const o of observations) {
    const outcome = readOutcome(o);
    if (!outcome || !o.traceId) continue;
    const seen = byRun.get(o.traceId);
    if (seen && Date.parse(seen.time) >= Date.parse(o.startTime)) continue;
    byRun.set(o.traceId, { runId: o.traceId, time: o.startTime, outcome });
  }
  return [...byRun.values()];
}
