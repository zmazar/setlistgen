import { createHash } from "node:crypto";
import { getIronSession, type SessionOptions } from "iron-session";
import { cookies } from "next/headers";
import { appUrl } from "./env";
import { HttpError } from "./http";
import { getProvider } from "./providers";
import { IDENTITY_PROVIDER, type ProviderId, type StoredToken } from "./providers/types";

export const SESSION_COOKIE = "setlistgen_session";
export const SESSION_TTL = 60 * 60 * 24 * 30;

export type SessionUser = {
  /** Spotify `account_id` — stable across cookie clearing, so it can key a rate limit. */
  accountId: string;
  displayName?: string;
  avatarUrl?: string;
  signedInAt: number;
};

/** One pending OAuth handshake: CSRF state plus where to return afterwards. */
export type PendingHandshake = { state: string; returnTo: string; startedAt: number };

export type SessionData = {
  /**
   * Set only by the identity provider. Invariant, enforced in `clearToken`:
   * `user` exists <=> `tokens[IDENTITY_PROVIDER]` exists.
   */
  user?: SessionUser;
  tokens?: Partial<Record<ProviderId, StoredToken>>;
  /** Keyed per provider so logins started in two tabs don't clobber each other. */
  oauth?: Partial<Record<ProviderId, PendingHandshake>>;
};

/**
 * Accepts an optional previous secret so `SESSION_SECRET` can be rotated without
 * signing everyone out: iron-session decrypts with any key and encrypts with the highest.
 * Keep the old value for a full `SESSION_TTL` before dropping it.
 */
export function sessionPassword(): SessionOptions["password"] {
  const current = process.env.SESSION_SECRET;
  if (!current || current.length < 32) {
    throw new HttpError(500, "SESSION_SECRET must be set in .env.local (at least 32 characters).");
  }
  const previous = process.env.SESSION_SECRET_PREVIOUS;
  return previous && previous.length >= 32 ? { 1: previous, 2: current } : current;
}

/**
 * A rejected cookie always yields a fresh empty session rather than an error, so these
 * are otherwise invisible: an "unknown-password" burst means a botched secret rotation,
 * an "invalid" burst can mean someone is probing cookies. "expired" is just how sessions end.
 */
export const onUnsealError: NonNullable<SessionOptions["onUnsealError"]> = (reason, error) => {
  if (reason === "expired") return;
  console.warn(`[setlistgen] session cookie rejected (${reason}): ${error instanceof Error ? error.message : error}`);
};

function sessionOptions(): SessionOptions {
  return {
    cookieName: SESSION_COOKIE,
    password: sessionPassword(),
    ttl: SESSION_TTL,
    cookieOptions: {
      httpOnly: true,
      sameSite: "lax",
      // Never derive this from APP_URL alone: one mis-set env would ship OAuth tokens in clear.
      secure: process.env.NODE_ENV === "production" || appUrl().startsWith("https://"),
      path: "/",
    },
    onUnsealError: onUnsealError,
  };
}

export async function getSession() {
  return getIronSession<SessionData>(await cookies(), sessionOptions());
}

export type Session = Awaited<ReturnType<typeof getSession>>;

/**
 * Coalesces concurrent refreshes of the same token within this process, so parallel
 * /api/match calls don't each burn the refresh token. Per-process only: separate
 * instances still race, which is acceptable without a shared store (see README).
 */
const inFlightRefresh = new Map<string, Promise<StoredToken>>();

function singleFlight(key: string, run: () => Promise<StoredToken>): Promise<StoredToken> {
  const existing = inFlightRefresh.get(key);
  if (existing) return existing;
  const started = run().finally(() => inFlightRefresh.delete(key));
  inFlightRefresh.set(key, started);
  return started;
}

/** Returns a usable access token, refreshing (and persisting) it if it is about to expire. */
export async function getAccessToken(session: Session, id: ProviderId): Promise<string> {
  const provider = getProvider(id);
  const token = session.tokens?.[id];
  if (!token) throw new HttpError(401, `Not connected to ${provider.name}`);

  if (token.expiresAt && token.expiresAt - 60_000 < Date.now()) {
    if (!token.refreshToken || !provider.refresh) {
      await clearToken(session, id);
      throw new HttpError(401, `${provider.name} session expired; please reconnect`);
    }
    let refreshed: StoredToken;
    try {
      // Hash the refresh token: this map outlives the request, so don't hold the raw secret.
      const key = `${id}:${createHash("sha256").update(token.refreshToken).digest("hex")}`;
      refreshed = await singleFlight(key, () => provider.refresh!(token));
    } catch (e) {
      // Only a definitive rejection kills the session. A 5xx or network blip from the
      // provider must not sign the user out.
      if (e instanceof HttpError && e.status >= 400 && e.status < 500) {
        await clearToken(session, id);
        throw new HttpError(401, `${provider.name} session expired; please reconnect`);
      }
      throw new HttpError(503, `${provider.name} is temporarily unavailable. Please try again.`);
    }
    session.tokens = { ...session.tokens, [id]: refreshed };
    await session.save();
    return refreshed.accessToken;
  }
  return token.accessToken;
}

/** The single place that may break the user/token invariant. */
export async function clearToken(session: Session, id: ProviderId) {
  const rest = { ...(session.tokens ?? {}) };
  delete rest[id];
  session.tokens = rest;
  // Losing the identity provider's token means losing the identity.
  if (id === IDENTITY_PROVIDER) session.user = undefined;
  await session.save();
}

/** Only allow same-origin relative paths as post-login destinations. */
export function safeReturnTo(value: string | null | undefined): string {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value : "/";
}
