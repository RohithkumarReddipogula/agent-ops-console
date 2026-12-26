import { OUTCOMES } from "../runs/outcome.ts";
import type { CallOutcome, Outcome } from "../runs/types.ts";
import { utcDay } from "../spend/daily-spend.ts";

export const OUTCOME_DAYS = 14;

export interface DayOutcomes {
  /** UTC, YYYY-MM-DD */
  day: string;
  total: number;
  counts: Record<Outcome, number>;
}

const DAY_MS = 86_400_000;

/** The UTC days ending with the day of `now`, oldest first. */
function lastDays(now: Date, days: number): string[] {
  return Array.from({ length: days }, (_, i) =>
    utcDay(new Date(now.getTime() - (days - 1 - i) * DAY_MS)),
  );
}

/** Where the window starts, for asking a data source. */
export function outcomesSince(now: Date, days = OUTCOME_DAYS): string {
  return `${lastDays(now, days)[0]}T00:00:00.000Z`;
}

/** Calls per outcome for each day of the window, including days without any. */
export function dailyOutcomes(
  calls: CallOutcome[],
  now: Date,
  days = OUTCOME_DAYS,
): DayOutcomes[] {
  const rows = new Map(
    lastDays(now, days).map((day): [string, DayOutcomes] => [
      day,
      {
        day,
        total: 0,
        counts: Object.fromEntries(OUTCOMES.map((o) => [o, 0])) as Record<
          Outcome,
          number
        >,
      },
    ]),
  );
  for (const call of calls) {
    const row = rows.get(utcDay(call.time));
    if (!row) continue;
    row.total += 1;
    row.counts[call.outcome] += 1;
  }
  return [...rows.values()];
}
