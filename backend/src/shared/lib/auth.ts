import crypto from "node:crypto";
import { promisify } from "node:util";
import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../../config/env.js";

export type SessionPayload = {
  sub: string;
  email: string;
  roleIds: number[];
  roles: string[];
};

const pbkdf2 = promisify(crypto.pbkdf2);

const PBKDF2_ALGO = "pbkdf2_sha256";
const PBKDF2_ITERATIONS = 600_000;
const LEGACY_PBKDF2_ITERATIONS = 120_000;
const PBKDF2_KEY_LENGTH = 32;

async function derive(password: string, salt: string, iterations: number) {
  return pbkdf2(password, salt, iterations, PBKDF2_KEY_LENGTH, "sha256");
}

/**
 * Stored format: `pbkdf2_sha256$<iterations>$<hex>`; salt is kept in `password_salt`.
 * Legacy rows hold a bare 64-char hex digest at 120k iterations.
 */
export async function hashPassword(password: string, salt = crypto.randomBytes(16).toString("hex")) {
  const key = await derive(password, salt, PBKDF2_ITERATIONS);
  return { salt, hash: `${PBKDF2_ALGO}$${PBKDF2_ITERATIONS}$${key.toString("hex")}` };
}

function parseStoredHash(stored: string): { iterations: number; digest: Buffer } | null {
  const parts = stored.split("$");
  if (parts.length === 3 && parts[0] === PBKDF2_ALGO) {
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations < 1 || !/^[0-9a-f]+$/i.test(parts[2])) return null;
    return { iterations, digest: Buffer.from(parts[2], "hex") };
  }
  if (/^[0-9a-f]{64}$/i.test(stored)) {
    return { iterations: LEGACY_PBKDF2_ITERATIONS, digest: Buffer.from(stored, "hex") };
  }
  return null;
}

export async function verifyPassword(
  password: string,
  salt: string,
  stored: string,
): Promise<{ ok: boolean; needsRehash: boolean }> {
  const parsed = parseStoredHash(stored);
  if (!parsed || parsed.digest.length !== PBKDF2_KEY_LENGTH) return { ok: false, needsRehash: false };
  const candidate = await derive(password, salt, parsed.iterations);
  const ok = crypto.timingSafeEqual(candidate, parsed.digest);
  return { ok, needsRehash: ok && parsed.iterations < PBKDF2_ITERATIONS };
}

const SESSION_TYPE = "session";

export function signSession(payload: SessionPayload) {
  const options: SignOptions = { expiresIn: env.jwtExpiresIn as SignOptions["expiresIn"] };
  return jwt.sign({ ...payload, typ: SESSION_TYPE }, env.jwtSecret, options);
}

export function verifySession(token: string) {
  let decoded: SessionPayload & { typ?: unknown };
  try {
    decoded = jwt.verify(token, env.jwtSecret, { algorithms: ["HS256"] }) as SessionPayload & {
      typ?: unknown;
    };
  } catch {
    throw new Error("Invalid session");
  }
  // Reject any other JWT signed with the same secret (e.g. legacy registration links).
  if (decoded.typ !== SESSION_TYPE || typeof decoded.sub !== "string" || !decoded.sub) {
    throw new Error("Invalid session");
  }
  return decoded as SessionPayload;
}
