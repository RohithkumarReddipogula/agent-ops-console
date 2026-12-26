import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  dailyOutcomes,
  OUTCOME_DAYS,
  outcomesSince,
} from "@/lib/outcomes/daily-outcomes";
import { getDataSource } from "@/lib/runs";
import { OutcomeChart, OutcomeTable } from "./chart";
import { CostByOutcome, CostSection } from "./costs";

export const metadata: Metadata = { title: "Outcomes" };

export default function OutcomesPage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <Link href="/runs" className="text-sm text-foreground/60 hover:underline">
        ← Runs
      </Link>
      <h1 className="mt-3 mb-1 text-2xl font-semibold tracking-tight">
        Outcomes
      </h1>
      <p className="mb-6 text-sm text-foreground/60">
        How calls ended on each of the last {OUTCOME_DAYS} days (UTC), as a
        share of that day&apos;s calls. Today is not over yet.
      </p>
      <Suspense
        fallback={
          <p className="py-12 text-foreground/60">Loading outcomes…</p>
        }
      >
        <Outcomes />
      </Suspense>
    </main>
  );
}

async function Outcomes() {
  // The window ends on the day of the request, never of the build.
  await connection();
  const now = new Date();
  const calls = await getDataSource().getOutcomes(outcomesSince(now));
  const days = dailyOutcomes(calls, now);

  if (days.every((d) => d.total === 0)) {
    return (
      <p className="py-12 text-foreground/60">
        No call recorded an outcome in the last {OUTCOME_DAYS} days.
      </p>
    );
  }

  return (
    <>
      <OutcomeChart days={days} />
      <OutcomeTable days={days} />
      {/* Apart, as costs take longer to read than outcomes. */}
      <Suspense
        fallback={
          <CostSection>
            <p className="text-foreground/60">Loading costs…</p>
          </CostSection>
        }
      >
        <CostByOutcome calls={calls} now={now} />
      </Suspense>
    </>
  );
}
