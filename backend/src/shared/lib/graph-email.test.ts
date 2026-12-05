import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/env.js", () => ({
  env: {
    msGraphTenantId: "tenant",
    msGraphClientId: "client",
    msGraphClientSecret: "secret",
    msGraphSender: "info@example.com",
  },
}));

const tokenResponse = () =>
  new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });

describe("sendEmailViaGraph", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends via Graph and reuses the cached token", async () => {
    fetchMock
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }));
    const { sendEmailViaGraph } = await import("./graph-email.js");

    await sendEmailViaGraph({ to: "a@b.com", subject: "Hi", html: "<p>x</p>" });
    await sendEmailViaGraph({ to: "c@d.com", subject: "Hi", html: "<p>y</p>" });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const [tokenUrl] = fetchMock.mock.calls[0];
    expect(tokenUrl).toBe("https://login.microsoftonline.com/tenant/oauth2/v2.0/token");

    const [sendUrl, sendInit] = fetchMock.mock.calls[1];
    expect(sendUrl).toBe("https://graph.microsoft.com/v1.0/users/info%40example.com/sendMail");
    expect(sendInit.headers.Authorization).toBe("Bearer tok");
    const payload = JSON.parse(sendInit.body);
    expect(payload.message.toRecipients[0].emailAddress.address).toBe("a@b.com");
    expect(payload.message.body).toEqual({ contentType: "HTML", content: "<p>x</p>" });
  });

  it("throws with the Graph error code when sendMail is rejected", async () => {
    fetchMock
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: "ErrorAccessDenied", message: "Access is denied." } }), {
          status: 403,
        }),
      );
    const { sendEmailViaGraph } = await import("./graph-email.js");

    await expect(sendEmailViaGraph({ to: "a@b.com", subject: "Hi", html: "x" })).rejects.toThrow(
      /403.*ErrorAccessDenied/,
    );
  });

  it("throws when the token request fails", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "invalid_client", error_description: "bad secret" }), { status: 401 }),
    );
    const { sendEmailViaGraph } = await import("./graph-email.js");

    await expect(sendEmailViaGraph({ to: "a@b.com", subject: "Hi", html: "x" })).rejects.toThrow(/invalid_client/);
  });
});
