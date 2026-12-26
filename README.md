# Agent Ops Console

**Live demo: https://agent-ops-console-production.up.railway.app**

The public demo runs on synthetic data; the real deployment reads from Langfuse.

A table of recent agent runs at `/runs`, a step timeline for each at `/runs/[id]`, the daily mix of call outcomes at `/outcomes`, and a review queue of escalated runs at `/review`, read from Langfuse or from built-in [demo data](#demo-mode).

## Setup

Requires Node.js 22.18 or later. To try it with made-up data, run `npm install` and `npm run dev` with no Langfuse keys. To show your own runs, create `.env.local`, which git ignores:

```bash
LANGFUSE_SECRET_KEY=sk-lf-...
LANGFUSE_PUBLIC_KEY=pk-lf-...
LANGFUSE_BASE_URL=https://cloud.langfuse.com  # the URL of your Langfuse region or instance
DATA_SOURCE=langfuse                          # or demo; see Demo mode
```

Then run `npm install` and `npm run dev`, and open http://localhost:3000, which redirects to `/runs`. `npm test` runs the data layer, demo, spend, outcomes, alert and review tests without calling Langfuse.

The console has no authentication. Anyone who can reach the server can see the runs, and can record review decisions under any name.

## Demo mode

Demo mode is on when `DATA_SOURCE=demo`, or when `DATA_SOURCE` is unset and neither Langfuse key is set. With only one key set, the console uses Langfuse and reports the missing one. A banner on every page says the data is synthetic.

It serves made-up calls built in [`lib/runs/demo-data.ts`](lib/runs/demo-data.ts) and never calls Langfuse. They cover 14 days: a steady mix of outcomes, then handovers rising over the last three days and today. Today has ten hand-written calls, including a failed run and a costly one that puts `demo-billing` over budget, and six more, mostly handovers.

- Today's calls are dated between midnight (UTC) and the first page load of the day; earlier days' calls are in office hours.
- Escalations from before today are already marked reviewed.
- The runs table shows the newest 50, so older demo calls appear only in the outcomes view and the review queue.
- Demo agents use their own budgets, in the same file, not `budgets.config.ts`.
- Review decisions are kept in memory and lost when the server restarts.

## Daily budgets

Set a budget per agent, in USD, in [`budgets.config.ts`](budgets.config.ts). Keys are agent names as shown in the Agent column. The runs page shows today's spend against each budget and flags an agent once it has spent more than its budget. Agents that ran today without a budget are listed too.

- Days are UTC, and a run's whole cost counts on the day it started.
- Runs that report no cost add nothing; the page says how many there are.
- Every page load reads all of today's observations, separately from the table. Past 20,000 the section shows an error instead of a partial total.

## Outcomes

Each row of the runs table shows how the call ended, and `/outcomes` shows the mix per day over the last 14 days, as a chart and a table of counts.

- **Where it comes from:** praxis-telefon records a span named `outcome` as a call ends, with `metadata.outcome` set to `booked`, `cancelled`, `message_taken`, `info_given`, `handover`, `abandoned` or `error`.
- A run without that span, or with any other value, shows `—` and is not counted in the chart. That includes calls still running and calls made before the agent recorded outcomes.
- Days are UTC, and a call counts on the day its outcome was recorded, which is when it ended.
- Outcome is separate from Status: a call with a failed tool step has status `error` but can still end as `abandoned` or `booked`.

## Alerts

Firing alerts are listed at the top of every page. Rules are in [`alerts.config.ts`](alerts.config.ts) and look at the current UTC day:

| Rule | Fires when |
| --- | --- |
| `{ kind: "over_budget" }` | An agent has spent more than its [daily budget](#daily-budgets). One alert per agent |
| `{ kind: "outcome_rate", outcome, above, minCalls }` | `outcome` is more than the share `above` (0 to 1) of the day's calls, once there are at least `minCalls` |

As shipped: any agent over budget, and handovers above 20% of at least 10 calls. Outcome rates cover all agents together, and only calls that [recorded an outcome](#outcomes).

- Pages reuse a check for up to a minute. The banner is part of the shared layout, so reload to update it; moving between pages may not.
- If a rule can't be evaluated, the banner says so rather than showing nothing.

### Webhook

Set `ALERT_WEBHOOK_URL` to have firing alerts posted to it. Unset, nothing is sent.

```json
{ "text": "Handover rate is 30% today (3 of 10 calls), above 20%", "kind": "outcome_rate", "day": "2026-03-10", "demo": false }
```

`text` is what Slack-style incoming webhooks display.

- The server checks when it starts and every five minutes after, whether or not anyone has a page open. This needs a long-running server (`npm start` or `npm run dev`), not a serverless host.
- Each alert is sent once per day. A failed send is retried at the next check, and redirects count as failures.
- What was sent is kept in memory: a restart sends firing alerts again, and several server instances each send their own.
- In demo mode the alerts are about synthetic data: `text` starts with `[demo]` and `demo` is `true`.

## Review queue

`/review` lists the runs the agent escalated, with what led up to each, and lets a reviewer approve the escalation or correct it.

- **What counts as escalated:** a step named `tool:take_message` (praxis-telefon taking a message for staff) or `handover` (it handed the call to a human). The names are in [`lib/runs/escalation.ts`](lib/runs/escalation.ts).
- **Handover reasons:** read from the step's `metadata.reason`: `crisis` (emergency or suicide risk), `human_request` or `handover_strikes` (the agent could not understand the caller). Calls made before the agent recorded this step are listed only if it took a message.
- **Evidence:** those steps and up to 12 others leading up to the last of them. Caller and agent text appears only if the agent runs with `TRACING_CAPTURE_CONTENT` on; the handover reason appears either way.
- **Decisions:** saved on the trace as a Langfuse score named `escalation_review` (`approved` or `corrected`), with the correction as its comment and the reviewer and time in its metadata. The reviewer's name is typed in, not verified.
- A run takes one decision. Two sent at the same moment can both be accepted, and the later one wins. Langfuse ingests scores asynchronously, so a reload right after saving may still show the run as waiting.

## Data source interface

The pages read and write only through `DataSource`, defined in [`lib/runs/types.ts`](lib/runs/types.ts):

```ts
interface DataSource {
  getRuns(limit: number, cursor?: string): Promise<RunsPage>; // { runs, nextCursor }
  getRun(id: string): Promise<RunDetail | null>;              // Run plus steps, or null
  getRunsSince(since: string): Promise<Run[]>;                // all runs active since then
  getOutcomes(since: string): Promise<CallOutcome[]>;         // one per call that recorded one
  getEscalations(): Promise<Escalation[]>;                    // runs for the review queue
  recordDecision(runId: string, decision: ReviewDecision): Promise<void>;
}
```

`getRuns` returns runs newest first. `cursor` is an opaque string taken from the previous page's `nextCursor`, which is `null` on the last page.

| `Run` field | Type | How the Langfuse source derives it |
| --- | --- | --- |
| `id` | `string` | Trace ID |
| `agentName` | `string` | The root's trace name, else its name, else any trace name, else `(unnamed)`. See below for what counts as the root |
| `startTime` | `string` (ISO 8601) | Earliest observation start |
| `durationMs` | `number \| null` | Latest end minus earliest start, but at least the longest step. `null` while running or with no end times |
| `totalCostUsd` | `number \| null` | Sum of observation costs. `null` if none reports a cost |
| `stepCount` | `number` | Number of observations, not counting a single root that wraps the others |
| `status` | `"success" \| "error" \| "running"` | `error` if any observation has level `ERROR`, else `running` if a root has no end time, else `success` |
| `outcome` | `Outcome \| null` | `metadata.outcome` of the latest `outcome` span; see [Outcomes](#outcomes) |

A root is an observation Langfuse flags as one and whose parent is not in the trace, because nested steps can be flagged too. Names come from the root only when there is exactly one.

`RunDetail` adds `steps`, one per counted observation, in start order:

| `Step` field | How the Langfuse source derives it |
| --- | --- |
| `id`, `name`, `type`, `startTime` | From the observation |
| `durationMs` | `metadata.latency_ms` if it is a number, else end minus start |
| `model` | Observation model |
| `provider` | `metadata.provider` |
| `inputTokens`, `outputTokens` | `usageDetails.input` and `usageDetails.output` |
| `costUsd` | Observation total cost |
| `isError` | Level is `ERROR` |

Missing values are `null`. Set `latency_ms` and `provider` in your instrumentation to fill those columns accurately.

The Langfuse source ([`lib/runs/langfuse-source.ts`](lib/runs/langfuse-source.ts)) uses the v2 observations API, which needs Langfuse Cloud or a self-hosted v4 or later.

## Pointing it at a different agent

The console shows every trace in the Langfuse project that its keys belong to. It has no per-agent setting or filter.

- **The agent logs to another Langfuse project:** put that project's keys and base URL in `.env.local`, then restart the server.
- **Several agents log to one project:** they all appear in the same table. Give each a distinct trace name (or root observation name) in its instrumentation so the Agent column tells them apart.
- **The agent does not log to Langfuse:** write a class that implements `DataSource`, return it from `getDataSource()` in [`lib/runs/index.ts`](lib/runs/index.ts) for a new `DATA_SOURCE` value, and set that value. The pages need no changes.

`langfuse` and `demo` are implemented. Any other `DATA_SOURCE` value raises an error.

---

This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
