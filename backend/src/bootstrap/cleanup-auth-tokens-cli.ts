import { prisma } from "../db/index.js";
import { runAuthTokenCleanup } from "../modules/authentication/auth-token-cleanup.js";

try {
  let total = { tokens: 0, pendingRegistrations: 0, rateLimitBuckets: 0 };
  for (;;) {
    const batch = await runAuthTokenCleanup(500);
    total = {
      tokens: total.tokens + batch.tokens,
      pendingRegistrations: total.pendingRegistrations + batch.pendingRegistrations,
      rateLimitBuckets: total.rateLimitBuckets + batch.rateLimitBuckets,
    };
    if (batch.tokens + batch.pendingRegistrations + batch.rateLimitBuckets === 0) break;
  }
  console.log("Auth token cleanup done:", total);
} catch (error) {
  console.error("Auth token cleanup failed:", (error as Error).message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}

process.exit(process.exitCode ?? 0);
