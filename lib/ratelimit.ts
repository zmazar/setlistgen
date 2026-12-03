import { HttpError } from "./http";

/**
 * Fixed-window limiter held in process memory.
 *
 * What this guarantees: one browser tab in a loop cannot exhaust the app's shared
 * provider quota against a single instance.
 *
 * What it does NOT guarantee: anything across instances or restarts. Counters reset on
 * every deploy, and N instances each enforce their own budget. Making this real needs
 * shared state (Redis or a platform limiter), which the cookie-only design rules out.
 * Deliberate trade-off — see README.
 */
type Window = { count: number; resetAt: number };

const windows = new Map<string, Window>();

/** Bounds memory: without this, a long-running process accumulates a key per user forever. */
const MAX_KEYS = 10_000;

export function consume(key: string, limit: number, windowMs: number, now = Date.now()): void {
  const existing = windows.get(key);
  if (!existing || existing.resetAt <= now) {
    if (windows.size >= MAX_KEYS) sweep(now);
    windows.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  if (existing.count >= limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    throw new HttpError(429, `Too many requests. Try again in ${retryAfterSeconds}s.`, retryAfterSeconds);
  }
  existing.count++;
}

function sweep(now: number) {
  for (const [key, window] of windows) {
    if (window.resetAt <= now) windows.delete(key);
  }
  // Still full of live windows: drop the oldest rather than grow without bound.
  if (windows.size >= MAX_KEYS) {
    const oldest = [...windows.entries()].sort((a, b) => a[1].resetAt - b[1].resetAt).slice(0, MAX_KEYS / 2);
    for (const [key] of oldest) windows.delete(key);
  }
}

/** Exposed for tests. */
export function resetRateLimits() {
  windows.clear();
}
