import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDataSource, type Run } from "@/lib/runs";
import { OUTCOME_LABELS } from "@/lib/runs/outcome";
import {
  formatCost,
  formatDuration,
  formatStartTime,
  statusColor,
} from "./format";
import { DailySpend, DailySpendSection } from "./spend";
import { RunsTable, TableMessage } from "./table";

export const metadata: Metadata = { title: "Runs" };

const RUN_LIMIT = 50;

export default function RunsPage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <div className="mb-6 flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Runs</h1>
        <nav className="flex gap-4 text-sm">
          <Link href="/outcomes" className="hover:underline">
            Outcomes →
          </Link>
          <Link href="/review" className="hover:underline">
            Review queue →
          </Link>
        </nav>
      </div>
      <Suspense fallback={<DailySpendSection>Loading spend…</DailySpendSection>}>
        <DailySpend />
      </Suspense>
      <Suspense
        fallback={
          <RunsTable>
            <TableMessage>Loading runs…</TableMessage>
          </RunsTable>
        }
      >
        <RunRows />
      </Suspense>
    </main>
  );
}

async function RunRows() {
  // Fetch per request, never at build time.
  await connection();
  const { runs } = await getDataSource().getRuns(RUN_LIMIT);

  return (
    <RunsTable>
      {runs.length === 0 ? (
        <TableMessage>
          No runs yet. Traces sent to Langfuse will appear here.
        </TableMessage>
      ) : (
        runs.map((run) => <RunRow key={run.id} run={run} />)
      )}
    </RunsTable>
  );
}

function RunRow({ run }: { run: Run }) {
  const href = `/runs/${encodeURIComponent(run.id)}`;
  // Every cell links, so the whole row is clickable; only the first is tabbable.
  const cell = (content: React.ReactNode, className = "", first = false) => (
    <td className="p-0">
      <Link
        href={href}
        tabIndex={first ? undefined : -1}
        className={`block py-3 pr-4 whitespace-nowrap ${className}`}
      >
        {content}
      </Link>
    </td>
  );

  return (
    <tr className="hover:bg-foreground/5">
      {cell(run.agentName, "font-medium underline underline-offset-4", true)}
      {cell(
        <time dateTime={run.startTime}>{formatStartTime(run.startTime)}</time>,
      )}
      {cell(formatDuration(run.durationMs), "text-right")}
      {cell(formatCost(run.totalCostUsd), "text-right")}
      {cell(run.stepCount, "text-right")}
      {cell(run.status, `capitalize ${statusColor[run.status]}`)}
      {cell(run.outcome ? OUTCOME_LABELS[run.outcome] : "—")}
    </tr>
  );
}
