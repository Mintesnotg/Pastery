import type { EmailTokenPurpose } from "@prisma/client";
import { prisma, type DbClient } from "../../db/index.js";

export type PendingRegistrationInput = {
  email: string;
  firstName: string;
  lastName: string;
  passwordHash: string;
  passwordSalt: string;
  expiresAt: Date;
};

export function upsertPendingRegistration(data: PendingRegistrationInput, database: DbClient = prisma) {
  return database.pendingRegistration.upsert({
    where: { email: data.email },
    create: data,
    update: data,
  });
}

export function findPendingRegistrationByEmail(email: string, database: DbClient = prisma) {
  return database.pendingRegistration.findUnique({ where: { email } });
}

export function deletePendingRegistration(id: string, database: DbClient = prisma) {
  return database.pendingRegistration.deleteMany({ where: { id } });
}

/** Marks every still-usable token of the owner/purpose as consumed (resend invalidates old links). */
export function invalidateEmailTokens(
  where: { purpose: EmailTokenPurpose; pendingRegistrationId?: string; userId?: string },
  database: DbClient = prisma,
) {
  return database.emailToken.updateMany({
    where: { ...where, consumedAt: null },
    data: { consumedAt: new Date() },
  });
}

export function createEmailToken(
  data: {
    tokenHash: string;
    purpose: EmailTokenPurpose;
    expiresAt: Date;
    pendingRegistrationId?: string;
    userId?: string;
    newEmail?: string;
  },
  database: DbClient = prisma,
) {
  return database.emailToken.create({ data });
}

/**
 * Atomically claims a token: only one caller can flip `consumedAt` for an unexpired,
 * unused token of the expected purpose. Returns null for unknown, expired, reused or
 * wrong-purpose tokens.
 */
export async function consumeEmailToken(
  tokenHash: string,
  purpose: EmailTokenPurpose,
  database: DbClient = prisma,
) {
  const now = new Date();
  const claimed = await database.emailToken.updateMany({
    where: { tokenHash, purpose, consumedAt: null, expiresAt: { gt: now } },
    data: { consumedAt: now },
  });
  if (claimed.count !== 1) return null;
  return database.emailToken.findUnique({
    where: { tokenHash },
    include: { pendingRegistration: true },
  });
}

export async function deleteExpiredEmailTokenData(limit = 500, database: DbClient = prisma) {
  const now = new Date();
  const expiredTokens = await database.emailToken.findMany({
    where: { expiresAt: { lt: now } },
    select: { id: true },
    take: limit,
  });
  const expiredPending = await database.pendingRegistration.findMany({
    where: { expiresAt: { lt: now } },
    select: { id: true },
    take: limit,
  });
  const tokens = expiredTokens.length
    ? await database.emailToken.deleteMany({ where: { id: { in: expiredTokens.map((t) => t.id) } } })
    : { count: 0 };
  const pending = expiredPending.length
    ? await database.pendingRegistration.deleteMany({
        where: { id: { in: expiredPending.map((p) => p.id) } },
      })
    : { count: 0 };
  return { tokens: tokens.count, pendingRegistrations: pending.count };
}
