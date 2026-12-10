import type { User } from "#prisma/client";
import { prisma } from "../../db/index.js";
import { hashPassword } from "../../shared/lib/auth.js";
import {
  buildEmailTokenLink,
  buildFrontendLink,
  generateEmailToken,
  hashEmailToken,
  isWellFormedEmailToken,
} from "../../shared/lib/email-token.js";
import { sendAccountExistsEmail, sendRegistrationLinkEmail } from "../../shared/lib/mailer.js";
import { createUser, findUserByEmail, replaceUserRoles } from "../users/user.repository.js";
import {
  consumeEmailToken,
  createEmailToken,
  deletePendingRegistration,
  findPendingRegistrationByEmail,
  invalidateEmailTokens,
  upsertPendingRegistration,
} from "./email-token.repository.js";
import { buildSessionForUser, findCustomerRoleId } from "./google-auth.service.js";

export const REGISTRATION_LINK_TTL_MS = 30 * 60_000;
/** How long registration details are kept so "resend" works without re-entering the password. */
export const PENDING_REGISTRATION_TTL_MS = 24 * 60 * 60_000;

function isPasswordComplex(password: string): boolean {
  return /[a-zA-Z]/.test(password) && /\d/.test(password) && /[^a-zA-Z\d]/.test(password);
}

function linkExpiry(pendingExpiresAt: Date) {
  return new Date(Math.min(Date.now() + REGISTRATION_LINK_TTL_MS, pendingExpiresAt.getTime()));
}

/** Creates a fresh link token for a pending registration and invalidates any earlier ones. */
async function issueRegistrationToken(pendingRegistrationId: string, pendingExpiresAt: Date) {
  const { token, tokenHash } = generateEmailToken();
  await prisma.$transaction(async (tx) => {
    await invalidateEmailTokens({ purpose: "register", pendingRegistrationId }, tx);
    await createEmailToken(
      { tokenHash, purpose: "register", pendingRegistrationId, expiresAt: linkExpiry(pendingExpiresAt) },
      tx,
    );
  });
  return token;
}

export type StartRegistrationResult =
  | { ok: true; email: string }
  | { weakPassword: true }
  | { invalid: true }
  | { sendFailed: true; error: string };

/**
 * Public register: validate, store the pending registration server-side and email an
 * opaque single-use link. Responds identically whether or not the email already has an
 * account (existing owners get a "you already have an account" email instead).
 */
export async function startPublicRegistration(input: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}): Promise<StartRegistrationResult> {
  const email = input.email.trim().toLowerCase();
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  const password = input.password;

  if (!email || !password || !firstName || !lastName) return { invalid: true };
  if (password.length < 8) return { invalid: true };
  if (!isPasswordComplex(password)) return { weakPassword: true };

  // Hash before the existence check so both branches take the same time.
  const hashed = await hashPassword(password);

  const existing = await findUserByEmail(email);
  if (existing) {
    const sent = await sendAccountExistsEmail(email, buildFrontendLink("/account"), existing.firstName || undefined);
    if (!sent.ok) return { sendFailed: true, error: "Failed to send verification email" };
    return { ok: true, email };
  }

  const pending = await upsertPendingRegistration({
    email,
    firstName,
    lastName,
    passwordHash: hashed.hash,
    passwordSalt: hashed.salt,
    expiresAt: new Date(Date.now() + PENDING_REGISTRATION_TTL_MS),
  });
  const token = await issueRegistrationToken(pending.id, pending.expiresAt);

  const sent = await sendRegistrationLinkEmail(email, buildEmailTokenLink("/verify", token), firstName);
  if (!sent.ok) return { sendFailed: true, error: "Failed to send verification email" };

  return { ok: true, email };
}

/**
 * Resend: needs only the email. Issues a new link (old ones stop working) when a pending,
 * unexpired registration exists; otherwise does nothing. Callers must respond generically.
 */
export async function resendRegistrationLink(rawEmail: string): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return;

  const pending = await findPendingRegistrationByEmail(email);
  if (!pending || pending.expiresAt.getTime() <= Date.now()) return;
  if (await findUserByEmail(email)) return;

  const token = await issueRegistrationToken(pending.id, pending.expiresAt);
  const sent = await sendRegistrationLinkEmail(email, buildEmailTokenLink("/verify", token), pending.firstName);
  if (!sent.ok) console.error("[registration] resend email failed");
}

export type CompleteRegistrationResult =
  | { ok: true; session: Awaited<ReturnType<typeof buildSessionForUser>> }
  | { error: "invalid" | "already_registered" | "customer_role_missing" };

type ConfirmOutcome = { kind: "invalid" } | { kind: "already_registered" } | { kind: "created"; user: User };

export async function completeRegistrationFromToken(token: unknown): Promise<CompleteRegistrationResult> {
  debugger;	
  if (!isWellFormedEmailToken(token)) return { error: "invalid" };
  const tokenHash = hashEmailToken(token);

  const customerRoleId = await findCustomerRoleId();
  debugger;	
  if (customerRoleId == null) return { error: "customer_role_missing" };

  let outcome: ConfirmOutcome;
  try {
    outcome = await prisma.$transaction(async (tx): Promise<ConfirmOutcome> => {
      const claimed = await consumeEmailToken(tokenHash, "register", tx);
      const pending = claimed?.pendingRegistration;
      if (!pending || pending.expiresAt.getTime() <= Date.now()) return { kind: "invalid" };

      if (await findUserByEmail(pending.email, tx)) {
        await deletePendingRegistration(pending.id, tx);
        return { kind: "already_registered" };
      }

      const user = await createUser(
        {
          email: pending.email,
          passwordHash: pending.passwordHash,
          passwordSalt: pending.passwordSalt,
          firstName: pending.firstName,
          lastName: pending.lastName,
          fullName: `${pending.firstName} ${pending.lastName}`.trim(),
          active: true,
          emailVerifiedAt: new Date(),
        },
        tx,
      );
      await replaceUserRoles(user.id, [customerRoleId], tx);
      // Cascades to this registration's tokens, so the link can never be replayed.
      await deletePendingRegistration(pending.id, tx);
      return { kind: "created", user };
    });
  } catch (err) {
    // Unique-email race (e.g. a concurrent Google sign-in created the user first).
    if ((err as { code?: string }).code === "P2002") return { error: "already_registered" };
    console.error("[registration] confirm failed:", (err as Error).message);
    return { error: "invalid" };
  }

  if (outcome.kind === "invalid") return { error: "invalid" };
  // Never hand out a session for an account that existed before this link was used.
  if (outcome.kind === "already_registered") return { error: "already_registered" };

  const session = await buildSessionForUser(outcome.user.id, outcome.user.email);
  return { ok: true, session };
}
