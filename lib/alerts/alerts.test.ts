import assert from "node:assert/strict";
import { beforeEach, mock, test, type TestContext } from "node:test";
import { alertRules } from "../../alerts.config.ts";
import { demoBudgetsUsd } from "../runs/demo-data.ts";
import { DemoDataSource, newDemoState } from "../runs/demo-source.ts";
import type { CallOutcome, DataSource, Run } from "../runs/types.ts";
import { cachedCheck } from "./cache.ts";
import { checkAlerts } from "./check.ts";
import {
  outcomeRateAlerts,
  overBudgetAlerts,
  type Alert,
  type AlertRule,
} from "./evaluate.ts";
import { startAlertMonitor } from "./monitor.ts";
import { webhookSender } from "./webhook.ts";

// Any request that isn't a test's own fake fails it.
beforeEach(() => {
  mock.method(globalThis, "fetch", async () => {
    throw new Error("tests must not use the network");
  });
});

const DAY = "2026-03-10";
const noon = new Date(`${DAY}T12:00:00.000Z`);
const handovers: AlertRule = {
  kind: "outcome_rate",
  outcome: "handover",
  above: 0.2,
  minCalls: 10,
};

const calls = (handedOver: number, total: number, day = DAY): CallOutcome[] =>
  Array.from({ length: total }, (_, i) => ({
    runId: `${day}-${i}`,
    time: `${day}T10:00:00.000Z`,
    outcome: i < handedOver ? "handover" : "booked",
  }));

const run = (totalCostUsd: number): Run => ({
  id: "r",
  agentName: "a",
  startTime: noon.toISOString(),
  durationMs: 1,
  totalCostUsd,
  stepCount: 1,
  status: "success",
  outcome: null,
});

const alert: Alert = { key: "k", kind: "over_budget", day: DAY, message: "Over" };

/** A stand-in for fetch that answers with `statuses` in turn, then 200. */
function fakeFetch(...statuses: number[]) {
  const requests: { url: string; init: RequestInit }[] = [];
  const post = (async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return new Response(null, { status: statuses.shift() ?? 200 });
  }) as typeof fetch;
  return { requests, post };
}

const quiet = (t: TestContext) => t.mock.method(console, "error", () => {});

test("a rate fires above the threshold, not at it", () => {
  assert.deepEqual(outcomeRateAlerts(calls(2, 10), [handovers], DAY), []);
  const [fired] = outcomeRateAlerts(calls(3, 10), [handovers], DAY);
  assert.equal(
    fired.message,
    "Handover rate is 30% today (3 of 10 calls), above 20%",
  );
});

test("a rate waits for enough calls, and counts only the day's", () => {
  assert.deepEqual(outcomeRateAlerts(calls(9, 9), [handovers], DAY), []);
  const yesterday = calls(10, 10, "2026-03-09");
  assert.deepEqual(outcomeRateAlerts(yesterday, [handovers], DAY), []);
});

test("a rule that could never work is rejected", () => {
  for (const bad of [{ above: 20 }, { minCalls: 0 }, { outcome: "won" }]) {
    const rule = { ...handovers, ...bad } as AlertRule;
    assert.throws(() => outcomeRateAlerts([], [rule], DAY), /Invalid alert rule/);
  }
});

test("budget alerts fire only for spend over budget", () => {
  assert.deepEqual(overBudgetAlerts([run(1)], { a: 1 }, DAY), []);
  const [fired] = overBudgetAlerts([run(1.5)], { a: 1 }, DAY);
  assert.match(fired.message, /^a is over its daily budget: \$1\.5000 spent/);
});

test("the configured rules both fire on the demo data", async () => {
  const source = new DemoDataSource(newDemoState(), noon);
  const { alerts, failed } = await checkAlerts(
    () => source,
    alertRules,
    demoBudgetsUsd,
    noon,
  );
  assert.equal(failed, false);
  assert.deepEqual(
    alerts.map((a) => a.kind),
    ["over_budget", "outcome_rate"],
  );
});

test("one kind of rule failing doesn't hide the other", async (t) => {
  quiet(t);
  const source = {
    getRunsSince: async () => {
      throw new Error("too many observations");
    },
    getOutcomes: async () => calls(5, 10),
  } as unknown as DataSource;
  const result = await checkAlerts(() => source, [{ kind: "over_budget" }, handovers], {}, noon);
  assert.equal(result.failed, true);
  assert.deepEqual(result.alerts.map((a) => a.kind), ["outcome_rate"]);
});

test("only the data a rule needs is read", async () => {
  const source = { getOutcomes: async () => [] } as unknown as DataSource;
  const result = await checkAlerts(() => source, [handovers], {}, noon);
  assert.deepEqual(result, { alerts: [], failed: false });
});

test("a check is reused for its lifetime, but not across days or after failing", async () => {
  let count = 0;
  let failed = false;
  const check = cachedCheck(async () => {
    count += 1;
    return { alerts: [], failed };
  }, 60_000);
  const at = (time: string) => check(new Date(time));

  await at("2026-03-10T23:58:00Z");
  await at("2026-03-10T23:58:59Z");
  assert.equal(count, 1);
  await at("2026-03-10T23:59:30Z");
  assert.equal(count, 2);
  failed = true;
  await at("2026-03-11T00:00:00Z");
  assert.equal(count, 3);
  await at("2026-03-11T00:00:01Z");
  assert.equal(count, 4);
});

test("the webhook gets each alert once", async () => {
  const { requests, post } = fakeFetch();
  const send = webhookSender("https://hooks.test/x", { fetch: post });
  await send([alert]);
  await send([alert, { ...alert, key: "other" }]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, "https://hooks.test/x");
  assert.equal(requests[0].init.method, "POST");
  assert.deepEqual(JSON.parse(requests[0].init.body as string), {
    text: "Over",
    kind: "over_budget",
    day: DAY,
    demo: false,
  });
});

test("demo alerts say so", async () => {
  const { requests, post } = fakeFetch();
  await webhookSender("https://hooks.test/x", { demo: true, fetch: post })([alert]);
  assert.equal(JSON.parse(requests[0].init.body as string).text, "[demo] Over");
});

test("a failed send is retried, and the log doesn't show the URL", async (t) => {
  const log = quiet(t);
  const { requests, post } = fakeFetch(500);
  const send = webhookSender("https://hooks.test/secret", { fetch: post });
  await send([alert]);
  await send([alert]);
  await send([alert]);
  assert.equal(requests.length, 2);

  const broken = (async () => {
    throw new TypeError("Failed to parse URL from secret");
  }) as typeof fetch;
  await webhookSender("secret", { fetch: broken })([alert]);
  assert.equal(log.mock.callCount(), 2);
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map((c) => c.arguments)), /secret/);
});

test("without a URL nothing is checked or sent", () => {
  const check = mock.fn(async () => ({ alerts: [alert], failed: false }));
  const { requests, post } = fakeFetch();
  for (const url of [undefined, ""]) {
    assert.equal(startAlertMonitor(url, check, { fetch: post }), null);
  }
  assert.equal(check.mock.callCount(), 0);
  assert.equal(requests.length, 0);
});

test("the monitor checks at once and then on its timer", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const check = mock.fn(async () => ({ alerts: [alert], failed: false }));
  const { requests, post } = fakeFetch(503);
  quiet(t);
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  const stop = startAlertMonitor("https://hooks.test/x", check, {
    fetch: post,
    everyMs: 1000,
  })!;
  await settle();
  assert.equal(requests.length, 1);
  t.mock.timers.tick(1000);
  await settle();
  assert.equal(requests.length, 2);
  t.mock.timers.tick(1000);
  await settle();
  assert.equal(check.mock.callCount(), 3);
  assert.equal(requests.length, 2);
  stop();
  t.mock.timers.tick(5000);
  assert.equal(check.mock.callCount(), 3);
});
