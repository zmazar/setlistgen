import { describe, expect, it } from "vitest";
import { consumeHandshake, HANDSHAKE_TTL_MS, startHandshake, validateCallback, withParam } from "../oauth";

const NOW = 1_700_000_000_000;

describe("startHandshake", () => {
  it("keeps handshakes for other providers, so two tabs can both complete", () => {
    const first = startHandshake(undefined, "spotify", "state-s", "/setlist/1", NOW);
    const both = startHandshake(first, "deezer", "state-d", "/setlist/2", NOW);

    expect(both?.spotify).toEqual({ state: "state-s", returnTo: "/setlist/1", startedAt: NOW });
    expect(both?.deezer).toEqual({ state: "state-d", returnTo: "/setlist/2", startedAt: NOW });
  });

  it("replaces a restarted login for the same provider", () => {
    const first = startHandshake(undefined, "spotify", "old", "/a", NOW);
    const second = startHandshake(first, "spotify", "new", "/b", NOW + 1000);
    expect(second?.spotify).toEqual({ state: "new", returnTo: "/b", startedAt: NOW + 1000 });
  });

  it("drops slots that have expired", () => {
    const stale = startHandshake(undefined, "spotify", "old", "/a", NOW - HANDSHAKE_TTL_MS - 1);
    const fresh = startHandshake(stale, "deezer", "new", "/b", NOW);
    expect(fresh?.spotify).toBeUndefined();
    expect(fresh?.deezer).toBeDefined();
  });
});

describe("consumeHandshake", () => {
  it("removes only the requested provider's slot", () => {
    const oauth = startHandshake(startHandshake(undefined, "spotify", "s", "/a", NOW), "deezer", "d", "/b", NOW);
    const { pending, rest } = consumeHandshake(oauth, "deezer", NOW);

    expect(pending?.state).toBe("d");
    expect(rest?.deezer).toBeUndefined();
    expect(rest?.spotify?.state).toBe("s");
  });

  it("never throws on an unknown provider id and leaves state intact", () => {
    const oauth = startHandshake(undefined, "spotify", "s", "/a", NOW);
    const { pending, rest } = consumeHandshake(oauth, "not-a-provider", NOW);

    expect(pending).toBeUndefined();
    expect(rest?.spotify?.state).toBe("s");
  });

  it("tolerates a missing or legacy-shaped oauth value", () => {
    expect(consumeHandshake(undefined, "spotify", NOW)).toEqual({ pending: undefined, rest: {} });
    // Pre-upgrade cookies held { provider, state, returnTo } rather than a keyed map.
    const legacy = { provider: "spotify", state: "s", returnTo: "/a" } as never;
    expect(() => consumeHandshake(legacy, "spotify", NOW)).not.toThrow();
  });
});

describe("validateCallback", () => {
  const pending = { state: "expected", returnTo: "/a", startedAt: NOW };

  it("accepts a matching state", () => {
    expect(validateCallback(pending, { state: "expected", error: null }, "Spotify", NOW)).toEqual({ ok: true });
  });

  it("rejects a mismatched, missing, or absent state", () => {
    expect(validateCallback(pending, { state: "other", error: null }, "Spotify", NOW).ok).toBe(false);
    expect(validateCallback(pending, { state: null, error: null }, "Spotify", NOW).ok).toBe(false);
    expect(validateCallback(undefined, { state: "expected", error: null }, "Spotify", NOW).ok).toBe(false);
  });

  it("reports provider-side denial before anything else", () => {
    const result = validateCallback(pending, { state: "expected", error: "access_denied" }, "Spotify", NOW);
    expect(result).toEqual({ ok: false, reason: "Spotify authorization was denied (access_denied)" });
  });

  it("rejects a handshake that sat too long", () => {
    const result = validateCallback(pending, { state: "expected", error: null }, "Spotify", NOW + HANDSHAKE_TTL_MS + 1);
    expect(result.ok).toBe(false);
  });
});

describe("withParam", () => {
  it("sets a param without dropping existing ones", () => {
    expect(withParam("/setlist/1?p=2", "connected", "spotify")).toBe("/setlist/1?p=2&connected=spotify");
  });

  it("encodes rather than injects extra params", () => {
    expect(withParam("/", "authError", "a&b=c")).toBe("/?authError=a%26b%3Dc");
  });
});
