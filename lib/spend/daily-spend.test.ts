import assert from "node:assert/strict";
import { test } from "node:test";
import type { Run } from "../runs/types.ts";
import { budgetRows, dailySpend } from "./daily-spend.ts";

function run(
  agentName: string,
  startTime: string,
  totalCostUsd: number | null,
): Run {
  return {
    id: `${agentName}-${startTime}`,
    agentName,
    startTime,
    durationMs: 1,
    totalCostUsd,
    stepCount: 1,
    status: "success",
    outcome: null,
  };
}

const DAY = "2026-03-02";
const noon = `${DAY}T12:00:00.000Z`;

test("sums cost per agent per day", () => {
  assert.deepEqual(
    dailySpend([
      run("a", noon, 1),
      run("a", `${DAY}T13:00:00.000Z`, 2),
      run("b", noon, 4),
      run("a", "2026-03-01T12:00:00.000Z", 8),
    ]).map((s) => [s.agentName, s.day, s.spentUsd, s.runCount]),
    [
      ["a", DAY, 3, 2],
      ["b", DAY, 4, 1],
      ["a", "2026-03-01", 8, 1],
    ],
  );
});

test("days break at UTC midnight, whatever the timestamp's offset", () => {
  assert.deepEqual(
    dailySpend([
      run("a", "2026-03-01T23:59:59.999Z", 1),
      run("a", "2026-03-02T00:00:00.000Z", 2),
      run("a", "2026-03-01T20:00:00.000-05:00", 4),
    ]).map((s) => [s.day, s.spentUsd]),
    [
      ["2026-03-01", 1],
      [DAY, 6],
    ],
  );
});

test("counts runs without a cost instead of treating them as free", () => {
  const [spend] = dailySpend([run("a", noon, null), run("a", noon, 0)]);
  assert.equal(spend.spentUsd, 0);
  assert.equal(spend.runCount, 2);
  assert.equal(spend.unpricedRunCount, 1);
});

test("is over only when spend exceeds the budget", () => {
  const over = (cost: number) =>
    budgetRows([run("a", noon, cost)], { a: 1 }, DAY)[0].isOver;
  assert.equal(over(0.99), false);
  assert.equal(over(1), false);
  assert.equal(over(1.000001), true);
});

test("float error in a sum does not flag an agent", () => {
  const runs = [run("a", noon, 0.1), run("a", noon, 0.2)];
  assert.equal(budgetRows(runs, { a: 0.3 }, DAY)[0].isOver, false);
});

test("lists budgeted and active agents for one day, over budget first", () => {
  const rows = budgetRows(
    [
      run("unbudgeted", noon, 100),
      run("spender", noon, 3),
      run("yesterday", "2026-03-01T12:00:00.000Z", 9),
    ],
    { idle: 1, spender: 2 },
    DAY,
  );
  assert.deepEqual(
    rows.map((r) => [r.agentName, r.spentUsd, r.budgetUsd, r.isOver]),
    [
      ["spender", 3, 2, true],
      ["idle", 0, 1, false],
      ["unbudgeted", 100, null, false],
    ],
  );
});

test("an agent named like an object property has no budget", () => {
  const [row] = budgetRows([run("constructor", noon, 1)], {}, DAY);
  assert.equal(row.budgetUsd, null);
});

test("rejects a budget that is not a non-negative number", () => {
  assert.throws(() => budgetRows([], { a: -1 }, DAY), /Invalid daily budget/);
  assert.throws(() => budgetRows([], { a: NaN }, DAY), /Invalid daily budget/);
});
