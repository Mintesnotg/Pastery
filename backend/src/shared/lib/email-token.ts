import crypto from "node:crypto";
import { env } from "../../config/env.js";

const TOKEN_BYTES = 32;
// 32 bytes as unpadded base64url is always 43 characters.
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Opaque, URL-safe, single-use link token. Only `tokenHash` may be persisted. */
export function generateEmailToken() {
  const token = crypto.randomBytes(TOKEN_BYTES).toString("base64url");
  return { token, tokenHash: hashEmailToken(token) };
}

export function hashEmailToken(token: string) {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

/** Cheap shape check so malformed / legacy JWT input never reaches the database. */
export function isWellFormedEmailToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

/**
 * The token goes in the URL fragment: browsers never send fragments to servers,
 * so it stays out of access/proxy/CDN logs and Referer headers.
 */
export function buildEmailTokenLink(path: string, token: string) {
  const base = env.frontendUrl.replace(/\/$/, "");
  return `${base}/${path.replace(/^\//, "")}#token=${token}`;
}

export function buildFrontendLink(path: string) {
  return `${env.frontendUrl.replace(/\/$/, "")}/${path.replace(/^\//, "")}`;
}
