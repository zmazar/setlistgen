import { beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "../http";
import type { MusicProvider } from "../providers/types";

const refresh = vi.fn();

// getProvider is the only thing these helpers pull from the provider registry, and the
// real one reads process.env at import time.
vi.mock("../providers", () => ({
  getProvider: (id: string) => ({ id, name: id === "spotify" ? "Spotify" : "Deezer", refresh }) as unknown as MusicProvider,
}));

const { clearToken, getAccessToken, safeReturnTo } = await import("../session");
type Session = Parameters<typeof clearToken>[0];

/** clearToken/getAccessToken only touch .tokens, .user and .save, so this is enough. */
function fakeSession(data: Partial<Session> = {}): Session {
  return { save: vi.fn(async () => {}), ...data } as unknown as Session;
}

const EXPIRED = { accessToken: "old", refreshToken: "r", expiresAt: Date.now() - 1000 };

beforeEach(() => {
  refresh.mockReset();
});

describe("safeReturnTo", () => {
  it.each([
    ["/setlist/abc", "/setlist/abc"],
    ["/setlist/abc?p=2", "/setlist/abc?p=2"],
    ["//evil.com", "/"],
    ["/\\evil.com", "/"],
    ["https://evil.com", "/"],
    ["javascript:alert(1)", "/"],
    ["", "/"],
    [null, "/"],
    [undefined, "/"],
  ])("maps %s to %s", (input, expected) => {
    expect(safeReturnTo(input)).toBe(expected);
  });
});

describe("clearToken", () => {
  it("clearing the identity provider also clears the user", async () => {
    const session = fakeSession({
      user: { accountId: "a1", displayName: "Ada", signedInAt: 0 },
      tokens: { spotify: { accessToken: "s" }, deezer: { accessToken: "d" } },
    });

    await clearToken(session, "spotify");

    expect(session.user).toBeUndefined();
    expect(session.tokens?.spotify).toBeUndefined();
    expect(session.tokens?.deezer).toBeDefined();
  });

  it("clearing a secondary provider leaves the user signed in", async () => {
    const session = fakeSession({
      user: { accountId: "a1", displayName: "Ada", signedInAt: 0 },
      tokens: { spotify: { accessToken: "s" }, deezer: { accessToken: "d" } },
    });

    await clearToken(session, "deezer");

    expect(session.user).toBeDefined();
    expect(session.tokens?.spotify).toBeDefined();
    expect(session.tokens?.deezer).toBeUndefined();
  });
});

describe("getAccessToken", () => {
  it("returns the stored token when it is not near expiry", async () => {
    const session = fakeSession({ tokens: { spotify: { accessToken: "fresh", expiresAt: Date.now() + 3_600_000 } } });
    expect(await getAccessToken(session, "spotify")).toBe("fresh");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("401s when the provider was never connected", async () => {
    await expect(getAccessToken(fakeSession(), "spotify")).rejects.toMatchObject({ status: 401 });
  });

  it("refreshes and persists a token inside the expiry skew", async () => {
    refresh.mockResolvedValue({ accessToken: "new", refreshToken: "r2", expiresAt: Date.now() + 3_600_000 });
    const session = fakeSession({ tokens: { spotify: EXPIRED } });

    expect(await getAccessToken(session, "spotify")).toBe("new");
    expect(session.tokens?.spotify?.accessToken).toBe("new");
    expect(session.save).toHaveBeenCalled();
  });

  it("signs the user out when the provider definitively rejects the refresh", async () => {
    refresh.mockRejectedValue(new HttpError(400, "invalid_grant"));
    const session = fakeSession({ user: { accountId: "a1", signedInAt: 0 }, tokens: { spotify: EXPIRED } });

    await expect(getAccessToken(session, "spotify")).rejects.toMatchObject({ status: 401 });
    expect(session.tokens?.spotify).toBeUndefined();
    expect(session.user).toBeUndefined();
  });

  it("keeps the session on a transient refresh failure", async () => {
    // The whole point: a 5xx or network blip must not sign people out.
    refresh.mockRejectedValue(new HttpError(503, "Service Unavailable"));
    const session = fakeSession({ user: { accountId: "a1", signedInAt: 0 }, tokens: { spotify: EXPIRED } });

    await expect(getAccessToken(session, "spotify")).rejects.toMatchObject({ status: 503 });
    expect(session.tokens?.spotify).toBeDefined();
    expect(session.user).toBeDefined();
  });

  it("coalesces concurrent refreshes of the same token into one call", async () => {
    refresh.mockImplementation(
      async () => new Promise((r) => setTimeout(() => r({ accessToken: "new", refreshToken: "r", expiresAt: Date.now() + 3_600_000 }), 5)),
    );
    const a = fakeSession({ tokens: { spotify: EXPIRED } });
    const b = fakeSession({ tokens: { spotify: EXPIRED } });

    await Promise.all([getAccessToken(a, "spotify"), getAccessToken(b, "spotify")]);

    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
