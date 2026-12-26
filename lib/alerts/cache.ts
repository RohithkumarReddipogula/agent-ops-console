import type { AlertCheck } from "./check.ts";

/**
 * Reuses a check for `ttlMs`, so that showing alerts on every page doesn't read
 * the data source on every page load. Failed checks are not reused.
 */
export function cachedCheck(
  check: (now: Date) => Promise<AlertCheck>,
  ttlMs: number,
): (now?: Date) => Promise<AlertCheck> {
  let last: { at: number; result: Promise<AlertCheck> } | null = null;
  return (now = new Date()) => {
    const at = now.getTime();
    const fresh =
      last &&
      at - last.at < ttlMs &&
      // Yesterday's alerts must not carry into today.
      new Date(last.at).getUTCDate() === now.getUTCDate();
    if (fresh) return last!.result;

    const entry = { at, result: check(now) };
    last = entry;
    const forget = () => {
      if (last === entry) last = null;
    };
    entry.result.then((r) => {
      if (r.failed) forget();
    }, forget);
    return entry.result;
  };
}
