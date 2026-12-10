import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { config } from "dotenv";
import { pbkdf2, randomBytes } from "node:crypto";
import { promisify } from "node:util";

config({ path: new URL("../.env", import.meta.url) });

const pbkdf2Async = promisify(pbkdf2);
const ITERATIONS = 600_000;
const KEYLEN = 32;

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const derived = await pbkdf2Async(password, salt, ITERATIONS, KEYLEN, "sha256");
  return {
    salt,
    hash: `pbkdf2_sha256$${ITERATIONS}$${derived.toString("hex")}`,
  };
}

const adapter = new PrismaMariaDb(process.env.DATABASE_URL);
const prisma = new PrismaClient({ adapter });
const password = await hashPassword("change-me-now");
await prisma.user.update({
  where: { email: "admin@houseofbread.local" },
  data: {
    passwordHash: password.hash,
    passwordSalt: password.salt,
    emailVerifiedAt: new Date(),
  },
});
console.log("admin-password-reset-ok");
await prisma.$disconnect();
