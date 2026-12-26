import { toRun, type TraceObservation } from "./mapping.ts";
import type {
  ContextLine,
  Escalation,
  EscalationCall,
  ReviewDecision,
} from "./types.ts";

/**
 * The step that means "the agent escalated": praxis-telefon takes a message for
 * staff. Its safety handovers (emergency, asking for a human) are not traced as
 * anything distinct, so they can't be listed until the agent records them.
 */
export const ESCALATION_STEP = "tool:take_message";

const MAX_CONTEXT = 12;

export function isEscalation(o: TraceObservation): boolean {
  return o.name === ESCALATION_STEP;
}

function toText(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  return typeof value === "string" ? value : JSON.stringify(value);
}

function toCall(o: TraceObservation): EscalationCall {
  return {
    stepId: o.id,
    time: o.startTime,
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
  const last = sorted.findLastIndex(isEscalation);
  if (last === -1) return null;

  // The call's root span wraps everything and is not something that happened.
  const before = sorted
    .slice(0, last)
    .filter((o) => !isEscalation(o) && o.parentObservationId !== null);

  return {
    run: toRun(id, sorted),
    calls: sorted.filter(isEscalation).map(toCall),
    context: before.slice(-MAX_CONTEXT).map(toContextLine),
    omittedContextCount: Math.max(0, before.length - MAX_CONTEXT),
    decision,
  };
}
