import type { DayOutcomes } from "@/lib/outcomes/daily-outcomes";
import { OUTCOME_LABELS, OUTCOMES } from "@/lib/runs/outcome";
import type { Outcome } from "@/lib/runs";

// A colour-blind-safe categorical order (light and dark steps), assigned in the
// stacking order so that neighbouring segments stay apart.
const COLOR: Record<Outcome, string> = {
  handover: "bg-[#257de0] dark:bg-[#338ced]",
  error: "bg-[#f47230] dark:bg-[#e76624]",
  abandoned: "bg-[#00b894] dark:bg-[#00a888]",
  message_taken: "bg-[#f2a600] dark:bg-[#d28e05]",
  info_given: "bg-[#ee7fac] dark:bg-[#e24d8b]",
  cancelled: "bg-[#008a17] dark:bg-[#0aac23]",
  booked: "bg-[#6a4ce2] dark:bg-[#9887ef]",
};

const dayFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const formatDay = (day: string) => dayFormat.format(new Date(day));

const percent = (count: number, total: number) =>
  `${Math.round((count / total) * 100)}%`;

/** One full-height column per day, split by each outcome's share of its calls. */
export function OutcomeChart({ days }: { days: DayOutcomes[] }) {
  return (
    <figure className="mb-8 text-xs tabular-nums">
      <ul className="mb-4 flex flex-wrap gap-x-4 gap-y-1">
        {/* Listed top of the stack first, as the columns read. */}
        {OUTCOMES.toReversed().map((o) => (
          <li key={o} className="flex items-center gap-1.5">
            <span className={`size-2.5 rounded-sm ${COLOR[o]}`} />
            {OUTCOME_LABELS[o]}
          </li>
        ))}
      </ul>
      {/* The table below carries the same numbers for screen readers. */}
      <div aria-hidden className="flex gap-2">
        <div className="flex h-64 flex-col justify-between text-right text-foreground/60">
          <span>100%</span>
          <span>50%</span>
          <span>0%</span>
        </div>
        <ol className="flex min-w-0 flex-1">
          {days.map((d) => (
            <li key={d.day} className="flex min-w-0 flex-1 flex-col items-center px-px">
              <div className="flex h-64 w-full justify-center border-b border-foreground/20">
                <div className="flex w-full max-w-6 flex-col-reverse gap-0.5 overflow-hidden rounded-t">
                  {OUTCOMES.filter((o) => d.counts[o] > 0).map((o) => (
                    <div
                      key={o}
                      className={`min-h-0 basis-0 ${COLOR[o]}`}
                      style={{ flexGrow: d.counts[o] }}
                      title={`${formatDay(d.day)}: ${OUTCOME_LABELS[o]} ${d.counts[o]} of ${d.total} (${percent(d.counts[o], d.total)})`}
                    />
                  ))}
                </div>
              </div>
              <span className="mt-1 text-center text-foreground/60">
                {formatDay(d.day)}
              </span>
              <span>{d.total}</span>
            </li>
          ))}
        </ol>
      </div>
      <figcaption className="mt-2 text-foreground/60">
        The number under each date is that day&apos;s calls.
      </figcaption>
    </figure>
  );
}

export function OutcomeTable({ days }: { days: DayOutcomes[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-right text-sm tabular-nums">
        <caption className="mb-2 text-left font-medium text-foreground/60">
          Calls per outcome, newest day first
        </caption>
        <thead className="border-b border-foreground/20 text-foreground/60">
          <tr>
            <th scope="col" className="py-2 pr-4 text-left font-medium">
              Day
            </th>
            {OUTCOMES.map((o) => (
              <th key={o} scope="col" className="py-2 pr-4 font-medium">
                {OUTCOME_LABELS[o]}
              </th>
            ))}
            <th scope="col" className="py-2 font-medium">
              Calls
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-foreground/10">
          {days.toReversed().map((d) => (
            <tr key={d.day}>
              <th scope="row" className="py-2 pr-4 text-left font-normal whitespace-nowrap">
                {formatDay(d.day)}
              </th>
              {OUTCOMES.map((o) => (
                <td key={o} className="py-2 pr-4 whitespace-nowrap">
                  {d.counts[o]}
                  {d.total > 0 && (
                    <span className="text-foreground/60">
                      {` (${percent(d.counts[o], d.total)})`}
                    </span>
                  )}
                </td>
              ))}
              <td className="py-2">{d.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
