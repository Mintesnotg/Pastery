import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../config/env.js", () => ({
  env: { jwtSecret: "test-secret-test-secret-test-secret", jwtExpiresIn: "15m" },
}));

import { hashPassword, signSession, verifyPassword, verifySession } from "./auth.js";

describe("password hashing", () => {
  it("stores a versioned 600k PBKDF2 hash and verifies it", async () => {
    const { hash, salt } = await hashPassword("S3cret!pass");
    expect(hash).toMatch(/^pbkdf2_sha256\$600000\$[0-9a-f]{64}$/);
    expect(salt).toMatch(/^[0-9a-f]{32}$/);

    expect(await verifyPassword("S3cret!pass", salt, hash)).toEqual({ ok: true, needsRehash: false });
    expect(await verifyPassword("wrong", salt, hash)).toEqual({ ok: false, needsRehash: false });
  });

  it("verifies legacy 120k hex hashes and flags them for rehash", async () => {
    const salt = "ab".repeat(16);
    const legacy = crypto.pbkdf2Sync("S3cret!pass", salt, 120000, 32, "sha256").toString("hex");

    expect(await verifyPassword("S3cret!pass", salt, legacy)).toEqual({ ok: true, needsRehash: true });
    expect(await verifyPassword("nope", salt, legacy)).toEqual({ ok: false, needsRehash: false });
  });

  it("returns false instead of throwing for malformed or wrong-length hashes", async () => {
    for (const stored of ["", "abc", "pbkdf2_sha256$x$zz", "pbkdf2_sha256$1000$abcd"]) {
      expect(await verifyPassword("x", "salt", stored)).toEqual({ ok: false, needsRehash: false });
    }
  });
});

describe("session tokens", () => {
  it("accepts tokens from signSession", () => {
    const token = signSession({ sub: "u1", email: "a@b.c", roleIds: [2], roles: ["customer"] });
    expect(verifySession(token)).toMatchObject({ sub: "u1", email: "a@b.c" });
  });

  it("rejects other JWTs signed with the same secret, like legacy registration links", () => {
    const legacy = jwt.sign(
      { purpose: "register", email: "a@b.c", passwordHash: "x", passwordSalt: "y" },
      "test-secret-test-secret-test-secret",
    );
    expect(() => verifySession(legacy)).toThrow("Invalid session");

    const noSub = jwt.sign({ typ: "session", email: "a@b.c" }, "test-secret-test-secret-test-secret");
    expect(() => verifySession(noSub)).toThrow("Invalid session");
  });
});
