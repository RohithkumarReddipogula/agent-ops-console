import type { AlertCheck } from "./check.ts";
import { webhookSender } from "./webhook.ts";

export const CHECK_EVERY_MS = 5 * 60_000;

/**
 * Checks now and then on a timer, posting what is firing, so that alerts go out
 * with nobody looking at the console. Does nothing without a URL.
 * Returns a function that stops it, or null if it never started.
 */
export function startAlertMonitor(
  url: string | undefined,
  check: () => Promise<AlertCheck>,
  { demo = false, fetch: post = fetch, everyMs = CHECK_EVERY_MS } = {},
): (() => void) | null {
  if (!url) return null;
  const send = webhookSender(url, { demo, fetch: post });
  const tick = async () => {
    try {
      await send((await check()).alerts);
    } catch (error) {
      console.error("Could not check alerts", error);
    }
  };
  void tick();
  const timer = setInterval(tick, everyMs);
  // Never the reason the process stays up.
  timer.unref();
  return () => clearInterval(timer);
}
