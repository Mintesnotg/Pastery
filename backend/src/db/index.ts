import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "#prisma/client";
// Resolve DATABASE_URL from DB_* (GoDaddy) or .env before the adapter connects
import { env } from "../config/env.js";

function createAdapter() {
  const rawUrl = env.databaseUrl;
  const parsed = new URL(rawUrl);
  // Node's URL.password may leave %XX encoded; mariadb auth needs the real password.
  // Passing the full connection string lets the driver parse it correctly.
  // #region agent log
  fetch("http://127.0.0.1:7812/ingest/0dc9fe19-f7fc-4c41-a85f-c7843619970e", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "23da0f" },
    body: JSON.stringify({
      sessionId: "23da0f",
      runId: "post-fix",
      hypothesisId: "B",
      location: "db/index.ts:createAdapter",
      message: "creating mariadb adapter from connection string",
      data: {
        host: parsed.hostname,
        port: Number(parsed.port || 3306),
        database: parsed.pathname.replace(/^\//, ""),
        hasUser: Boolean(parsed.username),
        passwordStillEncoded: /%[0-9A-Fa-f]{2}/.test(parsed.password),
        mode: "connection-string",
      },
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
  return new PrismaMariaDb(rawUrl, { database: parsed.pathname.replace(/^\//, "") });
}

const globalForPrisma = globalThis as typeof globalThis & {
  __houseOfBreadPrisma?: PrismaClient;
};

let prismaInstance: PrismaClient;
try {
  prismaInstance =
    globalForPrisma.__houseOfBreadPrisma ??
    new PrismaClient({
      adapter: createAdapter(),
      log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    });
  // #region agent log
  fetch("http://127.0.0.1:7812/ingest/0dc9fe19-f7fc-4c41-a85f-c7843619970e", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "23da0f" },
    body: JSON.stringify({
      sessionId: "23da0f",
      runId: "pre-fix",
      hypothesisId: "B",
      location: "db/index.ts:prisma-ok",
      message: "PrismaClient constructed",
      data: { reused: Boolean(globalForPrisma.__houseOfBreadPrisma) },
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
} catch (err) {
  // #region agent log
  fetch("http://127.0.0.1:7812/ingest/0dc9fe19-f7fc-4c41-a85f-c7843619970e", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "23da0f" },
    body: JSON.stringify({
      sessionId: "23da0f",
      runId: "pre-fix",
      hypothesisId: "B",
      location: "db/index.ts:prisma-fail",
      message: "PrismaClient construct failed",
      data: { error: String((err as Error).message || err) },
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
  throw err;
}

export const prisma = prismaInstance;

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__houseOfBreadPrisma = prisma;
}

export type DbClient = PrismaClient | Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
