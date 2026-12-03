import { isProviderId, type ProviderId } from "./providers/types";
import type { PendingHandshake, SessionData } from "./session";

/**
 * How long a started login stays valid. Without this, abandoned handshakes would squat
 * in a 30-day cookie and remain replayable.
 */
export const HANDSHAKE_TTL_MS = 10 * 60_000;

type Handshakes = SessionData["oauth"];

/** Merges rather than replaces, so logins started in two tabs can both complete. */
export function startHandshake(
  oauth: Handshakes,
  id: ProviderId,
  state: string,
  returnTo: string,
  now: number,
): Handshakes {
  return { ...prune(oauth, now), [id]: { state, returnTo, startedAt: now } };
}

/**
 * Removes only `id`'s slot and returns it. Takes a raw string and never throws, so the
 * caller can consume the slot before validating the provider id.
 */
export function consumeHandshake(oauth: Handshakes, id: string, now: number): { pending?: PendingHandshake; rest: Handshakes } {
  const rest = prune(oauth, now);
  if (!isProviderId(id)) return { rest };
  const pending = rest[id];
  delete rest[id];
  return { pending, rest };
}

export function validateCallback(
  pending: PendingHandshake | undefined,
  params: { state: string | null; error: string | null },
  providerName: string,
  now: number,
): { ok: true } | { ok: false; reason: string } {
  if (params.error) return { ok: false, reason: `${providerName} authorization was denied (${params.error})` };
  if (!pending) return { ok: false, reason: "Login state mismatch. Please try connecting again." };
  if (now - pending.startedAt > HANDSHAKE_TTL_MS) return { ok: false, reason: "That login took too long. Please try again." };
  if (!params.state || params.state !== pending.state) {
    return { ok: false, reason: "Login state mismatch. Please try connecting again." };
  }
  return { ok: true };
}

/** Rebuilds the query string so a value can't inject extra params. */
export function withParam(path: string, key: string, value: string) {
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  params.set(key, value);
  return `${base}?${params}`;
}

/** Drops expired slots. Always returns a fresh object so callers can mutate it. */
function prune(oauth: Handshakes, now: number): NonNullable<Handshakes> {
  const kept: NonNullable<Handshakes> = {};
  for (const [id, pending] of Object.entries(oauth ?? {})) {
    if (isProviderId(id) && pending && now - pending.startedAt <= HANDSHAKE_TTL_MS) kept[id] = pending;
  }
  return kept;
}
