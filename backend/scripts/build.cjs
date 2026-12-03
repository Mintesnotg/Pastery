/**
 * Build: prisma generate, then tsc. Implemented in Node (instead of `a && b`)
 * so it works regardless of npm's script shell.
 */
require("./resolve-database-url.cjs");
const { runNodeBin } = require("./run-node-bin.cjs");
 
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = "mysql://build:build@127.0.0.1:3306/build";
}

for (const step of [
  ["prisma", "generate"],
  ["tsc", "-p", "tsconfig.json"],
]) {
  const status = runNodeBin(step);
  if (status !== 0) process.exit(status);
}
