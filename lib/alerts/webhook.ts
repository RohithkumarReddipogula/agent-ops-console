import type { Alert } from "./evaluate.ts";

const TIMEOUT_MS = 10_000;

/**
 * Posts each alert to `url` once. One that fails to send is tried again on the
 * next call. What was sent is remembered only while the process runs.
 */
export function webhookSender(
  url: string,
  { demo = false, fetch: post = fetch } = {},
): (alerts: Alert[]) => Promise<void> {
  const sent = new Set<string>();
  return async (alerts) => {
    for (const alert of alerts) {
      if (sent.has(alert.key)) continue;
      // Claimed before sending, so that overlapping calls don't send it twice.
      sent.add(alert.key);
      try {
        const response = await post(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          // `text` is what Slack-style incoming webhooks show.
          body: JSON.stringify({
            text: `${demo ? "[demo] " : ""}${alert.message}`,
            kind: alert.kind,
            day: alert.day,
            demo,
          }),
          // A redirected POST can turn into a GET that "succeeds".
          redirect: "error",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
      } catch (error) {
        sent.delete(alert.key);
        // The URL is often a secret, and fetch errors can quote it.
        const reason =
          error instanceof Error && error.message.startsWith("HTTP ")
            ? error.message
            : error instanceof Error
              ? error.name
              : "unknown error";
        console.error(`Could not send an alert to the webhook: ${reason}`);
      }
    }
  };
}
