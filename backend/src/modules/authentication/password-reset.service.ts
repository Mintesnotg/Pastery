import { prisma } from "../../db/index.js";
import { hashPassword } from "../../shared/lib/auth.js";
import {
  buildEmailTokenLink,
  generateEmailToken,
  hashEmailToken,
  isWellFormedEmailToken,
} from "../../shared/lib/email-token.js";
import { sendPasswordResetLinkEmail } from "../../shared/lib/mailer.js";
import { findActiveUserByEmail, updateUserById } from "../users/user.repository.js";
import { consumeEmailToken, createEmailToken, invalidateEmailTokens } from "./email-token.repository.js";

export const PASSWORD_RESET_LINK_TTL_MS = 30 * 60_000;

/**
 * Starts a password reset when an active password-backed account exists.
 * Always safe to call from a public endpoint — callers must return a generic message.
 */
export async function requestPasswordReset(rawEmail: string): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  const user = await findActiveUserByEmail(email);
  if (!user?.passwordHash || !user.passwordSalt) return;

  const { token, tokenHash } = generateEmailToken();
  await prisma.$transaction(async (tx) => {
    await invalidateEmailTokens({ purpose: "password_reset", userId: user.id }, tx);
    await createEmailToken(
      {
        tokenHash,
        purpose: "password_reset",
        userId: user.id,
        expiresAt: new Date(Date.now() + PASSWORD_RESET_LINK_TTL_MS),
      },
      tx,
    );
  });

  const sent = await sendPasswordResetLinkEmail(
    user.email,
    buildEmailTokenLink("/reset-password", token),
    user.firstName || undefined,
  );
  if (!sent.ok) console.error("[password-reset] email failed");
}

export type ResetPasswordResult = { ok: true; email: string } | { error: "invalid" };

export async function resetPassword(token: unknown, password: string): Promise<ResetPasswordResult> {
  if (!isWellFormedEmailToken(token)) return { error: "invalid" };
  const tokenHash = hashEmailToken(token);
  const hashed = await hashPassword(password);

  try {
    return await prisma.$transaction(async (tx): Promise<ResetPasswordResult> => {
      const claimed = await consumeEmailToken(tokenHash, "password_reset", tx);
      if (!claimed?.userId) return { error: "invalid" };

      const updated = await updateUserById(
        claimed.userId,
        {
          passwordHash: hashed.hash,
          passwordSalt: hashed.salt,
          updatedAt: new Date(),
        },
        tx,
      );
      if (!updated) return { error: "invalid" };

      await invalidateEmailTokens({ purpose: "password_reset", userId: claimed.userId }, tx);
      return { ok: true, email: updated.email };
    });
  } catch (err) {
    console.error("[password-reset] reset failed:", (err as Error).message);
    return { error: "invalid" };
  }
}
