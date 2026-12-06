import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ count: 0, keys: [] as string[] }));

vi.mock("../../db/index.js", () => {
  const tx = {
    $executeRaw: vi.fn(async (_strings: TemplateStringsArray, key: string) => {
      db.keys.push(key);
      return 1;
    }),
    $queryRaw: vi.fn(async () => [{ count: BigInt(db.count) }]),
  };
  return { prisma: { $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) } };
});

import { consumeRateLimit, enforceRateLimits } from "./rate-limit.js";

function fakeRes() {
  const res = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    setHeader(name: string, value: string) {
      res.headers[name] = value;
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

beforeEach(() => {
  db.keys = [];
});

describe("rate limit", () => {
  it("keys buckets by a hash so no raw email/IP is stored", async () => {
    db.count = 1;
    await consumeRateLimit({ scope: "register:email", identifier: "Ada@Example.com", limit: 5, windowSeconds: 60 });
    expect(db.keys[0]).toMatch(/^register:email:[0-9a-f]{64}$/);
    expect(db.keys[0]).not.toContain("example");
  });

  it("allows up to the limit and responds 429 beyond it", async () => {
    const rule = { scope: "resend:email", identifier: "a@b.c", limit: 2, windowSeconds: 60 };

    db.count = 2;
    const okRes = fakeRes();
    expect(await enforceRateLimits(okRes as never, [rule])).toBe(true);
    expect(okRes.statusCode).toBe(200);

    db.count = 3;
    const limitedRes = fakeRes();
    expect(await enforceRateLimits(limitedRes as never, [rule])).toBe(false);
    expect(limitedRes.statusCode).toBe(429);
    expect(limitedRes.headers["Retry-After"]).toBe("60");
  });
});
