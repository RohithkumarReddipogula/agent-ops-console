import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LangfuseDataSource,
  type ObservationsQuery,
  type ScoresApi,
} from "./langfuse-source.ts";
import { toRun, type TraceObservation } from "./mapping.ts";
import { callOutcomes, OUTCOMES } from "./outcome.ts";

function span(overrides: Partial<TraceObservation> = {}): TraceObservation {
  return {
    id: "o1",
    traceId: "t1",
    parentObservationId: "root",
    type: "SPAN",
    name: "outcome",
    startTime: "2026-01-01T00:00:00.000Z",
    endTime: "2026-01-01T00:00:00.000Z",
    metadata: { outcome: "booked" },
    ...overrides,
  };
}

test("a run carries each outcome the agent records", () => {
  for (const outcome of OUTCOMES) {
    assert.equal(toRun("t1", [span({ metadata: { outcome } })]).outcome, outcome);
  }
  assert.equal(OUTCOMES.length, 7);
});

test("no outcome without a known label on an outcome span", () => {
  for (const o of [
    span({ name: "step" }),
    span({ metadata: {} }),
    span({ metadata: { outcome: "won" } }),
    span({ metadata: undefined }),
  ]) {
    assert.equal(toRun("t1", [o]).outcome, null);
  }
});

test("one entry per trace, the latest outcome winning", () => {
  const later = span({
    id: "o2",
    startTime: "2026-01-01T00:00:05.000Z",
    metadata: { outcome: "handover" },
  });
  for (const group of [[span(), later], [later, span()]]) {
    assert.deepEqual(callOutcomes(group), [
      { runId: "t1", time: later.startTime, outcome: "handover" },
    ]);
  }
});

test("Langfuse outcomes are asked for by name and date, across pages", async () => {
  const queries: ObservationsQuery[] = [];
  const noScores: ScoresApi = {
    getMany: async () => ({ data: [], meta: {} }),
    create: async () => ({ message: "Accepted" }),
  };
  const source = new LangfuseDataSource(
    {
      async getMany(query) {
        queries.push(query);
        return query.cursor
          ? { data: [span({ traceId: "t2" })], meta: {} }
          : { data: [span()], meta: { cursor: "next" } };
      },
    },
    noScores,
  );

  const since = "2026-01-01T00:00:00.000Z";
  const calls = await source.getOutcomes(since);
  assert.deepEqual(calls.map((c) => c.runId), ["t1", "t2"]);
  assert.equal(queries.length, 2);
  assert.equal(queries[0].fromStartTime, since);
  assert.deepEqual(JSON.parse(queries[0].filter!)[0].value, ["outcome"]);
  assert.match(queries[0].fields, /metadata/);
});
