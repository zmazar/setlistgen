import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spotify } from "../providers/spotify";

function mockMe(body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } })),
  );
}

beforeEach(() => {
  process.env.SPOTIFY_CLIENT_ID = "id";
  process.env.SPOTIFY_CLIENT_SECRET = "secret";
});

afterEach(() => vi.unstubAllGlobals());

describe("getIdentity", () => {
  it("prefers account_id, which is Spotify's documented account-linking key", async () => {
    mockMe({ account_id: "acct_1", id: "legacy_1", display_name: "Ada" });
    expect(await spotify.getIdentity?.("token")).toMatchObject({ accountId: "acct_1", displayName: "Ada" });
  });

  it("falls back to id when account_id is absent", async () => {
    mockMe({ id: "legacy_1" });
    expect((await spotify.getIdentity?.("token"))?.accountId).toBe("legacy_1");
  });

  it("treats a null display_name as absent", async () => {
    mockMe({ id: "u", display_name: null });
    expect((await spotify.getIdentity?.("token"))?.displayName).toBeUndefined();
  });

  it("picks the smallest avatar, since the URL rides in the session cookie", async () => {
    mockMe({
      id: "u",
      images: [
        { url: "https://i.scdn.co/big", width: 640 },
        { url: "https://i.scdn.co/small", width: 64 },
      ],
    });
    expect((await spotify.getIdentity?.("token"))?.avatarUrl).toBe("https://i.scdn.co/small");
  });

  it("drops an avatar URL too long for the cookie budget", async () => {
    mockMe({ id: "u", images: [{ url: `https://i.scdn.co/${"x".repeat(300)}`, width: 64 }] });
    expect((await spotify.getIdentity?.("token"))?.avatarUrl).toBeUndefined();
  });

  it("handles a missing images array", async () => {
    mockMe({ id: "u" });
    expect((await spotify.getIdentity?.("token"))?.avatarUrl).toBeUndefined();
  });
});

describe("authorizeUrl", () => {
  it("requests only the two playlist scopes", () => {
    const scope = new URL(spotify.authorizeUrl("state-1")).searchParams.get("scope");
    // Guards the deliberate choice not to add user-read-*: a refresh token never gains
    // new scopes, so widening this 403s every already-connected user until they re-consent.
    expect(scope).toBe("playlist-modify-private playlist-modify-public");
  });

  it("passes the CSRF state through", () => {
    expect(new URL(spotify.authorizeUrl("state-1")).searchParams.get("state")).toBe("state-1");
  });
});
