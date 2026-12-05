import { env } from "../../config/env.js";

let cachedToken: { value: string; expiresAt: number } | null = null;

export function isGraphConfigured(): boolean {
  return Boolean(env.msGraphTenantId && env.msGraphClientId && env.msGraphClientSecret && env.msGraphSender);
}

async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt) return cachedToken.value;

  const res = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(env.msGraphTenantId)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env.msGraphClientId,
        client_secret: env.msGraphClientSecret,
        scope: "https://graph.microsoft.com/.default",
        grant_type: "client_credentials",
      }),
      signal: AbortSignal.timeout(15_000),
    },
  );

  const body = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !body.access_token) {
    throw new Error(`Graph token request failed (${res.status}): ${body.error ?? "unknown"} ${body.error_description ?? ""}`.trim());
  }

  // Refresh a minute early to avoid using a token that expires mid-request.
  cachedToken = { value: body.access_token, expiresAt: Date.now() + ((body.expires_in ?? 3600) - 60) * 1000 };
  return cachedToken.value;
}

export async function sendEmailViaGraph(input: { to: string; subject: string; html: string }): Promise<void> {
  const token = await getAccessToken();

  const res = await fetch(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(env.msGraphSender)}/sendMail`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          subject: input.subject,
          body: { contentType: "HTML", content: input.html },
          toRecipients: [{ emailAddress: { address: input.to } }],
        },
        saveToSentItems: true,
      }),
      signal: AbortSignal.timeout(15_000),
    },
  );

  if (res.status !== 202) {
    if (res.status === 401) cachedToken = null;
    const body = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
    throw new Error(`Graph sendMail failed (${res.status}): ${body.error?.code ?? "unknown"} ${body.error?.message ?? ""}`.trim());
  }
}
