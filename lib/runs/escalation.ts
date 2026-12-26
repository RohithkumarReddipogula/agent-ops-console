import { stepObservations, toRun, type TraceObservation } from "./mapping.ts";
import type {
  ContextLine,
  Escalation,
  EscalationEvent,
  ReviewDecision,
} from "./types.ts";

/** The agent took a message for staff. */
const MESSAGE_STEP = "tool:take_message";
/** The agent handed the call to a human; `metadata.reason` says why. */
const HANDOVER_STEP = "handover";

/** A run with any of these steps counts as escalated. */
export const ESCALATION_STEPS = [MESSAGE_STEP, HANDOVER_STEP];

const MAX_CONTEXT = 12;

export function isEscalation(o: TraceObservation): boolean {
  return ESCALATION_STEPS.includes(o.name ?? "");
}

function toText(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  return typeof value === "string" ? value : JSON.stringify(value);
}

function toEvent(o: TraceObservation): EscalationEvent {
  const step = { stepId: o.id, time: o.startTime };
  if (o.name === HANDOVER_STEP) {
    const reason = o.metadata?.reason;
    return {
      kind: "handover",
      ...step,
      reason: typeof reason === "string" && reason ? reason : null,
    };
  }
  return {
    kind: "message",
    ...step,
    failed: o.level === "ERROR",
    input: toText(o.input),
    output: toText(o.output),
  };
}

function toContextLine(o: TraceObservation): ContextLine {
  const kind =
    o.name === "stt"
      ? "caller"
      : o.type === "GENERATION"
        ? "agent"
        : o.type === "TOOL"
          ? "tool"
          : "other";
  return {
    stepId: o.id,
    time: o.startTime,
    kind,
    name: o.name || "(unnamed)",
    // For a tool, what it answered says more than what it was asked.
    text: toText(o.output) ?? toText(o.input),
    isError: o.level === "ERROR",
  };
}

/** null when the trace was not escalated. */
export function toEscalation(
  id: string,
  observations: TraceObservation[],
  decision: ReviewDecision | null,
): Escalation | null {
  const sorted = [...observations].sort(
    (a, b) => Date.parse(a.startTime) - Date.parse(b.startTime),
  );
  const events = sorted.filter(isEscalation);
  if (events.length === 0) return null;
  const end = Date.parse(events.at(-1)!.startTime);

  // A handover is marked as the caller's turn is recorded, so that turn can
  // carry the same timestamp and sort after it.
  // The call's wrapping span is not something that happened. It can name a
  // parent that isn't in the trace, so it is found the way the run page does.
  const before = stepObservations(sorted).filter(
    (o) => Date.parse(o.startTime) <= end && !isEscalation(o),
  );

  return {
    run: toRun(id, sorted),
    events: events.map(toEvent),
    context: before.slice(-MAX_CONTEXT).map(toContextLine),
    omittedContextCount: Math.max(0, before.length - MAX_CONTEXT),
    decision,
  };
}
