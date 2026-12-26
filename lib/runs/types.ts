export type RunStatus = "success" | "error" | "running";

/** How a call ended, as the agent labelled it. */
export type Outcome =
  | "booked"
  | "cancelled"
  | "message_taken"
  | "info_given"
  | "handover"
  | "abandoned"
  | "error";

export interface CallOutcome {
  runId: string;
  /** ISO 8601, when the outcome was recorded: the end of the call */
  time: string;
  outcome: Outcome;
}

export interface Run {
  id: string;
  agentName: string;
  /** ISO 8601 */
  startTime: string;
  /** null while the run is still in progress or has no end time */
  durationMs: number | null;
  /** null when no observation reports a cost */
  totalCostUsd: number | null;
  stepCount: number;
  status: RunStatus;
  /** null while the call is running, or when none was recorded */
  outcome: Outcome | null;
}

export interface Step {
  id: string;
  name: string;
  /** Observation type, e.g. GENERATION, TOOL, SPAN */
  type: string;
  /** ISO 8601 */
  startTime: string;
  durationMs: number | null;
  model: string | null;
  provider: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  isError: boolean;
}

export interface RunDetail extends Run {
  /** In start order; `stepCount` long */
  steps: Step[];
}

export interface RunsPage {
  /** Newest first */
  runs: Run[];
  /** Pass to getRuns to fetch older runs; null when there are none */
  nextCursor: string | null;
}

/** One attempt by the agent to take a message for staff. */
export interface MessageEvent {
  kind: "message";
  stepId: string;
  /** ISO 8601 */
  time: string;
  /** The hand-off itself errored, so staff may not have been told */
  failed: boolean;
  /** Arguments and result; null when the agent didn't send content */
  input: string | null;
  output: string | null;
}

/** The agent handed the call over to a human. */
export interface HandoverEvent {
  kind: "handover";
  stepId: string;
  /** ISO 8601 */
  time: string;
  /**
   * The agent's label: crisis, human_request or handover_strikes. Other labels
   * are passed through; null when the marker carries none.
   */
  reason: string | null;
}

export type EscalationEvent = MessageEvent | HandoverEvent;

/** Something that happened in the run before it was escalated. */
export interface ContextLine {
  stepId: string;
  /** ISO 8601 */
  time: string;
  kind: "caller" | "agent" | "tool" | "other";
  name: string;
  /** null when the agent didn't send content */
  text: string | null;
  isError: boolean;
}

export type Verdict = "approved" | "corrected";

export interface ReviewDecision {
  verdict: Verdict;
  /** Self-reported: the console has no sign-in */
  reviewer: string;
  /** ISO 8601 */
  decidedAt: string;
  /** What should have happened; null when approved */
  correction: string | null;
}

export interface Escalation {
  run: Run;
  /** In start order; at least one */
  events: EscalationEvent[];
  /** The steps leading up to the last event, in start order */
  context: ContextLine[];
  /** Earlier steps left out of `context` */
  omittedContextCount: number;
  decision: ReviewDecision | null;
}

export interface DataSource {
  getRuns(limit: number, cursor?: string): Promise<RunsPage>;
  getRun(id: string): Promise<RunDetail | null>;
  /**
   * Every run with activity at or after `since` (ISO 8601), in no particular
   * order. Includes runs that started earlier. Never returns a partial list.
   */
  getRunsSince(since: string): Promise<Run[]>;
  /**
   * The outcome of every call that recorded one at or after `since`
   * (ISO 8601), in no particular order. Never returns a partial list.
   */
  getOutcomes(since: string): Promise<CallOutcome[]>;
  /**
   * The total cost in USD of each of these runs, counting all of its
   * observations; null when none reports a cost. Never returns a partial list.
   */
  getRunCosts(ids: string[]): Promise<Map<string, number | null>>;
  /**
   * Every run the agent escalated, reviewed or not, newest escalation first.
   * Never returns a partial list.
   */
  getEscalations(): Promise<Escalation[]>;
  /**
   * Saves a reviewer's decision on an escalated run. Throws
   * AlreadyDecidedError if it has one, and NotEscalatedError if the run was
   * not escalated.
   */
  recordDecision(runId: string, decision: ReviewDecision): Promise<void>;
}
