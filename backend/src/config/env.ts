import dotenv from "dotenv";
import path from "node:path";

const cwd = process.cwd();
const backendRoot = cwd.endsWith(`${path.sep}backend`) ? cwd : path.resolve(cwd, "backend");
const repoRoot = path.resolve(backendRoot, "..");

for (const candidate of [
  path.join(backendRoot, ".env"),
  path.join(backendRoot, ".env.local"),
  path.join(repoRoot, ".env"),
  path.join(repoRoot, ".env.local"),
]) {
  dotenv.config({ path: candidate });
}

const required = (name: string, fallback?: string) => {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
};

/** GoDaddy PaaS injects DB_*; local/dev uses DATABASE_URL. */
export function resolveDatabaseUrl(): string {
  const host = process.env.DB_HOST;
  if (host) {
    const user = encodeURIComponent(process.env.DB_USER ?? "");
    const pass = encodeURIComponent(process.env.DB_PASSWORD ?? "");
    const port = process.env.DB_PORT ?? "3306";
    const name = process.env.DB_NAME ?? "";
    const auth = pass ? `${user}:${pass}` : user;
    return `mysql://${auth}@${host}:${port}/${name}`;
  }
  return required("DATABASE_URL");
}

const databaseUrl = resolveDatabaseUrl();
process.env.DATABASE_URL = databaseUrl;

const DEV_JWT_SECRET = "dev-secret-change-me";

function resolveJwtSecret(): string {
  const secret = process.env.JWT_SECRET ?? "";
  if (process.env.NODE_ENV === "production") {
    if (!secret || secret === DEV_JWT_SECRET || secret.length < 32) {
      throw new Error("JWT_SECRET must be set to a random value of at least 32 characters in production");
    }
    return secret;
  }
  return secret || DEV_JWT_SECRET;
}

/** Express `trust proxy`: unset/false, true, a hop count, or a comma-separated list of IPs/subnets. */
function resolveTrustProxy(): boolean | number | string {
  const raw = (process.env.TRUST_PROXY ?? "").trim();
  if (!raw || raw === "false") return false;
  if (raw === "true") return true;
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw;
}

export const env = {
  port: Number(process.env.PORT) || 5000,
  databaseUrl,
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:3000",
  jwtSecret: resolveJwtSecret(),
  trustProxy: resolveTrustProxy(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "15m",
  bootstrapEmail: process.env.ADMIN_BOOTSTRAP_EMAIL ?? "admin@houseofbread.local",
  /** Admin inbox for new/edited standing-order templates; falls back to bootstrapEmail. */
  standingOrderNotifyEmail: process.env.STANDING_ORDER_NOTIFY_EMAIL ?? "",
  bootstrapPassword: required("ADMIN_BOOTSTRAP_PASSWORD", "change-me-now"),
  sessionTtlDays: Number(process.env.SESSION_TTL_DAYS ?? 7),
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
  smtpHost: process.env.SMTP_HOST ?? "",
  smtpPort: Number(process.env.SMTP_PORT ?? 587),
  smtpSecure: process.env.SMTP_SECURE === "true",
  smtpUser: process.env.SMTP_USER ?? "",
  smtpPass: process.env.SMTP_PASS ?? "",
  mailFrom: process.env.MAIL_FROM ?? "House of Bread <info@houseofbreadlondon.co.uk>",
  msGraphTenantId: process.env.MS_GRAPH_TENANT_ID ?? "",
  msGraphClientId: process.env.MS_GRAPH_CLIENT_ID ?? "",
  msGraphClientSecret: process.env.MS_GRAPH_CLIENT_SECRET ?? "",
  msGraphSender: process.env.MS_GRAPH_SENDER ?? "info@houseofbreadlondon.co.uk",
  frontendUrl: process.env.FRONTEND_URL ?? process.env.CORS_ORIGIN ?? "http://localhost:3000",
  /** `graph` | `godaddy` | `smtp` | `auto` (graph if configured, else godaddy when NODE_ENV=production or DB_HOST set) */
  emailTransport: (process.env.EMAIL_TRANSPORT ?? "auto").toLowerCase(),
};
