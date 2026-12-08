import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, any>;

const state = vi.hoisted(() => ({
  users: [] as Row[],
  pending: [] as Row[],
  tokens: [] as Row[],
  ids: 0,
}));

vi.mock("../../config/env.js", () => ({
  env: { frontendUrl: "https://shop.example", jwtSecret: "test-secret-test-secret-test-secret" },
}));

vi.mock("../../shared/lib/mailer.js", () => ({
  sendRegistrationLinkEmail: vi.fn(async () => ({ ok: true })),
  sendAccountExistsEmail: vi.fn(async () => ({ ok: true })),
  sendEmailChangeLinkEmail: vi.fn(async () => ({ ok: true })),
  sendEmailChangeNoticeEmail: vi.fn(async () => ({ ok: true })),
  sendPasswordResetLinkEmail: vi.fn(async () => ({ ok: true })),
}));

vi.mock("../../shared/lib/auth.js", () => ({
  hashPassword: vi.fn(async (password?: string) => ({
    hash: "pbkdf2_sha256$600000$" + "ab".repeat(32) + (password ? `:${password.length}` : ""),
    salt: "cd".repeat(16),
  })),
}));

vi.mock("./google-auth.service.js", () => ({
  findCustomerRoleId: vi.fn(async () => 2),
  buildSessionForUser: vi.fn(async (id: string, email: string) => ({
    token: "session-jwt",
    roleIds: [2],
    user: { id, email, roles: ["customer"], permissions: [] },
  })),
}));

vi.mock("../../db/index.js", () => {
  const nextId = () => `id-${++state.ids}`;

  function matches(row: Row, where: Row = {}): boolean {
    return Object.entries(where).every(([key, cond]) => {
      const value = row[key];
      if (cond === null) return value === null || value === undefined;
      if (cond instanceof Date) return value instanceof Date && value.getTime() === cond.getTime();
      if (typeof cond === "object") {
        if ("gt" in cond && !(value > cond.gt)) return false;
        if ("lt" in cond && !(value < cond.lt)) return false;
        if ("in" in cond && !cond.in.includes(value)) return false;
        return true;
      }
      return value === cond;
    });
  }

  const emailToken = {
    create: vi.fn(async ({ data }: Row) => {
      const row = { id: nextId(), consumedAt: null, userId: null, newEmail: null, pendingRegistrationId: null, ...data };
      state.tokens.push(row);
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: Row) => {
      const hits = state.tokens.filter((t) => matches(t, where));
      hits.forEach((t) => Object.assign(t, data));
      return { count: hits.length };
    }),
    findUnique: vi.fn(async ({ where, include }: Row) => {
      const row = state.tokens.find((t) => t.tokenHash === where.tokenHash);
      if (!row) return null;
      return include?.pendingRegistration
        ? { ...row, pendingRegistration: state.pending.find((p) => p.id === row.pendingRegistrationId) ?? null }
        : row;
    }),
    findMany: vi.fn(async ({ where }: Row) => state.tokens.filter((t) => matches(t, where))),
    deleteMany: vi.fn(async ({ where }: Row) => {
      const before = state.tokens.length;
      state.tokens = state.tokens.filter((t) => !matches(t, where));
      return { count: before - state.tokens.length };
    }),
  };

  const pendingRegistration = {
    upsert: vi.fn(async ({ where, create, update }: Row) => {
      const existing = state.pending.find((p) => p.email === where.email);
      if (existing) return Object.assign(existing, update);
      const row = { id: nextId(), ...create };
      state.pending.push(row);
      return row;
    }),
    findUnique: vi.fn(async ({ where }: Row) => state.pending.find((p) => matches(p, where)) ?? null),
    findMany: vi.fn(async ({ where }: Row) => state.pending.filter((p) => matches(p, where))),
    deleteMany: vi.fn(async ({ where }: Row) => {
      const doomed = state.pending.filter((p) => matches(p, where)).map((p) => p.id);
      state.pending = state.pending.filter((p) => !doomed.includes(p.id));
      state.tokens = state.tokens.filter((t) => !doomed.includes(t.pendingRegistrationId)); // ON DELETE CASCADE
      return { count: doomed.length };
    }),
  };

  const user = {
    findFirst: vi.fn(async ({ where }: Row) => state.users.find((u) => matches(u, where)) ?? null),
    findUnique: vi.fn(async ({ where }: Row) => state.users.find((u) => matches(u, where)) ?? null),
    create: vi.fn(async ({ data }: Row) => {
      if (state.users.some((u) => u.email === data.email)) throw Object.assign(new Error("dup"), { code: "P2002" });
      const row = { id: nextId(), ...data };
      state.users.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: Row) => {
      const row = state.users.find((u) => u.id === where.id);
      if (!row) throw new Error("not found");
      return Object.assign(row, data);
    }),
  };

  const client: Row = {
    emailToken,
    pendingRegistration,
    user,
    userRole: { deleteMany: vi.fn(async () => ({ count: 0 })), createMany: vi.fn(async () => ({ count: 1 })) },
  };
  client.$transaction = vi.fn(async (fn: (tx: Row) => unknown) => fn(client));
  return { prisma: client };
});

import { prisma } from "../../db/index.js";
import * as mailer from "../../shared/lib/mailer.js";
import { hashEmailToken } from "../../shared/lib/email-token.js";
import { confirmEmailChange, requestEmailChange } from "./email-change.service.js";
import {
  completeRegistrationFromToken,
  resendRegistrationLink,
  startPublicRegistration,
} from "./email-verification.service.js";
import { requestPasswordReset, resetPassword } from "./password-reset.service.js";
import { hashPassword } from "../../shared/lib/auth.js";

const registration = { email: "Ada@Example.com", password: "S3cret!pass", firstName: "Ada", lastName: "Lovelace" };

function lastLink(mock: unknown) {
  const calls = (mock as ReturnType<typeof vi.fn>).mock.calls;
  return calls[calls.length - 1][1] as string;
}

function tokenFrom(link: string) {
  return new URL(link).hash.replace(/^#token=/, "");
}

async function registerAndGetToken() {
  await startPublicRegistration(registration);
  return tokenFrom(lastLink(mailer.sendRegistrationLinkEmail));
}

beforeEach(() => {
  state.users = [];
  state.pending = [];
  state.tokens = [];
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("registration link", () => {
  it("carries only an opaque fragment token; only its hash is stored", async () => {
    const result = await startPublicRegistration(registration);
    expect(result).toEqual({ ok: true, email: "ada@example.com" });

    const link = lastLink(mailer.sendRegistrationLinkEmail);
    const url = new URL(link);
    expect(url.origin + url.pathname).toBe("https://shop.example/verify");
    expect(url.search).toBe("");
    const token = tokenFrom(link);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(link).not.toMatch(/ada|lovelace|pbkdf2|cdcd/i);

    expect(state.tokens).toHaveLength(1);
    expect(state.tokens[0].tokenHash).toBe(hashEmailToken(token));
    expect(JSON.stringify(state)).not.toContain(token);
    expect(state.pending[0]).toMatchObject({ email: "ada@example.com", firstName: "Ada" });
  });

  it("creates the user and a session once, then rejects reuse", async () => {
    const token = await registerAndGetToken();

    const first = await completeRegistrationFromToken(token);
    expect(first).toMatchObject({ ok: true, session: { token: "session-jwt" } });
    expect(state.users).toHaveLength(1);
    expect(state.users[0]).toMatchObject({ email: "ada@example.com", emailVerifiedAt: expect.any(Date) });
    expect(state.pending).toHaveLength(0);

    expect(await completeRegistrationFromToken(token)).toEqual({ error: "invalid" });
    expect(state.users).toHaveLength(1);
  });

  it("lets only one of two concurrent confirmations succeed", async () => {
    const token = await registerAndGetToken();
    const results = await Promise.all([completeRegistrationFromToken(token), completeRegistrationFromToken(token)]);
    expect(results.filter((r) => "ok" in r)).toHaveLength(1);
    expect(state.users).toHaveLength(1);
  });

  it("rejects an expired token", async () => {
    const token = await registerAndGetToken();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 31 * 60_000);

    expect(await completeRegistrationFromToken(token)).toEqual({ error: "invalid" });
    expect(state.users).toHaveLength(0);
  });

  it("rejects tampered, malformed and legacy JWT tokens without a token lookup", async () => {
    const token = await registerAndGetToken();
    const flipped = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    const legacyJwt = "eyJhbGciOiJIUzI1NiJ9.eyJwdXJwb3NlIjoicmVnaXN0ZXIifQ.c2ln";

    expect(await completeRegistrationFromToken(flipped)).toEqual({ error: "invalid" });
    vi.mocked(prisma.emailToken.updateMany).mockClear();
    for (const bad of [token.slice(0, 42), token + "A", token.replace(/.$/, "="), legacyJwt, "", 42]) {
      expect(await completeRegistrationFromToken(bad)).toEqual({ error: "invalid" });
    }
    expect(prisma.emailToken.updateMany).not.toHaveBeenCalled();
    expect(state.users).toHaveLength(0);

    expect(await completeRegistrationFromToken(token)).toMatchObject({ ok: true });
  });

  it("invalidates the previous link on resend", async () => {
    const oldToken = await registerAndGetToken();
    await resendRegistrationLink("ada@example.com");
    const newToken = tokenFrom(lastLink(mailer.sendRegistrationLinkEmail));
    expect(newToken).not.toBe(oldToken);

    expect(await completeRegistrationFromToken(oldToken)).toEqual({ error: "invalid" });
    expect(await completeRegistrationFromToken(newToken)).toMatchObject({ ok: true });
  });

  it("does nothing on resend for unknown addresses", async () => {
    await resendRegistrationLink("nobody@example.com");
    expect(mailer.sendRegistrationLinkEmail).not.toHaveBeenCalled();
  });

  it("answers identically for an already-registered email and sends no link", async () => {
    state.users.push({ id: "u1", email: "ada@example.com", firstName: "Ada" });
    const result = await startPublicRegistration(registration);

    expect(result).toEqual({ ok: true, email: "ada@example.com" });
    expect(mailer.sendRegistrationLinkEmail).not.toHaveBeenCalled();
    expect(mailer.sendAccountExistsEmail).toHaveBeenCalledTimes(1);
    expect(state.pending).toHaveLength(0);
    expect(state.tokens).toHaveLength(0);
  });

  it("never issues a session when the email was registered after the link was sent", async () => {
    const token = await registerAndGetToken();
    state.users.push({ id: "google-user", email: "ada@example.com" });

    expect(await completeRegistrationFromToken(token)).toEqual({ error: "already_registered" });
    expect(await completeRegistrationFromToken(token)).toEqual({ error: "invalid" });
  });

  it("rejects an email-change token on the registration endpoint", async () => {
    state.users.push({ id: "u1", email: "old@example.com", firstName: "Ada" });
    await requestEmailChange("u1", "new@example.com");
    const changeToken = tokenFrom(lastLink(mailer.sendEmailChangeLinkEmail));

    expect(await completeRegistrationFromToken(changeToken)).toEqual({ error: "invalid" });
    // Wrong-purpose attempt must not burn the token.
    expect(await confirmEmailChange(changeToken)).toEqual({ ok: true, email: "new@example.com" });
  });
});

describe("email change", () => {
  beforeEach(() => {
    state.users.push({ id: "u1", email: "old@example.com", firstName: "Ada" });
  });

  it("changes nothing until the link sent to the new address is confirmed", async () => {
    expect(await requestEmailChange("u1", "New@Example.com")).toEqual({ pendingEmail: "new@example.com" });
    expect(state.users[0].email).toBe("old@example.com");

    expect(vi.mocked(mailer.sendEmailChangeLinkEmail).mock.calls[0][0]).toBe("new@example.com");
    expect(vi.mocked(mailer.sendEmailChangeNoticeEmail).mock.calls[0][0]).toBe("old@example.com");

    const token = tokenFrom(lastLink(mailer.sendEmailChangeLinkEmail));
    expect(await confirmEmailChange(token)).toEqual({ ok: true, email: "new@example.com" });
    expect(state.users[0].email).toBe("new@example.com");
    expect(await confirmEmailChange(token)).toEqual({ error: "invalid" });
  });

  it("rejects a registration token on the email-change endpoint", async () => {
    const registerToken = await registerAndGetToken();
    expect(await confirmEmailChange(registerToken)).toEqual({ error: "invalid" });
    expect(state.users[0].email).toBe("old@example.com");
  });

  it("rejects an expired email-change token", async () => {
    await requestEmailChange("u1", "new@example.com");
    const token = tokenFrom(lastLink(mailer.sendEmailChangeLinkEmail));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 31 * 60_000);

    expect(await confirmEmailChange(token)).toEqual({ error: "invalid" });
    expect(state.users[0].email).toBe("old@example.com");
  });

  it("invalidates the previous email-change link when a new change is requested", async () => {
    await requestEmailChange("u1", "first@example.com");
    const first = tokenFrom(lastLink(mailer.sendEmailChangeLinkEmail));
    await requestEmailChange("u1", "second@example.com");

    expect(await confirmEmailChange(first)).toEqual({ error: "invalid" });
    expect(state.users[0].email).toBe("old@example.com");
  });

  it("gives the same answer for an address that is already taken, without sending it a link", async () => {
    state.users.push({ id: "u2", email: "taken@example.com" });
    expect(await requestEmailChange("u1", "taken@example.com")).toEqual({ pendingEmail: "taken@example.com" });
    expect(mailer.sendEmailChangeLinkEmail).not.toHaveBeenCalled();
    expect(state.tokens).toHaveLength(0);
  });
});

describe("password reset", () => {
  beforeEach(() => {
    state.users.push({
      id: "u1",
      email: "ada@example.com",
      firstName: "Ada",
      active: true,
      passwordHash: "existing-hash",
      passwordSalt: "existing-salt",
    });
  });

  it("sends a fragment reset link and only stores the hash", async () => {
    await requestPasswordReset("Ada@Example.com");

    const link = lastLink(mailer.sendPasswordResetLinkEmail);
    const url = new URL(link);
    expect(url.origin + url.pathname).toBe("https://shop.example/reset-password");
    expect(url.search).toBe("");
    const token = tokenFrom(link);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(state.tokens).toHaveLength(1);
    expect(state.tokens[0]).toMatchObject({
      purpose: "password_reset",
      userId: "u1",
      tokenHash: hashEmailToken(token),
    });
    expect(JSON.stringify(state)).not.toContain(token);
  });

  it("updates the password once, then rejects reuse", async () => {
    await requestPasswordReset("ada@example.com");
    const token = tokenFrom(lastLink(mailer.sendPasswordResetLinkEmail));

    expect(await resetPassword(token, "N3w!pass1")).toEqual({ ok: true, email: "ada@example.com" });
    expect(hashPassword).toHaveBeenCalledWith("N3w!pass1");
    expect(state.users[0].passwordHash).toContain("pbkdf2_sha256");
    expect(state.users[0].passwordSalt).toBe("cd".repeat(16));

    expect(await resetPassword(token, "An0ther!pass")).toEqual({ error: "invalid" });
  });

  it("does not create a token for unknown, inactive, or Google-only accounts", async () => {
    await requestPasswordReset("nobody@example.com");
    expect(mailer.sendPasswordResetLinkEmail).not.toHaveBeenCalled();
    expect(state.tokens).toHaveLength(0);

    state.users[0].active = false;
    await requestPasswordReset("ada@example.com");
    expect(mailer.sendPasswordResetLinkEmail).not.toHaveBeenCalled();

    state.users[0].active = true;
    state.users[0].passwordHash = null;
    state.users[0].passwordSalt = null;
    await requestPasswordReset("ada@example.com");
    expect(mailer.sendPasswordResetLinkEmail).not.toHaveBeenCalled();
    expect(state.tokens).toHaveLength(0);
  });

  it("rejects a registration token on the reset endpoint without consuming it", async () => {
    const registerToken = await registerAndGetToken();
    expect(await resetPassword(registerToken, "N3w!pass1")).toEqual({ error: "invalid" });
    expect(state.users[0].passwordHash).toBe("existing-hash");
    expect(await completeRegistrationFromToken(registerToken)).toMatchObject({ ok: true });
  });

  it("invalidates the previous reset link when a new one is requested", async () => {
    await requestPasswordReset("ada@example.com");
    const first = tokenFrom(lastLink(mailer.sendPasswordResetLinkEmail));
    await requestPasswordReset("ada@example.com");
    const second = tokenFrom(lastLink(mailer.sendPasswordResetLinkEmail));
    expect(second).not.toBe(first);

    expect(await resetPassword(first, "N3w!pass1")).toEqual({ error: "invalid" });
    expect(await resetPassword(second, "N3w!pass1")).toEqual({ ok: true, email: "ada@example.com" });
  });

  it("rejects an expired reset token", async () => {
    await requestPasswordReset("ada@example.com");
    const token = tokenFrom(lastLink(mailer.sendPasswordResetLinkEmail));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 31 * 60_000);

    expect(await resetPassword(token, "N3w!pass1")).toEqual({ error: "invalid" });
    expect(state.users[0].passwordHash).toBe("existing-hash");
  });
});

describe("logging", () => {
  it("never logs raw tokens or links", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    vi.mocked(mailer.sendRegistrationLinkEmail).mockResolvedValueOnce({ ok: true });
    vi.mocked(mailer.sendRegistrationLinkEmail).mockResolvedValueOnce({ ok: false, error: "boom" });

    const token = await registerAndGetToken();
    await resendRegistrationLink("ada@example.com");
    const resent = tokenFrom(lastLink(mailer.sendRegistrationLinkEmail));
    await completeRegistrationFromToken(token);
    await completeRegistrationFromToken(resent);

    const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls));
    for (const secret of [token, resent, "#token="]) expect(logged).not.toContain(secret);
    spies.forEach((s) => s.mockRestore());
  });
});
