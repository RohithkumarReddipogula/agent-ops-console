import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LangfuseDataSource,
  type ObservationsQuery,
  type ScoresApi,
} from "../runs/langfuse-source.ts";
import type { TraceObservation } from "../runs/mapping.ts";
import type { Escalation, MessageEvent } from "../runs/types.ts";
import { recordReview } from "./record.ts";

function obs(overrides: Partial<TraceObservation>): TraceObservation {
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

const escalated = [
  obs({ id: "root", parentObservationId: null, name: "call" }),
  obs({
    id: "said",
    name: "stt",
    startTime: "2026-01-01T00:00:01.000Z",
    output: "Please call me back",
  }),
  obs({
    id: "msg",
    type: "TOOL",
    name: "tool:take_message",
    startTime: "2026-01-01T00:00:02.000Z",
    input: { reason_category: "callback" },
  }),
];

/** The first event of an escalation, which must be a message. */
function message(escalation: Escalation): MessageEvent {
  const [event] = escalation.events;
  assert.equal(event.kind, "message");
  return event as MessageEvent;
}

function handover(overrides: Partial<TraceObservation> = {}) {
  return obs({
    id: "handover",
    name: "handover",
    startTime: "2026-01-01T00:00:01.000Z",
    metadata: { reason: "crisis" },
    ...overrides,
  });
}

function fakeObservations(all: TraceObservation[]) {
  return {
    async getMany(query: ObservationsQuery) {
      const filter = query.filter ? JSON.parse(query.filter)[0] : null;
      const data = all.filter(
        (o) =>
          (!query.traceId || o.traceId === query.traceId) &&
          (!filter ||
            filter.value.includes(
              filter.column === "name" ? o.name : o.traceId,
            )),
      );
      return { data, meta: {} };
    },
  };
}

/** Stores scores by id, so writing the same id again replaces it. */
function fakeScores() {
  const stored = new Map<string, Parameters<ScoresApi["create"]>[0][number]>();
  const api: ScoresApi = {
    async getMany(query) {
      const ids = query.traceId.split(",");
      const data = [...stored.values()]
        .filter((s) => s.name === query.name && ids.includes(s.traceId))
        .map((s) => ({ ...s, subject: { id: s.traceId } }));
      return { data, meta: {} };
    },
    async create(scores) {
      for (const score of scores) stored.set(score.id, score);
      return { message: "Accepted" };
    },
  };
  return { api, stored };
}

function setup(observations = escalated) {
  const scores = fakeScores();
  const source = new LangfuseDataSource(
    fakeObservations(observations),
    scores.api,
  );
  return { source, scores };
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  const all = { runId: "t1", verdict: "approved", reviewer: "Sam", ...fields };
  for (const [name, value] of Object.entries(all)) data.set(name, value);
  return data;
}

const now = new Date("2026-02-03T04:05:06.000Z");

test("records who approved and when, and reads it back", async () => {
  const { source, scores } = setup();
  const state = await recordReview(source, form({ reviewer: "  Sam " }), now);

  const decision = {
    verdict: "approved",
    reviewer: "Sam",
    decidedAt: "2026-02-03T04:05:06.000Z",
    correction: null,
  };
  assert.deepEqual(state.decision, decision);
  assert.equal(state.message, null);
  assert.deepEqual([...scores.stored.values()], [
    {
      id: "escalation_review-t1",
      traceId: "t1",
      name: "escalation_review",
      value: "approved",
      dataType: "CATEGORICAL",
      comment: undefined,
      metadata: { reviewer: "Sam", decidedAt: decision.decidedAt },
      timestamp: decision.decidedAt,
    },
  ]);
  const [escalation] = await source.getEscalations();
  assert.deepEqual(escalation.decision, decision);
});

test("records a correction with its text", async () => {
  const { source } = setup();
  await recordReview(
    source,
    form({ verdict: "corrected", correction: "Should have booked" }),
    now,
  );
  const [escalation] = await source.getEscalations();
  assert.equal(escalation.decision?.verdict, "corrected");
  assert.equal(escalation.decision?.correction, "Should have booked");
});

test("drops correction text typed before approving", async () => {
  const { source } = setup();
  const state = await recordReview(source, form({ correction: "stray" }), now);
  assert.equal(state.decision?.correction, null);
});

test("saves nothing when the form is incomplete or wrong", async () => {
  const { source, scores } = setup();
  const bad: Record<string, string>[] = [
    { runId: "" },
    { verdict: "" },
    { verdict: "rejected" },
    { reviewer: "   " },
    { reviewer: "x".repeat(101) },
    { verdict: "corrected", correction: " " },
    { verdict: "corrected", correction: "x".repeat(2001) },
  ];
  for (const fields of bad) {
    const state = await recordReview(source, form(fields), now);
    assert.equal(state.decision, null, JSON.stringify(fields));
    assert.ok(state.message, JSON.stringify(fields));
  }
  assert.equal(scores.stored.size, 0);
});

test("keeps what was typed when rejecting a form", async () => {
  const { source } = setup();
  const state = await recordReview(source, form({ verdict: "corrected" }), now);
  assert.deepEqual(state.values, { reviewer: "Sam", correction: "" });
});

test("does not overwrite an earlier decision", async () => {
  const { source } = setup();
  await recordReview(source, form({}), now);
  const state = await recordReview(
    source,
    form({ reviewer: "Alex", verdict: "corrected", correction: "No" }),
    new Date("2026-02-04T00:00:00.000Z"),
  );
  assert.equal(state.decision?.reviewer, "Sam");
  assert.match(state.message ?? "", /already reviewed/);
  const [escalation] = await source.getEscalations();
  assert.equal(escalation.decision?.reviewer, "Sam");
});

test("refuses a run that was not escalated or does not exist", async () => {
  const { source, scores } = setup(escalated.slice(0, 2));
  for (const runId of ["t1", "nope"]) {
    const state = await recordReview(source, form({ runId }), now);
    assert.equal(state.decision, null);
    assert.match(state.message ?? "", /not in the review queue/);
  }
  assert.equal(scores.stored.size, 0);
});

test("reports a score that Langfuse rejects or cannot take", async (t) => {
  t.mock.method(console, "error", () => {});
  const failures: ScoresApi["create"][] = [
    async () => ({ rejected: 1, errors: [{ message: "bad score" }] }),
    async () => {
      throw new Error("network down");
    },
  ];
  for (const create of failures) {
    const source = new LangfuseDataSource(fakeObservations(escalated), {
      ...fakeScores().api,
      create,
    });
    const state = await recordReview(source, form({}), now);
    assert.equal(state.decision, null);
    assert.match(state.message ?? "", /Could not save/);
  }
});

test("lists escalations with their evidence, newest first", async () => {
  const later = obs({
    id: "msg2",
    traceId: "t2",
    type: "TOOL",
    name: "tool:take_message",
    level: "ERROR",
    startTime: "2026-01-02T00:00:00.000Z",
  });
  const { source } = setup([
    ...escalated,
    later,
    obs({ traceId: "quiet", name: "stt" }),
  ]);
  const [first, second, ...rest] = await source.getEscalations();

  assert.equal(rest.length, 0);
  assert.equal(first.run.id, "t2");
  assert.equal(message(first).failed, true);
  assert.equal(message(first).input, null);
  assert.equal(second.run.id, "t1");
  assert.equal(message(second).input, '{"reason_category":"callback"}');
  assert.deepEqual(
    second.context.map((c) => [c.kind, c.text]),
    [["caller", "Please call me back"]],
  );
  assert.equal(second.decision, null);
});

test("ignores same-named scores the console did not write", async () => {
  const { source, scores } = setup();
  scores.stored.set("manual", {
    id: "manual",
    traceId: "t1",
    name: "escalation_review",
    value: "approved",
    dataType: "CATEGORICAL",
    metadata: {},
    timestamp: now.toISOString(),
  });
  const [escalation] = await source.getEscalations();
  assert.equal(escalation.decision, null);
});

test("lists a handover with its reason and the turn that caused it", async () => {
  for (const reason of ["crisis", "human_request", "handover_strikes"]) {
    // Same timestamp as the caller's turn, and returned ahead of it.
    const { source } = setup([
      escalated[0],
      handover({ metadata: { reason } }),
      escalated[1],
      obs({ id: "later", startTime: "2026-01-01T00:00:09.000Z" }),
    ]);
    const [escalation] = await source.getEscalations();

    assert.deepEqual(escalation.events, [
      {
        kind: "handover",
        stepId: "handover",
        time: "2026-01-01T00:00:01.000Z",
        reason,
      },
    ]);
    assert.deepEqual(
      escalation.context.map((c) => c.stepId),
      ["said"],
    );
  }
});

test("keeps a handover and a later message on one item, in order", async () => {
  const { source } = setup([...escalated, handover()]);
  const [escalation, ...rest] = await source.getEscalations();

  assert.equal(rest.length, 0);
  assert.deepEqual(
    escalation.events.map((e) => e.kind),
    ["handover", "message"],
  );
  assert.deepEqual(
    escalation.context.map((c) => c.stepId),
    ["said"],
  );
});

test("orders handovers and messages together, newest first", async () => {
  const { source } = setup([
    ...escalated,
    handover({ traceId: "t2", startTime: "2026-01-02T00:00:00.000Z" }),
  ]);
  const ids = (await source.getEscalations()).map((e) => e.run.id);
  assert.deepEqual(ids, ["t2", "t1"]);
});

test("still lists a handover that has no reason", async () => {
  const { source } = setup([handover({ metadata: {} })]);
  const [escalation] = await source.getEscalations();
  assert.equal(escalation.events[0].kind, "handover");
  assert.equal(
    escalation.events[0].kind === "handover" && escalation.events[0].reason,
    null,
  );
});

test("records a decision on a run that was only handed over", async () => {
  const { source } = setup([escalated[0], escalated[1], handover()]);
  const state = await recordReview(source, form({}), now);
  assert.equal(state.decision?.verdict, "approved");
  const [escalation] = await source.getEscalations();
  assert.equal(escalation.decision?.reviewer, "Sam");
});

test("leaves out a wrapping span whose parent is not in the trace", async () => {
  const { source } = setup([
    obs({
      id: "root",
      name: "call",
      parentObservationId: "never-exported",
      isRootObservation: true,
    }),
    ...escalated.slice(1),
    handover(),
  ]);
  const [escalation] = await source.getEscalations();
  assert.deepEqual(
    escalation.context.map((c) => c.stepId),
    ["said"],
  );
});
