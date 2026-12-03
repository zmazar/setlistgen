import { sealData } from "iron-session";
import { describe, expect, it } from "vitest";
import { SESSION_TTL, type SessionData } from "../session";

/**
 * Browsers cap a cookie at ~4096 bytes and silently drop anything larger, which would
 * sign users out with no error anywhere. Everything we store rides in that one cookie,
 * so lock the worst case down.
 */
describe("session cookie size", () => {
  it("stays well under the 4KB cookie limit at worst case", async () => {
    const worstCase: SessionData = {
      user: {
        accountId: "x".repeat(40),
        displayName: "x".repeat(60),
        avatarUrl: `https://i.scdn.co/image/${"x".repeat(170)}`,
        signedInAt: Date.now(),
      },
      tokens: {
        spotify: { accessToken: "x".repeat(320), refreshToken: "x".repeat(220), expiresAt: Date.now() + 3_600_000 },
        deezer: { accessToken: "x".repeat(80) },
      },
      oauth: {
        spotify: { state: "x".repeat(36), returnTo: "/setlist/".padEnd(120, "x"), startedAt: Date.now() },
        deezer: { state: "x".repeat(36), returnTo: "/setlist/".padEnd(120, "x"), startedAt: Date.now() },
      },
    };

    const seal = await sealData(worstCase, { password: "x".repeat(32), ttl: SESSION_TTL });

    expect(seal.length).toBeLessThan(3500);
  });
});
