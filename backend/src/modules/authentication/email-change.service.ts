import { prisma } from "../../db/index.js";
import {
  buildEmailTokenLink,
  generateEmailToken,
  hashEmailToken,
  isWellFormedEmailToken,
} from "../../shared/lib/email-token.js";
import { sendEmailChangeLinkEmail, sendEmailChangeNoticeEmail } from "../../shared/lib/mailer.js";
import { findUserByEmail, findUserById, updateUserById } from "../users/user.repository.js";
import { consumeEmailToken, createEmailToken, invalidateEmailTokens } from "./email-token.repository.js";

export const EMAIL_CHANGE_LINK_TTL_MS = 30 * 60_000;

export type RequestEmailChangeResult =
  | { unchanged: true }
  | { pendingEmail: string }
  | { notFound: true };

/**
 * Starts an email change: nothing changes until the link sent to the new address is used.
 * The old address is notified. Responds the same whether or not the new address is taken.
 */
export async function requestEmailChange(userId: string, rawNewEmail: string): Promise<RequestEmailChangeResult> {
  const newEmail = rawNewEmail.trim().toLowerCase();
  const user = await findUserById(userId);
  if (!user) return { notFound: true };
  if (newEmail === user.email.trim().toLowerCase()) return { unchanged: true };

  const name = user.firstName || undefined;
  const taken = await findUserByEmail(newEmail);

  if (!taken) {
    const { token, tokenHash } = generateEmailToken();
    await prisma.$transaction(async (tx) => {
      await invalidateEmailTokens({ purpose: "email_change", userId }, tx);
      await createEmailToken(
        {
          tokenHash,
          purpose: "email_change",
          userId,
          newEmail,
          expiresAt: new Date(Date.now() + EMAIL_CHANGE_LINK_TTL_MS),
        },
        tx,
      );
    });
    const sent = await sendEmailChangeLinkEmail(newEmail, buildEmailTokenLink("/verify-email-change", token), name);
    if (!sent.ok) console.error("[email-change] confirmation email failed");
  }

  const notice = await sendEmailChangeNoticeEmail(user.email, name);
  if (!notice.ok) console.error("[email-change] notice email failed");

  return { pendingEmail: newEmail };
}

export type ConfirmEmailChangeResult = { ok: true; email: string } | { error: "invalid" };

export async function confirmEmailChange(token: unknown): Promise<ConfirmEmailChangeResult> {
  if (!isWellFormedEmailToken(token)) return { error: "invalid" };
  const tokenHash = hashEmailToken(token);

  try {
    return await prisma.$transaction(async (tx): Promise<ConfirmEmailChangeResult> => {
      const claimed = await consumeEmailToken(tokenHash, "email_change", tx);
      if (!claimed?.userId || !claimed.newEmail) return { error: "invalid" };

      const owner = await findUserByEmail(claimed.newEmail, tx);
      if (owner && owner.id !== claimed.userId) return { error: "invalid" };

      const updated = await updateUserById(
        claimed.userId,
        { email: claimed.newEmail, emailVerifiedAt: new Date(), updatedAt: new Date() },
        tx,
      );
      if (!updated) return { error: "invalid" };
      await invalidateEmailTokens({ purpose: "email_change", userId: claimed.userId }, tx);
      return { ok: true, email: updated.email };
    });
  } catch (err) {
    if ((err as { code?: string }).code !== "P2002") {
      console.error("[email-change] confirm failed:", (err as Error).message);
    }
    return { error: "invalid" };
  }
}
