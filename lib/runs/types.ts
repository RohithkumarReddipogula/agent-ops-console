export type RunStatus = "success" | "error" | "running";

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

export interface DataSource {
  getRuns(limit: number, cursor?: string): Promise<RunsPage>;
  getRun(id: string): Promise<RunDetail | null>;
  /**
   * Every run with activity at or after `since` (ISO 8601), in no particular
   * order. Includes runs that started earlier. Never returns a partial list.
   */
  getRunsSince(since: string): Promise<Run[]>;
}
