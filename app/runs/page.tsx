import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDataSource, type RunStatus } from "@/lib/runs";
import { formatCost, formatDuration, formatStartTime } from "./format";
import { RunsTable, TableMessage } from "./table";

export const metadata: Metadata = { title: "Runs" };

const RUN_LIMIT = 50;

export default function RunsPage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Runs</h1>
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

const statusColor: Record<RunStatus, string> = {
  success: "text-green-700 dark:text-green-400",
  error: "text-red-700 dark:text-red-400",
  running: "text-amber-700 dark:text-amber-400",
};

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
        runs.map((run) => (
          <tr key={run.id}>
            <td className="py-3 pr-4 font-medium">{run.agentName}</td>
            <td className="py-3 pr-4 whitespace-nowrap">
              <time dateTime={run.startTime}>
                {formatStartTime(run.startTime)}
              </time>
            </td>
            <td className="py-3 pr-4 text-right">
              {formatDuration(run.durationMs)}
            </td>
            <td className="py-3 pr-4 text-right">
              {formatCost(run.totalCostUsd)}
            </td>
            <td className="py-3 pr-4 text-right">{run.stepCount}</td>
            <td className={`py-3 capitalize ${statusColor[run.status]}`}>
              {run.status}
            </td>
          </tr>
        ))
      )}
    </RunsTable>
  );
}
