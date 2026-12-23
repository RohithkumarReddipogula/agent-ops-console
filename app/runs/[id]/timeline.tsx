import type { Step } from "@/lib/runs";
import { formatCost, formatDuration } from "../format";

/** Steps in start order. Bar length is duration relative to the slowest step. */
export function Timeline({
  steps,
  runStartTime,
}: {
  steps: Step[];
  runStartTime: string;
}) {
  const longest = Math.max(0, ...steps.map((s) => s.durationMs ?? 0));
  const number = new Intl.NumberFormat("en-US");
  const tokens = (n: number | null) => (n === null ? "—" : number.format(n));

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm tabular-nums">
        <thead className="border-b border-foreground/20 text-foreground/60">
          <tr className="[&>th]:py-2 [&>th]:pr-4 [&>th]:font-medium [&>th]:whitespace-nowrap">
            <th scope="col" className="text-right">Start</th>
            <th scope="col">Step</th>
            <th scope="col">Type</th>
            <th scope="col" className="w-1/3">Duration</th>
            <th scope="col">Model</th>
            <th scope="col">Provider</th>
            <th scope="col" className="text-right">Input tokens</th>
            <th scope="col" className="text-right">Output tokens</th>
            <th scope="col" className="text-right">Cost</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-foreground/10">
          {steps.map((step) => {
            const slowest =
              steps.length > 1 && longest > 0 && step.durationMs === longest;
            const offset =
              Date.parse(step.startTime) - Date.parse(runStartTime);
            return (
              <tr
                key={step.id}
                className="[&>td]:py-2 [&>td]:pr-4 [&>td]:whitespace-nowrap"
              >
                <td className="text-right text-foreground/60">
                  +{formatDuration(offset)}
                </td>
                <td className="font-medium">
                  {step.name}
                  {step.isError && (
                    <span className="ml-2 text-red-700 dark:text-red-400">
                      Error
                    </span>
                  )}
                </td>
                <td className="text-xs text-foreground/60">{step.type}</td>
                <td>
                  <div className="flex min-w-56 items-center gap-2">
                    <div className="h-3 flex-1" aria-hidden="true">
                      {step.durationMs !== null && longest > 0 && (
                        <div
                          className={`h-full min-w-0.5 rounded-sm ${
                            step.isError
                              ? "bg-red-500"
                              : slowest
                                ? "bg-amber-500"
                                : "bg-foreground/30"
                          }`}
                          style={{
                            width: `${(step.durationMs / longest) * 100}%`,
                          }}
                        />
                      )}
                    </div>
                    <span
                      className={`w-24 text-right ${slowest ? "font-semibold" : ""}`}
                    >
                      {formatDuration(step.durationMs)}
                      {slowest && <span className="sr-only"> (slowest)</span>}
                    </span>
                  </div>
                </td>
                <td>{step.model ?? "—"}</td>
                <td>{step.provider ?? "—"}</td>
                <td className="text-right">{tokens(step.inputTokens)}</td>
                <td className="text-right">{tokens(step.outputTokens)}</td>
                <td className="text-right">{formatCost(step.costUsd)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
