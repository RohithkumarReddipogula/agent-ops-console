import { toRun, toRunDetail, type TraceObservation } from "./mapping.ts";
import type { DataSource, Run, RunDetail, RunsPage } from "./types.ts";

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

const FIELDS = "core,basic,usage,model,metadata,trace_context";
const PAGE_SIZE = 1000;
const MAX_PAGES = 20;
const MAX_RUNS = 100;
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

  constructor(api: ObservationsApi) {
    this.api = api;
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

  private async getAll(
    query: Pick<ObservationsQuery, "traceId" | "filter" | "fromStartTime">,
  ): Promise<TraceObservation[]> {
    const all: TraceObservation[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < MAX_PAGES; i++) {
      const page = await this.api.getMany({
        ...query,
        fields: FIELDS,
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
