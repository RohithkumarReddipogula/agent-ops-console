import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LangfuseDataSource,
  type ObservationsQuery,
  type ScoresApi,
} from "./langfuse-source.ts";
import { toRun, toRunDetail, type TraceObservation } from "./mapping.ts";

function obs(overrides: Partial<TraceObservation> = {}): TraceObservation {
  return {
    id: "o1",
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
    outcome: null,
  });
});

test("names a run from its trace name over the root's name", () => {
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

test("ignores nested steps flagged as roots when naming a run", () => {
  const top = obs({
    id: "top",
    name: "agent",
    parentObservationId: "never-exported",
    isRootObservation: true,
    startTime: "2026-01-01T00:00:00.500Z",
  });
  // Starts first, is flagged as a root, and names the trace after itself.
  const nested = obs({
    id: "nested",
    name: "model-call",
    traceName: "model-call",
    parentObservationId: "top",
    isRootObservation: true,
  });
  assert.equal(toRun("t1", [nested, top]).agentName, "agent");
});

test("falls back to the trace name without exactly one named root", () => {
  const step = obs({ traceName: "billing" });
  const top = obs({ id: "a", parentObservationId: null });
  const other = obs({ id: "b", parentObservationId: null });
  assert.equal(toRun("t1", [step]).agentName, "billing");
  assert.equal(toRun("t1", [step, top, other]).agentName, "billing");
  assert.equal(toRun("t1", [step, { ...top, name: null }]).agentName, "billing");
});

test("falls back to the root's name, not a step's trace name", () => {
  const step = obs({ id: "s", traceName: "model-call" });
  assert.equal(toRun("t1", [step, root]).agentName, "support-agent");
});

test("never names a run from a step", () => {
  assert.equal(toRun("t1", [obs()]).agentName, "(unnamed)");
});

/** A root with an unexported parent, and a nested step also flagged as root. */
const flagged = (rootEnd: string | null, stepEnd: string | null) => [
  obs({
    id: "top",
    name: "agent",
    parentObservationId: "never-exported",
    isRootObservation: true,
    endTime: rootEnd,
  }),
  obs({
    id: "nested",
    parentObservationId: "top",
    isRootObservation: true,
    endTime: stepEnd,
  }),
];

test("does not count the root as a step when steps are flagged as roots", () => {
  const detail = toRunDetail("t1", flagged("2026-01-01T00:00:01.000Z", null));
  assert.equal(detail.stepCount, 1);
  assert.deepEqual(detail.steps.map((s) => s.id), ["nested"]);
});

test("only the real root decides whether a run is running", () => {
  const end = "2026-01-01T00:00:01.000Z";
  assert.equal(toRun("t1", flagged(end, null)).status, "success");
  assert.equal(toRun("t1", flagged(null, end)).status, "running");
});

/** For tests that never touch review decisions. */
const noScores: ScoresApi = {
  getMany: async () => ({ data: [], meta: {} }),
  create: async () => ({ message: "Accepted" }),
};

/** Serves observations newest first, two per response, like the v2 API. */
function fakeApi(all: TraceObservation[]) {
  return {
    async getMany(query: ObservationsQuery) {
      const ids: string[] | undefined = query.filter
        ? JSON.parse(query.filter)[0].value
        : undefined;
      const matching = all
        .filter((o) => !ids || ids.includes(o.traceId!))
        .filter((o) => !query.traceId || o.traceId === query.traceId)
        .filter((o) => !query.fromStartTime || o.startTime >= query.fromStartTime)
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
    ]), noScores);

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
    fakeApi([at("long", 1), at("long", 9), at("short", 5)]), noScores);
  const page = await source.getRuns(10);
  assert.deepEqual(page.runs.map((r) => r.id), ["short", "long"]);
  assert.equal(page.nextCursor, null);
});

test("getRun returns null for an unknown trace", async () => {
  const source = new LangfuseDataSource({
    getMany: async () => ({ data: [], meta: {} }),
  }, noScores);
  assert.equal(await source.getRun("nope"), null);
});

const generation = obs({
  id: "gen",
  type: "GENERATION",
  name: "llm",
  startTime: "2026-01-01T00:00:02.000Z",
  endTime: "2026-01-01T00:00:02.000Z",
  model: "some/model",
  totalCost: 0.001,
  usageDetails: { input: 120, output: 30, cache_read_input_tokens: 100 },
  metadata: { provider: "Azure", latency_ms: 1050.5 },
});

test("maps a generation to a step", () => {
  const [step] = toRunDetail("t1", [generation]).steps;
  assert.deepEqual(step, {
    id: "gen",
    name: "llm",
    type: "GENERATION",
    startTime: "2026-01-01T00:00:02.000Z",
    durationMs: 1050.5,
    model: "some/model",
    provider: "Azure",
    inputTokens: 120,
    outputTokens: 30,
    costUsd: 0.001,
    isError: false,
  });
});

test("a step with nothing optional reports nulls and timestamp duration", () => {
  const [step] = toRunDetail("t1", [
    obs({ type: "TOOL", name: null, model: "", level: "ERROR" }),
  ]).steps;
  assert.equal(step.name, "(unnamed)");
  assert.equal(step.durationMs, 1000);
  assert.equal(step.model, null);
  assert.equal(step.provider, null);
  assert.equal(step.inputTokens, null);
  assert.equal(step.outputTokens, null);
  assert.equal(step.costUsd, null);
  assert.equal(step.isError, true);
});

test("ignores unusable latency metadata, and unfinished steps have none", () => {
  const [bad, unfinished] = toRunDetail("t1", [
    obs({ metadata: { latency_ms: "fast" } }),
    obs({ startTime: "2026-01-01T00:00:03.000Z", endTime: null }),
  ]).steps;
  assert.equal(bad.durationMs, 1000);
  assert.equal(unfinished.durationMs, null);
});

test("steps are in start order, without the wrapping root", () => {
  const early = obs({ id: "early" });
  const detail = toRunDetail("t1", [generation, root, early]);
  assert.deepEqual(detail.steps.map((s) => s.id), ["early", "gen"]);
  assert.equal(detail.stepCount, detail.steps.length);
});

test("a run is never shorter than its longest step", () => {
  assert.equal(toRun("t1", [generation]).durationMs, 1050.5);
});

test("getRun returns the run with its steps", async () => {
  const source = new LangfuseDataSource(
    fakeApi([generation, root, obs({ traceId: "other" })]), noScores);
  const run = await source.getRun("t1");
  assert.equal(run?.agentName, "support-agent");
  assert.deepEqual(run?.steps.map((s) => s.id), ["gen"]);
});

test("getRunsSince returns whole runs for every trace active since then", async () => {
  const source = new LangfuseDataSource(
    fakeApi([
      at("old", 1),
      at("spanning", 2),
      at("spanning", 6),
      at("new-a", 5),
      at("new-b", 7),
      at("new-b", 8),
    ]), noScores);
  const runs = await source.getRunsSince("2026-01-01T00:00:05.000Z");
  assert.deepEqual(
    runs.map((r) => [r.id, r.startTime.slice(17, 19), r.stepCount]).sort(),
    [
      ["new-a", "05", 1],
      ["new-b", "07", 2],
      // Started before the cutoff, so its true start must be reported.
      ["spanning", "02", 2],
    ],
  );
});
