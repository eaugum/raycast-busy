/** A background refresh waits this long after you last used the extension. */
const QUIET_AFTER_USE_MS = 5 * 60_000;

/**
 * True when a background refresh should not run now: you used the extension in the last
 * five minutes, and switching Busy workspace under you would get in the way.
 */
export function shouldSkipBackground(lastUsedAt: number | undefined, now: number): boolean {
  return lastUsedAt !== undefined && now - lastUsedAt < QUIET_AFTER_USE_MS;
}
