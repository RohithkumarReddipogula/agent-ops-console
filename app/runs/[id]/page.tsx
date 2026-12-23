import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDataSource, type RunDetail } from "@/lib/runs";
import {
  formatCost,
  formatDuration,
  formatStartTime,
  statusColor,
} from "../format";
import { Timeline } from "./timeline";

export const metadata: Metadata = { title: "Run" };

export default function RunPage({ params }: PageProps<"/runs/[id]">) {
  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-10">
      <Link href="/runs" className="text-sm text-foreground/60 hover:underline">
        ← Runs
      </Link>
      <Suspense
        fallback={<p className="py-12 text-foreground/60">Loading run…</p>}
      >
        <RunContent params={params} />
      </Suspense>
    </main>
  );
}

async function RunContent({ params }: { params: Promise<{ id: string }> }) {
  // Fetch per request, never at build time.
  await connection();
  const { id } = await params;
  const run = await getDataSource().getRun(id);
  if (!run) notFound();

  return (
    <>
      <RunHeader run={run} />
      <Timeline steps={run.steps} runStartTime={run.startTime} />
    </>
  );
}

function RunHeader({ run }: { run: RunDetail }) {
  const fields: [string, React.ReactNode][] = [
    ["Started (UTC)", formatStartTime(run.startTime)],
    ["Duration", formatDuration(run.durationMs)],
    ["Cost", formatCost(run.totalCostUsd)],
    [
      "Status",
      <span key="status" className={`capitalize ${statusColor[run.status]}`}>
        {run.status}
      </span>,
    ],
  ];

  return (
    <header className="mt-3 mb-8">
      <h1 className="text-2xl font-semibold tracking-tight">{run.agentName}</h1>
      <p className="mt-1 font-mono text-xs break-all text-foreground/50">
        {run.id}
      </p>
      <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3 text-sm tabular-nums">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt className="text-foreground/60">{label}</dt>
            <dd className="mt-0.5 font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </header>
  );
}
