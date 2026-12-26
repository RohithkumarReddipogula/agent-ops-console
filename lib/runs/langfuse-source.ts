import { AlreadyDecidedError, NotEscalatedError } from "./errors.ts";
import { ESCALATION_STEPS, isEscalation, toEscalation } from "./escalation.ts";
import { callOutcomes } from "./outcome.ts";
import {
  toRun,
  toRunDetail,
  totalCost,
  type TraceObservation,
} from "./mapping.ts";
import type {
  CallOutcome,
  DataSource,
  Escalation,
  ReviewDecision,
  Run,
  RunDetail,
  RunsPage,
} from "./types.ts";

export interface ObservationsQuery {
  fields: string;
  limit: number;
  cursor?: string;
  traceId?: string;
  fromStartTime?: string;
  toStartTime?: string;
  filter?: string;
}

/** The one Langfuse call this source needs (`client.api.observations`). */
export interface ObservationsApi {
  getMany(query: ObservationsQuery): Promise<{
    data: TraceObservation[];
    meta: { cursor?: string | null };
  }>;
}

/** Name of the score that holds a reviewer's decision on a run. */
const DECISION_SCORE = "escalation_review";

/** The Langfuse score calls this source needs (`client.api.scores`). */
export interface ScoresApi {
  getMany(query: {
    name: string;
    traceId: string;
    fields: string;
    limit: number;
    cursor?: string;
  }): Promise<{ data: StoredScore[]; meta: { cursor?: string | null } }>;
  create(
    scores: {
      id: string;
      traceId: string;
      name: string;
      value: string;
      dataType: "CATEGORICAL";
      comment?: string;
      metadata: Record<string, unknown>;
      timestamp: string;
    }[],
  ): Promise<
    | { message: string }
    | { rejected: number; errors: { message: string }[] }
  >;
}

/** The fields of a Langfuse v3 score that a decision is read from. */
export interface StoredScore {
  value: unknown;
  comment?: string | null;
  metadata?: Record<string, unknown>;
  subject?: { id: string };
}

const FIELDS = "core,basic,usage,model,metadata,trace_context";
const PAGE_SIZE = 1000;
const MAX_PAGES = 20;
const MAX_RUNS = 100;
const SCORE_PAGE_SIZE = 100;
/** Where a page of runs ended. */
interface Position {
  time: number;
  ids: string[];
}

function traceIdFilter(ids: string[]): string {
  return JSON.stringify([
    { type: "stringOptions", column: "traceId", operator: "any of", value: ids },
  ]);
}

/**
 * Reads runs through the v2 observations API. It has no trace objects, so a
 * run is every observation that shares a traceId. Root observations can't be
 * used to list runs: a trace may have none, or many.
 *
 * Runs are paged by their latest observation. The cursor records where the
 * previous page stopped: that time, plus the ids already shown at that time.
 */
export class LangfuseDataSource implements DataSource {
  private readonly api: ObservationsApi;
  private readonly scores: ScoresApi;

  constructor(api: ObservationsApi, scores: ScoresApi) {
    this.api = api;
    this.scores = scores;
  }

  async getRuns(limit: number, cursor?: string): Promise<RunsPage> {
    const size = Math.min(Math.max(1, limit), MAX_RUNS);
    const after = cursor ? (JSON.parse(cursor) as Position) : null;
    const runs: Run[] = [];
    const checked = new Set<string>();
    let last = null as Position | null;
    let apiCursor: string | undefined;

    for (let i = 0; i < MAX_PAGES; i++) {
      const page = await this.api.getMany({
        fields: FIELDS,
        limit: PAGE_SIZE,
        cursor: apiCursor,
        // The bound is exclusive, and ties at `time` still need checking.
        toStartTime: after ? new Date(after.time + 1).toISOString() : undefined,
      });

      // Observations arrive newest first, so ids are in latest-activity order.
      const ids = [...new Set(page.data.flatMap((o) => o.traceId ?? []))].filter(
        (id) => !checked.has(id),
      );
      // Only fetch as many traces as could still fit on this page.
      while (ids.length && runs.length < size) {
        const batch = ids.splice(0, size - runs.length);
        batch.forEach((id) => checked.add(id));
        const byTrace = Map.groupBy(
          await this.getAll({ filter: traceIdFilter(batch) }),
          (o) => o.traceId,
        );
        for (const id of batch) {
          const group = byTrace.get(id);
          if (!group) continue;
          const time = Math.max(...group.map((o) => Date.parse(o.startTime)));
          // Skip traces that an earlier page already returned.
          if (after && (time > after.time || after.ids.includes(id))) continue;
          runs.push(toRun(id, group));
          if (last?.time === time) last.ids.push(id);
          else {
            const carried = after?.time === time ? after.ids : [];
            last = { time, ids: [...carried, id] };
          }
        }
      }

      apiCursor = page.meta.cursor ?? undefined;
      const full = runs.length >= size;
      if (full || !apiCursor) {
        runs.sort((a, b) => Date.parse(b.startTime) - Date.parse(a.startTime));
        const more = full && (ids.length > 0 || apiCursor !== undefined);
        return { runs, nextCursor: more ? JSON.stringify(last) : null };
      }
    }
    throw new Error(`Gave up listing runs after ${MAX_PAGES} pages`);
  }

  async getRun(id: string): Promise<RunDetail | null> {
    const observations = await this.getAll({ traceId: id });
    return observations.length ? toRunDetail(id, observations) : null;
  }

  async getRunsSince(since: string): Promise<Run[]> {
    const recent = await this.getAll({ fromStartTime: since });
    const ids = [...new Set(recent.flatMap((o) => o.traceId ?? []))];
    const runs: Run[] = [];
    // Refetch whole traces: some may have started before `since`.
    for (let i = 0; i < ids.length; i += MAX_RUNS) {
      const filter = traceIdFilter(ids.slice(i, i + MAX_RUNS));
      const byTrace = Map.groupBy(
        await this.getAll({ filter }),
        (o) => o.traceId!,
      );
      for (const [id, group] of byTrace) runs.push(toRun(id, group));
    }
    return runs;
  }

  async getOutcomes(since: string): Promise<CallOutcome[]> {
    // One span per call, so whole traces don't need to be read.
    const filter = JSON.stringify([
      { type: "stringOptions", column: "name", operator: "any of", value: ["outcome"] },
    ]);
    return callOutcomes(await this.getAll({ filter, fromStartTime: since }));
  }

  async getRunCosts(ids: string[]): Promise<Map<string, number | null>> {
    const costs = new Map<string, number | null>();
    for (let i = 0; i < ids.length; i += MAX_RUNS) {
      // By trace, not by date: a call may have started before the window.
      const observations = await this.getAll({
        filter: traceIdFilter(ids.slice(i, i + MAX_RUNS)),
        fields: "core,usage",
      });
      for (const [id, group] of Map.groupBy(observations, (o) => o.traceId!)) {
        costs.set(id, totalCost(group));
      }
    }
    return costs;
  }

  async getEscalations(): Promise<Escalation[]> {
    const filter = JSON.stringify([
      {
        type: "stringOptions",
        column: "name",
        operator: "any of",
        value: ESCALATION_STEPS,
      },
    ]);
    const hits = await this.getAll({ filter });
    const ids = [...new Set(hits.flatMap((o) => o.traceId ?? []))];
    const escalations: Escalation[] = [];
    for (let i = 0; i < ids.length; i += MAX_RUNS) {
      const batch = ids.slice(i, i + MAX_RUNS);
      const [observations, decisions] = await Promise.all([
        this.getAll({
          filter: traceIdFilter(batch),
          // Inputs and outputs are the evidence.
          fields: `${FIELDS},io`,
        }),
        this.getDecisions(batch),
      ]);
      for (const [id, group] of Map.groupBy(observations, (o) => o.traceId!)) {
        const escalation = toEscalation(id, group, decisions.get(id) ?? null);
        if (escalation) escalations.push(escalation);
      }
    }
    const latest = (e: Escalation) => Date.parse(e.events.at(-1)!.time);
    return escalations.sort((a, b) => latest(b) - latest(a));
  }

  async recordDecision(runId: string, decision: ReviewDecision): Promise<void> {
    // Never attach a review to a run that isn't in the queue.
    const observations = await this.getAll({ traceId: runId });
    if (!observations.some(isEscalation)) throw new NotEscalatedError(runId);

    // Not atomic: of two simultaneous reviews, the later write wins.
    const existing = (await this.getDecisions([runId])).get(runId);
    if (existing) throw new AlreadyDecidedError(existing);

    const result = await this.scores.create([
      {
        id: `${DECISION_SCORE}-${runId}`,
        traceId: runId,
        name: DECISION_SCORE,
        value: decision.verdict,
        dataType: "CATEGORICAL",
        comment: decision.correction ?? undefined,
        metadata: {
          reviewer: decision.reviewer,
          decidedAt: decision.decidedAt,
        },
        timestamp: decision.decidedAt,
      },
    ]);
    // A batch can be answered successfully and still reject its score.
    if ("rejected" in result && result.rejected > 0) {
      const reasons = result.errors.map((e) => e.message).join("; ");
      throw new Error(`Langfuse rejected the decision: ${reasons}`);
    }
  }

  private async getDecisions(
    ids: string[],
  ): Promise<Map<string, ReviewDecision>> {
    const decisions = new Map<string, ReviewDecision>();
    let cursor: string | undefined;
    for (let i = 0; i < MAX_PAGES; i++) {
      const page = await this.scores.getMany({
        name: DECISION_SCORE,
        traceId: ids.join(","),
        fields: "details,subject",
        limit: SCORE_PAGE_SIZE,
        cursor,
      });
      for (const score of page.data) {
        const id = score.subject?.id;
        const { reviewer, decidedAt } = score.metadata ?? {};
        // Ignore scores of this name that the console didn't write.
        if (
          !id ||
          (score.value !== "approved" && score.value !== "corrected") ||
          typeof reviewer !== "string" ||
          typeof decidedAt !== "string"
        ) {
          continue;
        }
        const seen = decisions.get(id);
        if (seen && seen.decidedAt >= decidedAt) continue;
        decisions.set(id, {
          verdict: score.value,
          reviewer,
          decidedAt,
          correction: score.comment || null,
        });
      }
      if (!page.meta.cursor) return decisions;
      cursor = page.meta.cursor;
    }
    // A missed decision would put a reviewed run back in the queue.
    throw new Error(`Gave up listing decisions after ${MAX_PAGES} pages`);
  }

  private async getAll(
    query: Pick<
      ObservationsQuery,
      "traceId" | "filter" | "fromStartTime"
    > & { fields?: string },
  ): Promise<TraceObservation[]> {
    const all: TraceObservation[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < MAX_PAGES; i++) {
      const page = await this.api.getMany({
        fields: FIELDS,
        ...query,
        limit: PAGE_SIZE,
        cursor,
      });
      all.push(...page.data);
      if (!page.meta.cursor) return all;
      cursor = page.meta.cursor;
    }
    // Partial results would show wrong cost, duration and step counts.
    throw new Error(
      `More than ${MAX_PAGES * PAGE_SIZE} observations in one query`,
    );
  }
}
