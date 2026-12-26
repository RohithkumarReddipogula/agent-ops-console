import { connection } from "next/server";
import { dailyBudgetsUsd } from "@/budgets.config";
import { getDataSource } from "@/lib/runs";
import { budgetRows, utcDay, type BudgetRow } from "@/lib/spend/daily-spend";
import { formatCost } from "./format";

export function DailySpendSection({
  day,
  children,
}: {
  day?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-8 text-sm tabular-nums">
      <h2 className="mb-2 font-medium text-foreground/60">
        Spend today{day && ` (${day} UTC)`}
      </h2>
      {children}
    </section>
  );
}

export async function DailySpend() {
  // "Today" is the day of the request, never of the build.
  await connection();
  const day = utcDay(new Date());

  let rows: BudgetRow[];
  try {
    const runs = await getDataSource().getRunsSince(`${day}T00:00:00.000Z`);
    rows = budgetRows(runs, dailyBudgetsUsd, day);
  } catch (error) {
    // Keep the runs table usable, and never show a partial total.
    console.error("Could not compute daily spend", error);
    return (
      <DailySpendSection day={day}>
        <p className="text-red-700 dark:text-red-400">
          Could not load spend. Check the server logs for details.
        </p>
      </DailySpendSection>
    );
  }

  return (
    <DailySpendSection day={day}>
      {rows.length === 0 ? (
        <p className="text-foreground/60">No budgets set and no runs today.</p>
      ) : (
        <ul className="divide-y divide-foreground/10 border-y border-foreground/10">
          {rows.map((row) => (
            <SpendRow key={row.agentName} row={row} />
          ))}
        </ul>
      )}
    </DailySpendSection>
  );
}

function SpendRow({ row }: { row: BudgetRow }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 py-2">
      <span className="font-medium">{row.agentName}</span>
      {row.isOver && (
        <span className="rounded bg-red-700 px-1.5 py-0.5 text-xs font-medium text-white">
          Over budget
        </span>
      )}
      <span
        className={`ml-auto ${row.isOver ? "text-red-700 dark:text-red-400" : ""}`}
      >
        {formatCost(row.spentUsd)}
        {row.budgetUsd === null
          ? " spent, no budget"
          : ` of ${formatCost(row.budgetUsd)}`}
      </span>
      {row.unpricedRunCount > 0 && (
        <span className="w-full text-right text-xs text-amber-700 dark:text-amber-400">
          {row.unpricedRunCount} of {row.runCount} runs report no cost
        </span>
      )}
    </li>
  );
}
