import { config as loadEnv } from "dotenv";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, env } from "prisma/config";

const backendRoot = path.dirname(fileURLToPath(import.meta.url));

for (const candidate of [
  path.join(backendRoot, ".env"),
  path.join(backendRoot, ".env.local"),
  path.join(backendRoot, "..", ".env"),
  path.join(backendRoot, "..", ".env.local"),
]) {
  loadEnv({ path: candidate });
}

// GoDaddy PaaS injects DB_*; map to DATABASE_URL for Migrate / generate.
const require = createRequire(import.meta.url);
require("./scripts/resolve-database-url.cjs");

if (!process.env.DATABASE_URL) {
  // Placeholder so `prisma generate` can run during install/build without a live DB.
  process.env.DATABASE_URL = "mysql://build:build@127.0.0.1:3306/build";
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
