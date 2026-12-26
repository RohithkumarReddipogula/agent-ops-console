import assert from "node:assert/strict";
import { test } from "node:test";
import { DemoDataSource, newDemoState } from "../runs/demo-source.ts";
import {
  LangfuseDataSource,
  type ObservationsQuery,
  type ScoresApi,
} from "../runs/langfuse-source.ts";
import type { TraceObservation } from "../runs/mapping.ts";
import type { CallOutcome, Outcome } from "../runs/types.ts";
import { dailyOutcomes, outcomesSince } from "./daily-outcomes.ts";
import { outcomeCosts } from "./outcome-costs.ts";

const noon = new Date("2026-03-10T12:00:00.000Z");
const call = (
  runId: string,
  outcome: Outcome,
  time = "2026-03-10T10:00:00.000Z",
): CallOutcome => ({ runId, outcome, time });

const row = (costs: ReturnType<typeof outcomeCosts>, outcome: Outcome) =>
  costs.rows.find((r) => r.outcome === outcome)!;

test("totals spend and averages it over the calls with a cost", () => {
  const costs = outcomeCosts(
    [
      call("a", "booked"),
      call("b", "booked"),
      call("c", "booked"),
      call("d", "handover"),
    ],
    new Map([
      ["a", 0.01],
      ["b", 0.03],
      ["c", null],
      ["d", 0.005],
    ]),
    noon,
  );
  assert.deepEqual(row(costs, "booked"), {
    outcome: "booked",
    calls: 2,
    unpricedCalls: 1,
    spentUsd: 0.04,
    perCallUsd: 0.02,
  });
  assert.equal(row(costs, "handover").perCallUsd, 0.005);
  assert.deepEqual([costs.total.calls, costs.total.unpricedCalls], [3, 1]);
  assert.ok(Math.abs(costs.total.spentUsd! - 0.045) < 1e-12);
  assert.ok(Math.abs(costs.total.perCallUsd! - 0.015) < 1e-12);
});

test("no cost is not zero cost", () => {
  const costs = outcomeCosts(
    // "b" is missing from the costs altogether.
    [call("a", "error"), call("b", "error"), call("free", "abandoned")],
    new Map([
      ["a", null],
      ["free", 0],
    ]),
    noon,
  );
  assert.deepEqual(row(costs, "error"), {
    outcome: "error",
    calls: 0,
    unpricedCalls: 2,
    spentUsd: null,
    perCallUsd: null,
  });
  assert.deepEqual(
    [row(costs, "abandoned").calls, row(costs, "abandoned").perCallUsd],
    [1, 0],
  );
});

test("covers the same calls as the daily counts", () => {
  const calls = [
    call("before", "booked", "2026-02-24T23:59:59.999Z"),
    call("first", "booked", "2026-02-25T00:00:00.000Z"),
    call("last", "booked", "2026-03-10T23:59:59.999Z"),
    call("after", "booked", "2026-03-11T00:00:00.000Z"),
  ];
  const costs = outcomeCosts(
    calls,
    new Map(calls.map((c) => [c.runId, 1])),
    noon,
  );
  assert.equal(costs.total.calls, 2);
  assert.equal(
    dailyOutcomes(calls, noon).reduce((sum, d) => sum + d.total, 0),
    2,
  );
});

test("Langfuse costs are read by trace, whole, in batches", async () => {
  const queries: ObservationsQuery[] = [];
  const obs = (traceId: string, totalCost: number | null): TraceObservation => ({
    id: `${traceId}-${totalCost}`,
    traceId,
    parentObservationId: null,
    type: "SPAN",
    startTime: "2026-01-01T00:00:00.000Z",
    endTime: null,
    totalCost,
  });
  const noScores: ScoresApi = {
    getMany: async () => ({ data: [], meta: {} }),
    create: async () => ({ message: "Accepted" }),
  };
  const source = new LangfuseDataSource(
    {
      async getMany(query) {
        queries.push(query);
        if (queries.length > 1) return { data: [obs("t2", 0.5)], meta: {} };
        return query.cursor
          ? { data: [], meta: {} }
          : { data: [obs("t0", 0.25), obs("t0", 0.5), obs("t1", null)], meta: {} };
      },
    },
    noScores,
  );

  const ids = Array.from({ length: 101 }, (_, i) => `t${i}`);
  const costs = await source.getRunCosts(ids);
  assert.deepEqual([...costs], [["t0", 0.75], ["t1", null], ["t2", 0.5]]);
  assert.deepEqual(
    queries.map((q) => JSON.parse(q.filter!)[0].value.length),
    [100, 1],
  );
  assert.ok(queries.every((q) => q.fromStartTime === undefined));
  assert.match(queries[0].fields, /usage/);
});

test("the demo has plausible costs, with a few calls left out", async () => {
  const source = new DemoDataSource(newDemoState(), noon);
  const calls = await source.getOutcomes(outcomesSince(noon));
  const costs = outcomeCosts(
    calls,
    await source.getRunCosts(calls.map((c) => c.runId)),
    noon,
  );

  const { total } = costs;
  assert.equal(total.calls + total.unpricedCalls, calls.length);
  assert.ok(total.unpricedCalls > 0 && total.unpricedCalls < calls.length / 10);
  assert.ok(costs.rows.every((r) => r.calls > 0));
  assert.ok(costs.rows.every((r) => r.perCallUsd! > 0 && r.perCallUsd! < 0.05));
  // A booking takes more turns than a question or a failed call.
  const perCall = (outcome: Outcome) => row(costs, outcome).perCallUsd!;
  assert.ok(perCall("booked") > perCall("info_given"));
  assert.ok(perCall("info_given") > perCall("error"));

  // Today's spend is complete, so the budgets on the runs page are unaffected.
  const today = await source.getRunsSince("2026-03-10T00:00:00.000Z");
  assert.ok(today.every((r) => r.totalCostUsd !== null));
});
