/** Runs once as the server starts. */
export async function register() {
  // The timer needs a long-lived Node.js server.
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.ALERT_WEBHOOK_URL) {
    return;
  }
  const [{ startAlertMonitor }, { checkNow }, { isDemoMode }] =
    await Promise.all([
      import("./lib/alerts/monitor.ts"),
      import("./lib/alerts/current.ts"),
      import("./lib/runs/index.ts"),
    ]);
  // Not awaited: the server must not wait on the data source to start.
  startAlertMonitor(process.env.ALERT_WEBHOOK_URL, () => checkNow(), {
    demo: isDemoMode(),
  });
}
