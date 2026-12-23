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

export interface RunsPage {
  /** Newest first */
  runs: Run[];
  /** Pass to getRuns to fetch older runs; null when there are none */
  nextCursor: string | null;
}

export interface DataSource {
  getRuns(limit: number, cursor?: string): Promise<RunsPage>;
  getRun(id: string): Promise<Run | null>;
}
