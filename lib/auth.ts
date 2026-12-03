import "server-only";
import { unsealData } from "iron-session";
import { cookies } from "next/headers";
import { onUnsealError, SESSION_COOKIE, SESSION_TTL, sessionPassword, type SessionData } from "./session";

/** The narrow projection the client is allowed to see. */
export type CurrentUser = { displayName: string; avatarUrl?: string };

/**
 * Read-only session read for Server Components. Deliberately not `getSession()`:
 * that returns a session carrying `save()`, which throws outside a Route Handler or
 * Server Action. `unsealData` never throws — a rejected cookie yields `{}`.
 *
 * The explicit `ttl` is load-bearing: it defaults to 14 days here versus the 30 that
 * `getSession()` writes, and the mismatch would silently sign everyone out on day 15.
 */
async function readSession(): Promise<SessionData> {
  const seal = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!seal) return {};
  return unsealData<SessionData>(seal, { password: sessionPassword(), ttl: SESSION_TTL, onUnsealError });
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  "use cache: private";
  try {
    const { user } = await readSession();
    if (!user) return null;
    return { displayName: user.displayName || "Spotify user", avatarUrl: user.avatarUrl };
  } catch (e) {
    // A missing or malformed SESSION_SECRET throws. That must not take down the header
    // on every page of a public deploy — render as signed out and log it.
    console.error(`[setlistgen] session read failed: ${e instanceof Error ? e.message : e}`);
    return null;
  }
}
