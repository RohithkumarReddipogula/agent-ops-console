import assert from "node:assert/strict";
import { test } from "node:test";
import { recordReview } from "../review/record.ts";
import { budgetRows, utcDay } from "../spend/daily-spend.ts";
import { demoBudgetsUsd } from "./demo-data.ts";
import { DemoDataSource, newDemoState } from "./demo-source.ts";
import { AlreadyDecidedError, NotEscalatedError } from "./errors.ts";
import { getDailyBudgets, getDataSource, isDemoMode } from "./index.ts";
import { dataSourceKind } from "./source-kind.ts";
import type { ReviewDecision } from "./types.ts";

const noon = new Date("2026-03-10T12:00:00.000Z");
const demo = () => new DemoDataSource(newDemoState(), noon);

const approved: ReviewDecision = {
  verdict: "approved",
  reviewer: "Sam",
  decidedAt: noon.toISOString(),
  correction: null,
};

test("demo is the default only without any Langfuse key", () => {
  assert.equal(dataSourceKind({}), "demo");
  assert.equal(dataSourceKind({ LANGFUSE_PUBLIC_KEY: "" }), "demo");
  assert.equal(dataSourceKind({ LANGFUSE_PUBLIC_KEY: "pk" }), "langfuse");
  assert.equal(dataSourceKind({ LANGFUSE_SECRET_KEY: "sk" }), "langfuse");
});

test("DATA_SOURCE wins over the keys", () => {
  const keys = { LANGFUSE_PUBLIC_KEY: "pk", LANGFUSE_SECRET_KEY: "sk" };
  assert.equal(dataSourceKind({ ...keys, DATA_SOURCE: "demo" }), "demo");
  assert.equal(dataSourceKind({ DATA_SOURCE: "langfuse" }), "langfuse");
});

test("demo mode never calls out, even with keys present", async (t) => {
  const saved = { ...process.env };
  t.after(() => {
    process.env = saved;
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("demo mode must not use the network");
  });
  Object.assign(process.env, {
    DATA_SOURCE: "demo",
    LANGFUSE_PUBLIC_KEY: "pk",
    LANGFUSE_SECRET_KEY: "sk",
  });

  assert.equal(isDemoMode(), true);
  assert.equal(getDailyBudgets(), demoBudgetsUsd);
  const source = getDataSource();
  assert.ok(source instanceof DemoDataSource);
  const { runs } = await source.getRuns(50);
  await source.getRun(runs[0].id);
  await source.getRunsSince(`${utcDay(new Date())}T00:00:00.000Z`);
  const [escalation] = await source.getEscalations();
  await source.recordDecision(escalation.run.id, approved);
  // A second source, as another request would build, sees the decision.
  await assert.rejects(
    getDataSource().recordDecision(escalation.run.id, approved),
    AlreadyDecidedError,
  );
  assert.equal(fetch.mock.callCount(), 0);
});

test("has the promised mix of runs", async () => {
  const source = demo();
  const runs = await source.getRunsSince("2026-03-10T00:00:00.000Z");
  assert.equal(runs.length, 16);
  assert.ok(runs.every((r) => r.outcome !== null));
  assert.deepEqual(
    runs.filter((r) => r.status !== "success").map((r) => [r.id, r.status]),
    [["demo-run-failed", "error"]],
  );

  // Only today's escalations are left to review.
  const waiting = (await source.getEscalations()).filter((e) => !e.decision);
  assert.ok(waiting.every((e) => utcDay(e.run.startTime) === "2026-03-10"));
  const events = waiting.flatMap((e) => e.events);
  assert.deepEqual(
    events.flatMap((e) => (e.kind === "handover" ? [e.reason] : [])).sort(),
    ["crisis", "handover_strikes", "handover_strikes", "human_request", "human_request", "human_request", "human_request"],
  );
  assert.equal(events.filter((e) => e.kind === "message").length, 1);
});

test("exactly one agent is over budget", async () => {
  const runs = await demo().getRunsSince("2026-03-10T00:00:00.000Z");
  const rows = budgetRows(runs, demoBudgetsUsd, "2026-03-10");
  assert.deepEqual(
    rows.map((r) => [r.agentName, r.isOver]),
    [["demo-billing", true], ["demo-reception", false]],
  );
});

test("runs rarely cost the same", async () => {
  const { runs } = await demo().getRuns(50);
  // Compared at the four decimals the console shows.
  const priced = runs.flatMap((r) => r.totalCostUsd ?? []);
  const costs = new Set(priced.map((c) => c.toFixed(4)));
  assert.ok(costs.size >= priced.length * 0.8, `${costs.size} of ${priced.length}`);
});

test("every run has steps with timings that add up", async () => {
  const source = demo();
  for (const run of (await source.getRuns(50)).runs) {
    const detail = (await source.getRun(run.id))!;
    assert.equal(detail.steps.length, run.stepCount);
    assert.ok(detail.steps.every((s) => s.durationMs! > 0), run.id);
    assert.ok(run.durationMs! < 120_000, run.id);
    const cost = detail.steps.reduce((sum, s) => sum + (s.costUsd ?? 0), 0);
    assert.ok(Math.abs(cost - run.totalCostUsd!) < 1e-9, run.id);
  }
  assert.equal(await source.getRun("nope"), null);
});

test("runs are dated today, at any time of day", async () => {
  for (const time of ["00:00:00.000", "00:05:00.000", "23:59:59.999"]) {
    const now = new Date(`2026-03-10T${time}Z`);
    const source = new DemoDataSource(newDemoState(), now);
    const runs = await source.getRunsSince("2026-03-10T00:00:00.000Z");
    assert.equal(runs.length, 16);
    assert.ok(runs.every((r) => utcDay(r.startTime) === "2026-03-10"), time);
  }
});

test("times hold within a day and move on the next", async () => {
  const state = newDemoState();
  const first = async (now: string) =>
    (await new DemoDataSource(state, new Date(now)).getRuns(1)).runs[0]
      .startTime;
  const morning = await first("2026-03-10T09:00:00.000Z");
  assert.equal(await first("2026-03-10T18:00:00.000Z"), morning);
  assert.equal(utcDay(await first("2026-03-11T09:00:00.000Z")), "2026-03-11");
});

test("pages newest first without repeats", async () => {
  const source = demo();
  const seen: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await source.getRuns(3, cursor);
    seen.push(...page.runs.map((r) => r.id));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  const all = (await source.getRuns(1000)).runs.map((r) => r.id);
  assert.deepEqual(seen, all);
});

test("earlier escalations are already reviewed", async () => {
  const source = demo();
  const old = (await source.getEscalations()).filter(
    (e) => utcDay(e.run.startTime) < "2026-03-10",
  );
  assert.ok(old.length > 0);
  assert.ok(old.every((e) => e.decision?.reviewer === "Demo reviewer"));
  await assert.rejects(
    source.recordDecision(old[0].run.id, approved),
    AlreadyDecidedError,
  );
});

test("reviews work through the same form handling", async () => {
  const source = demo();
  const form = new FormData();
  form.set("runId", "demo-run-take-message");
  form.set("verdict", "approved");
  form.set("reviewer", "Sam");
  assert.equal((await recordReview(source, form, noon)).message, null);

  const reviewed = (await source.getEscalations()).filter(
    (e) => e.decision && e.decision.reviewer === "Sam",
  );
  assert.deepEqual(reviewed.map((e) => e.run.id), ["demo-run-take-message"]);
  await assert.rejects(
    source.recordDecision("demo-run-booking", approved),
    NotEscalatedError,
  );
});
