import crypto from "node:crypto";
import type { Request, Response } from "express";
import { prisma } from "../../db/index.js";
import { sendError } from "../utils/response.js";

export type RateLimitRule = {
  /** Logical bucket name, e.g. "register:email". */
  scope: string;
  /** Raw identifier (IP, email, user id). Hashed before storage so no PII lands in the table. */
  identifier: string;
  limit: number;
  windowSeconds: number;
};

function bucketKey(scope: string, identifier: string) {
  const digest = crypto.createHash("sha256").update(identifier.trim().toLowerCase()).digest("hex");
  return `${scope}:${digest}`;
}

/**
 * Fixed-window counter stored in MySQL so all backend instances share it.
 * Uses the DB clock; the upsert's row lock makes the increment + read atomic.
 * Returns true when the request is allowed.
 */
export async function consumeRateLimit(rule: RateLimitRule): Promise<boolean> {
  const key = bucketKey(rule.scope, rule.identifier);
  const window = Math.max(1, Math.floor(rule.windowSeconds));
  const count = await prisma.$transaction(async (tx) => {
    // `count` is assigned before `window_start`, so both IF()s read the old window_start.
    await tx.$executeRaw`
      INSERT INTO rate_limit_buckets (\`key\`, window_start, count)
      VALUES (${key}, NOW(6), 1)
      ON DUPLICATE KEY UPDATE
        count = IF(window_start <= NOW(6) - INTERVAL ${window} SECOND, 1, count + 1),
        window_start = IF(window_start <= NOW(6) - INTERVAL ${window} SECOND, NOW(6), window_start)`;
    const rows = await tx.$queryRaw<{ count: number | bigint }[]>`
      SELECT count FROM rate_limit_buckets WHERE \`key\` = ${key}`;
    return Number(rows[0]?.count ?? 0);
  });
  return count <= rule.limit;
}

/** Applies every rule; responds 429 and returns false if any is exceeded. */
export async function enforceRateLimits(res: Response, rules: RateLimitRule[]): Promise<boolean> {
  for (const rule of rules) {
    if (!rule.identifier) continue;
    if (!(await consumeRateLimit(rule))) {
      res.setHeader("Retry-After", String(rule.windowSeconds));
      sendError(res, 429, "Too many requests. Please wait a moment and try again.");
      return false;
    }
  }
  return true;
}

export function clientIp(req: Request) {
  return req.ip || req.socket.remoteAddress || "unknown";
}

/** Removes buckets whose window ended more than a day ago (longest window in use is 1h). */
export async function deleteStaleRateLimitBuckets(limit = 500) {
  return prisma.$executeRaw`
    DELETE FROM rate_limit_buckets
    WHERE window_start < NOW(6) - INTERVAL 1 DAY
    LIMIT ${limit}`;
}
