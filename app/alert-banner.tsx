import Link from "next/link";
import { connection } from "next/server";
import type { AlertCheck } from "@/lib/alerts/check";
import { currentAlerts } from "@/lib/alerts/current";
import type { Alert } from "@/lib/alerts/evaluate";

const DETAILS: Record<Alert["kind"], { href: string; label: string }> = {
  over_budget: { href: "/runs", label: "See spend" },
  outcome_rate: { href: "/outcomes", label: "See outcomes" },
};

export async function AlertBanner() {
  // Alerts are about today, never about the day of the build.
  await connection();

  let check: AlertCheck;
  try {
    check = await currentAlerts();
  } catch (error) {
    // This sits in the root layout: it must not take the page down.
    console.error("Could not check alerts", error);
    check = { alerts: [], failed: true };
  }
  const { alerts, failed } = check;
  if (alerts.length === 0 && !failed) return null;

  return (
    <section
      aria-label="Alerts"
      className="border-b border-red-500/40 bg-red-500/15 px-6 py-2 text-sm"
    >
      <ul className="mx-auto max-w-5xl space-y-1">
        {alerts.map((alert) => (
          <li key={alert.key}>
            <strong className="mr-2 text-red-700 dark:text-red-400">
              Alert
            </strong>
            {alert.message}.{" "}
            <Link href={DETAILS[alert.kind].href} className="underline">
              {DETAILS[alert.kind].label}
            </Link>
          </li>
        ))}
        {failed && (
          <li>
            Some alerts could not be checked. See the server logs for details.
          </li>
        )}
      </ul>
    </section>
  );
}
