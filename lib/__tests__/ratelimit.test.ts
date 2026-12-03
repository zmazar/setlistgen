import { beforeEach, describe, expect, it } from "vitest";
import { consume, resetRateLimits } from "../ratelimit";

const NOW = 1_700_000_000_000;

beforeEach(() => resetRateLimits());

describe("consume", () => {
  it("allows up to the limit then rejects with a Retry-After hint", () => {
    for (let i = 0; i < 3; i++) consume("k", 3, 60_000, NOW);

    try {
      consume("k", 3, 60_000, NOW);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toMatchObject({ status: 429, retryAfterSeconds: 60 });
    }
  });

  it("starts a fresh window once the old one elapses", () => {
    consume("k", 1, 60_000, NOW);
    expect(() => consume("k", 1, 60_000, NOW + 59_000)).toThrow();
    expect(() => consume("k", 1, 60_000, NOW + 60_001)).not.toThrow();
  });

  it("counts each key separately", () => {
    consume("a", 1, 60_000, NOW);
    expect(() => consume("b", 1, 60_000, NOW)).not.toThrow();
  });

  it("rounds Retry-After up, never to zero", () => {
    consume("k", 1, 60_000, NOW);
    try {
      consume("k", 1, 60_000, NOW + 59_999);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect((e as { retryAfterSeconds: number }).retryAfterSeconds).toBe(1);
    }
  });
});
