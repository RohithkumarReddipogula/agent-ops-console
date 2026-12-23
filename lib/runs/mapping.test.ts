import assert from "node:assert/strict";
import { test } from "node:test";
import { LangfuseDataSource, type ObservationsQuery } from "./langfuse-source.ts";
import { toRun, type TraceObservation } from "./mapping.ts";

function obs(overrides: Partial<TraceObservation> = {}): TraceObservation {
  return {
    traceId: "t1",
    parentObservationId: "root",
    type: "SPAN",
    name: "step",
    level: "DEFAULT",
    startTime: "2026-01-01T00:00:00.000Z",
    endTime: "2026-01-01T00:00:01.000Z",
    ...overrides,
  };
}

const root = obs({
  parentObservationId: null,
  type: "AGENT",
  name: "support-agent",
  endTime: "2026-01-01T00:00:05.000Z",
});

test("derives every field from a trace's observations", () => {
  const run = toRun("t1", [
    obs({ type: "GENERATION", totalCost: 0.002 }),
    root,
    obs({ type: "TOOL", totalCost: null, endTime: "2026-01-01T00:00:07.500Z" }),
    obs({ type: "GENERATION", totalCost: 0.003 }),
  ]);
  assert.deepEqual(run, {
    id: "t1",
    agentName: "support-agent",
    startTime: "2026-01-01T00:00:00.000Z",
    durationMs: 7500,
    totalCostUsd: 0.005,
    stepCount: 3,
    status: "success",
  });
});

test("prefers the trace name, and reports missing cost as null", () => {
  const run = toRun("t1", [{ ...root, traceName: "billing" }]);
  assert.equal(run.agentName, "billing");
  assert.equal(run.totalCostUsd, null);
  assert.equal(run.stepCount, 1);
});

test("any ERROR observation marks the run as error", () => {
  assert.equal(toRun("t1", [root, obs({ level: "ERROR" })]).status, "error");
});

test("an unfinished root is running with no duration", () => {
  const run = toRun("t1", [{ ...root, endTime: null }, obs()]);
  assert.equal(run.status, "running");
  assert.equal(run.durationMs, null);
});

test("an event root without an end time is not running", () => {
  const event = obs({ parentObservationId: null, type: "EVENT", endTime: null });
  assert.equal(toRun("t1", [event]).status, "success");
});

test("counts all observations as steps when there are several roots", () => {
  const top = obs({ parentObservationId: null });
  assert.equal(toRun("t1", [top, top]).stepCount, 2);
});

test("a trace with no root has no agent name to borrow from a step", () => {
  assert.equal(toRun("t1", [obs()]).agentName, "(unnamed)");
});

/** Serves observations newest first, two per response, like the v2 API. */
function fakeApi(all: TraceObservation[]) {
  return {
    async getMany(query: ObservationsQuery) {
      const ids: string[] | undefined = query.filter
        ? JSON.parse(query.filter)[0].value
        : undefined;
      const matching = all
        .filter((o) => !ids || ids.includes(o.traceId!))
        .filter((o) => !query.toStartTime || o.startTime < query.toStartTime)
        .sort((a, b) => b.startTime.localeCompare(a.startTime));
      const from = Number(query.cursor ?? 0);
      const next = from + 2 < matching.length ? String(from + 2) : undefined;
      return { data: matching.slice(from, from + 2), meta: { cursor: next } };
    },
  };
}

const at = (traceId: string, second: number, parent: string | null = null) =>
  obs({
    traceId,
    parentObservationId: parent,
    startTime: `2026-01-01T00:00:0${second}.000Z`,
    endTime: `2026-01-01T00:00:0${second}.500Z`,
  });

test("getRuns pages through rootless and many-root traces without repeats", async () => {
  const source = new LangfuseDataSource(
    fakeApi([
      // "long" spans the others; "flat" has many roots; "orphan" has none.
      at("long", 1),
      at("long", 9),
      at("flat", 6),
      at("flat", 7),
      at("flat", 8),
      at("orphan", 5, "never-exported"),
      at("tie-a", 3),
      at("tie-b", 3),
    ]),
  );

  const seen: [string, number][] = [];
  let cursor: string | undefined;
  do {
    const page = await source.getRuns(1, cursor);
    seen.push(...page.runs.map((r): [string, number] => [r.id, r.stepCount]));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);

  assert.deepEqual(seen.slice(0, 3), [["long", 2], ["flat", 3], ["orphan", 1]]);
  assert.deepEqual(seen.slice(3).sort(), [["tie-a", 1], ["tie-b", 1]]);
});

test("getRuns sorts a page by start time, newest first", async () => {
  const source = new LangfuseDataSource(
    fakeApi([at("long", 1), at("long", 9), at("short", 5)]),
  );
  const page = await source.getRuns(10);
  assert.deepEqual(page.runs.map((r) => r.id), ["short", "long"]);
  assert.equal(page.nextCursor, null);
});

test("getRun returns null for an unknown trace", async () => {
  const source = new LangfuseDataSource({
    getMany: async () => ({ data: [], meta: {} }),
  });
  assert.equal(await source.getRun("nope"), null);
});
