import assert from "node:assert/strict";
import { test } from "node:test";
import { DemoDataSource, newDemoState } from "../runs/demo-source.ts";
import type { CallOutcome } from "../runs/types.ts";
import { dailyOutcomes, outcomesSince } from "./daily-outcomes.ts";

const noon = new Date("2026-03-10T12:00:00.000Z");
const call = (time: string, outcome: CallOutcome["outcome"]): CallOutcome => ({
  runId: time,
  time,
  outcome,
});

test("the window is 14 UTC days ending today", () => {
  assert.equal(outcomesSince(noon), "2026-02-25T00:00:00.000Z");
  const days = dailyOutcomes([], noon);
  assert.equal(days.length, 14);
  assert.equal(days[0].day, "2026-02-25");
  assert.equal(days.at(-1)!.day, "2026-03-10");
  assert.ok(days.every((d) => d.total === 0));
});

test("counts calls on their UTC day and drops those outside the window", () => {
  const days = dailyOutcomes(
    [
      call("2026-02-24T23:59:59.999Z", "booked"),
      call("2026-02-25T00:00:00.000Z", "booked"),
      call("2026-03-10T00:30:00+01:00", "handover"),
      call("2026-03-10T01:00:00.000Z", "handover"),
      call("2026-03-10T02:00:00.000Z", "error"),
    ],
    noon,
  );
  assert.equal(days[0].counts.booked, 1);
  assert.equal(days.at(-2)!.counts.handover, 1);
  const today = days.at(-1)!;
  assert.deepEqual([today.total, today.counts.handover, today.counts.error], [2, 1, 1]);
  assert.equal(days.reduce((sum, d) => sum + d.total, 0), 4);
});

test("the demo fills all 14 days, with handovers rising at the end", async () => {
  // Also at the very start of a day, when today's calls are squeezed together.
  for (const now of [noon, new Date("2026-03-10T00:00:00.000Z")]) {
    const source = new DemoDataSource(newDemoState(), now);
    const days = dailyOutcomes(await source.getOutcomes(outcomesSince(now)), now);
    assert.ok(days.every((d) => d.total >= 10));

    const share = (slice: typeof days) =>
      slice.reduce((n, d) => n + d.counts.handover, 0) /
      slice.reduce((n, d) => n + d.total, 0);
    assert.ok(share(days.slice(0, 10)) < 0.12);
    assert.ok(share(days.slice(-4)) > 0.25);
    const recent = days.slice(-4).map((d) => d.counts.handover / d.total);
    assert.deepEqual(recent, recent.toSorted((a, b) => a - b));
  }
});
