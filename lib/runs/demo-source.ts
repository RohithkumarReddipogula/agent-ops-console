import { demoRuns, demoTrace, type DemoRun } from "./demo-data.ts";
import { AlreadyDecidedError, NotEscalatedError } from "./errors.ts";
import { toEscalation } from "./escalation.ts";
import {
  toRun,
  toRunDetail,
  totalCost,
  type TraceObservation,
} from "./mapping.ts";
import { callOutcomes } from "./outcome.ts";
import type {
  CallOutcome,
  DataSource,
  Escalation,
  ReviewDecision,
  Run,
  RunDetail,
  RunsPage,
} from "./types.ts";

/** What has to outlive one request. Lost when the server restarts. */
export interface DemoState {
  decisions: Map<string, ReviewDecision>;
  /** Fixed for a UTC day, so times don't move between page loads */
  anchor: number | null;
}

export function newDemoState(): DemoState {
  return { decisions: new Map(), anchor: null };
}

const DAY_MS = 86_400_000;

/** Escalations from before today arrive already reviewed, to keep the queue short. */
const pastRunIds = new Set(
  demoRuns.flatMap((run) => (run.daysAgo ? [run.id] : [])),
);

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Serves the made-up runs in demo-data.ts. Calls nothing outside the process. */
export class DemoDataSource implements DataSource {
  private readonly state: DemoState;
  private readonly traces: Map<string, TraceObservation[]>;

  constructor(state: DemoState = newDemoState(), now: Date = new Date()) {
    this.state = state;
    if (state.anchor === null || day(state.anchor) !== day(now.getTime())) {
      state.anchor = now.getTime();
    }
    // Today's calls are placed between midnight and the anchor, so they count
    // towards today's spend whatever the time of day.
    const midnight = Date.parse(`${day(state.anchor)}T00:00:00.000Z`);
    const elapsed = Math.max(state.anchor - midnight, 1000);
    const start = ({ at, daysAgo = 0 }: DemoRun) =>
      midnight -
      daysAgo * DAY_MS +
      Math.floor((daysAgo === 0 ? elapsed : DAY_MS) * at);
    this.traces = new Map(
      demoRuns.map((run) => [run.id, demoTrace(run, start(run))]),
    );
  }

  async getRuns(limit: number, cursor?: string): Promise<RunsPage> {
    const all = this.allRuns().sort(
      (a, b) => Date.parse(b.startTime) - Date.parse(a.startTime),
    );
    // The cursor is the id of the last run already shown.
    const from = cursor ? all.findIndex((r) => r.id === cursor) + 1 : 0;
    const runs = all.slice(from, from + Math.max(1, limit));
    const more = from + runs.length < all.length;
    return { runs, nextCursor: more ? runs.at(-1)!.id : null };
  }

  async getRun(id: string): Promise<RunDetail | null> {
    const observations = this.traces.get(id);
    return observations ? toRunDetail(id, observations) : null;
  }

  async getRunsSince(since: string): Promise<Run[]> {
    const from = Date.parse(since);
    return [...this.traces]
      .filter(([, group]) =>
        group.some((o) => Date.parse(o.startTime) >= from),
      )
      .map(([id, group]) => toRun(id, group));
  }

  async getOutcomes(since: string): Promise<CallOutcome[]> {
    const from = Date.parse(since);
    return callOutcomes([...this.traces.values()].flat()).filter(
      (call) => Date.parse(call.time) >= from,
    );
  }

  async getRunCosts(ids: string[]): Promise<Map<string, number | null>> {
    return new Map(
      ids.flatMap((id) => {
        const observations = this.traces.get(id);
        return observations ? [[id, totalCost(observations)]] : [];
      }),
    );
  }

  async getEscalations(): Promise<Escalation[]> {
    const latest = (e: Escalation) => Date.parse(e.events.at(-1)!.time);
    return [...this.traces]
      .flatMap(([id, group]) => {
        return toEscalation(id, group, this.decisionFor(id)) ?? [];
      })
      .sort((a, b) => latest(b) - latest(a));
  }

  async recordDecision(runId: string, decision: ReviewDecision): Promise<void> {
    const observations = this.traces.get(runId);
    if (!observations || !toEscalation(runId, observations, null)) {
      throw new NotEscalatedError(runId);
    }
    const existing = this.decisionFor(runId);
    if (existing) throw new AlreadyDecidedError(existing);
    this.state.decisions.set(runId, decision);
  }

  private decisionFor(id: string): ReviewDecision | null {
    const made = this.state.decisions.get(id);
    if (made || !pastRunIds.has(id)) return made ?? null;
    const [root] = this.traces.get(id)!;
    return {
      verdict: "approved",
      reviewer: "Demo reviewer",
      decidedAt: new Date(Date.parse(root.endTime!) + 3_600_000).toISOString(),
      correction: null,
    };
  }

  private allRuns(): Run[] {
    return [...this.traces].map(([id, group]) => toRun(id, group));
  }
}
