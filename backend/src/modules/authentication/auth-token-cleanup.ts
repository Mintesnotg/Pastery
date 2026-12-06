import { deleteStaleRateLimitBuckets } from "../../shared/lib/rate-limit.js";
import { deleteExpiredEmailTokenData } from "./email-token.repository.js";

const OPPORTUNISTIC_INTERVAL_MS = 10 * 60_000;
let lastRunAt = 0;

/** Deletes expired tokens, expired pending registrations and stale rate-limit buckets (bounded batches). */
export async function runAuthTokenCleanup(batchSize = 500) {
  const emailTokens = await deleteExpiredEmailTokenData(batchSize);
  const rateLimitBuckets = await deleteStaleRateLimitBuckets(batchSize);
  return { ...emailTokens, rateLimitBuckets };
}

/** Fire-and-forget cleanup, at most once per interval per instance. Safe to run on every instance. */
export function scheduleAuthTokenCleanup() {
  const now = Date.now();
  if (now - lastRunAt < OPPORTUNISTIC_INTERVAL_MS) return;
  lastRunAt = now;
  void runAuthTokenCleanup().catch((err) => {
    console.error("[auth-cleanup] failed:", (err as Error).message);
  });
}
