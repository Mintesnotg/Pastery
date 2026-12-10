import type { Request, Response } from "express";
import { getPermissionsByRoleIds } from "../permissions/permission.service.js";
import { findUserById } from "../users/user.repository.js";
import { updateUser } from "../users/user.service.js";
import { clientIp, enforceRateLimits } from "../../shared/lib/rate-limit.js";
import { sendError } from "../../shared/utils/response.js";
import type { AuthedRequest } from "./auth.middleware.js";
import { login } from "./auth.service.js";
import { scheduleAuthTokenCleanup } from "./auth-token-cleanup.js";
import {
  confirmEmailChangeSchema,
  forgotPasswordSchema,
  googleAuthSchema,
  loginSchema,
  profileUpdateSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from "./auth.validator.js";
import { confirmEmailChange, requestEmailChange } from "./email-change.service.js";
import { loginWithGoogleIdToken } from "./google-auth.service.js";
import {
  completeRegistrationFromToken,
  resendRegistrationLink,
} from "./email-verification.service.js";
import { requestPasswordReset, resetPassword } from "./password-reset.service.js";

const INVALID_LINK_MESSAGE = "This link is invalid, expired or has already been used. Request a new one.";
const RESEND_GENERIC_MESSAGE =
  "If there is a pending registration for this email, a new verification link has been sent.";
const FORGOT_PASSWORD_GENERIC_MESSAGE =
  "If an account exists for that email, a password reset link has been sent.";
const RESET_PASSWORD_SUCCESS_MESSAGE = "Your password has been updated. Please sign in again.";

function setSessionCookie(res: Response, token: string) {
  const isProd = process.env.NODE_ENV === "production";
  res.cookie("session", token, {
    httpOnly: true,
    // Cross-subdomain / two-host PaaS: None+Secure required for credentialed fetches
    sameSite: isProd ? "none" : "lax",
    secure: isProd,
    path: "/",
  });
}

export async function loginController(req: Request, res: Response) {
  // #region agent log
  fetch("http://127.0.0.1:7812/ingest/0dc9fe19-f7fc-4c41-a85f-c7843619970e", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "23da0f" },
    body: JSON.stringify({
      sessionId: "23da0f",
      runId: "pre-fix",
      hypothesisId: "C",
      location: "auth.controller.ts:loginController",
      message: "login hit",
      data: {
        hasEmail: Boolean((req.body as { email?: string })?.email),
        emailLen: String((req.body as { email?: string })?.email ?? "").length,
      },
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return sendError(res, 400, "Invalid request");
  try {
    const result = await login(parsed.data.email, parsed.data.password);
    // #region agent log
    fetch("http://127.0.0.1:7812/ingest/0dc9fe19-f7fc-4c41-a85f-c7843619970e", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "23da0f" },
      body: JSON.stringify({
        sessionId: "23da0f",
        runId: "pre-fix",
        hypothesisId: "C",
        location: "auth.controller.ts:login-result",
        message: "login service returned",
        data: {
          ok: Boolean(result),
          emailNotVerified: Boolean(result && "emailNotVerified" in result),
          hasToken: Boolean(result && "token" in result),
        },
        timestamp: Date.now(),
      }),
    }).catch(() => {});
    // #endregion
    if (!result) return res.status(401).json({ message: "Invalid credentials" });
    if ("emailNotVerified" in result) {
      return res.status(403).json({
        error: "Email not verified",
        code: "EMAIL_NOT_VERIFIED",
        email: result.email,
      });
    }
    setSessionCookie(res, result.token);
    res.json({ token: result.token, roleIds: result.roleIds });
  } catch (err) {
    // #region agent log
    fetch("http://127.0.0.1:7812/ingest/0dc9fe19-f7fc-4c41-a85f-c7843619970e", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "23da0f" },
      body: JSON.stringify({
        sessionId: "23da0f",
        runId: "pre-fix",
        hypothesisId: "B",
        location: "auth.controller.ts:login-throw",
        message: "login threw",
        data: { error: String((err as Error).message || err) },
        timestamp: Date.now(),
      }),
    }).catch(() => {});
    // #endregion
    throw err;
  }
}

export async function googleAuthController(req: Request, res: Response) {
  const parsed = googleAuthSchema.safeParse(req.body);
  if (!parsed.success) return sendError(res, 400, "Invalid request");

  const result = await loginWithGoogleIdToken(parsed.data.idToken);
  if ("error" in result) {
    if (result.error === "google_not_configured") {
      return sendError(res, 503, "Google sign-in is not configured");
    }
    if (result.error === "customer_role_missing") {
      return sendError(res, 500, "Customer role is not configured");
    }
    if (result.error === "inactive") {
      return sendError(res, 403, "Account is inactive");
    }
    return sendError(res, 401, "Google sign-in failed");
  }

  setSessionCookie(res, result.session.token);
  res.json({
    token: result.session.token,
    roleIds: result.session.roleIds,
    user: result.session.user,
  });
}

export async function verifyEmailController(req: Request, res: Response) {
  const allowed = await enforceRateLimits(res, [
    { scope: "verify-email:ip", identifier: clientIp(req), limit: 20, windowSeconds: 15 * 60 },
  ]);
  if (!allowed) return;
  scheduleAuthTokenCleanup();

  const parsed = verifyEmailSchema.safeParse(req.body);
  if (!parsed.success) return sendError(res, 400, INVALID_LINK_MESSAGE);

  const result = await completeRegistrationFromToken(parsed.data.token);
  debugger;	
  if ("error" in result) {
    if (result.error === "customer_role_missing") {
      return sendError(res, 500, "Customer role is not configured");
    }
    if (result.error === "already_registered") {
      return res.json({
        success: true,
        signInRequired: true,
        message: "Your account already exists. Please sign in.",
      });
    }
    return sendError(res, 400, INVALID_LINK_MESSAGE);
  }

  setSessionCookie(res, result.session.token);
  res.json({
    success: true,
    token: result.session.token,
    roleIds: result.session.roleIds,
    message: "Email verified. You are signed in.",
  });
}

export async function resendVerificationController(req: Request, res: Response) {
  const parsed = resendVerificationSchema.safeParse(req.body);
  if (!parsed.success) return sendError(res, 400, "Invalid request");
  const email = parsed.data.email.trim().toLowerCase();

  const allowed = await enforceRateLimits(res, [
    { scope: "resend:ip", identifier: clientIp(req), limit: 10, windowSeconds: 60 * 60 },
    { scope: "resend:email:minute", identifier: email, limit: 1, windowSeconds: 60 },
    { scope: "resend:email:hour", identifier: email, limit: 5, windowSeconds: 60 * 60 },
  ]);
  if (!allowed) return;
  scheduleAuthTokenCleanup();

  await resendRegistrationLink(email);

  res.json({ success: true, email, message: RESEND_GENERIC_MESSAGE });
}

export async function confirmEmailChangeController(req: Request, res: Response) {
  const allowed = await enforceRateLimits(res, [
    { scope: "confirm-email-change:ip", identifier: clientIp(req), limit: 20, windowSeconds: 15 * 60 },
  ]);
  if (!allowed) return;

  const parsed = confirmEmailChangeSchema.safeParse(req.body);
  if (!parsed.success) return sendError(res, 400, INVALID_LINK_MESSAGE);

  const result = await confirmEmailChange(parsed.data.token);
  if ("error" in result) return sendError(res, 400, INVALID_LINK_MESSAGE);

  res.json({
    success: true,
    email: result.email,
    message: "Your email address has been updated. Please sign in again.",
  });
}

export async function forgotPasswordController(req: Request, res: Response) {
  const parsed = forgotPasswordSchema.safeParse(req.body);
  if (!parsed.success) return sendError(res, 400, "Invalid request");
  const email = parsed.data.email.trim().toLowerCase();

  const allowed = await enforceRateLimits(res, [
    { scope: "forgot-password:ip", identifier: clientIp(req), limit: 10, windowSeconds: 60 * 60 },
    { scope: "forgot-password:email:minute", identifier: email, limit: 1, windowSeconds: 60 },
    { scope: "forgot-password:email:hour", identifier: email, limit: 5, windowSeconds: 60 * 60 },
  ]);
  if (!allowed) return;
  scheduleAuthTokenCleanup();

  await requestPasswordReset(email);

  res.json({ success: true, email, message: FORGOT_PASSWORD_GENERIC_MESSAGE });
}

export async function resetPasswordController(req: Request, res: Response) {
  const allowed = await enforceRateLimits(res, [
    { scope: "reset-password:ip", identifier: clientIp(req), limit: 20, windowSeconds: 15 * 60 },
  ]);
  if (!allowed) return;
  scheduleAuthTokenCleanup();

  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    if (parsed.error.issues.some((i) => i.path[0] === "password")) {
      return sendError(res, 400, parsed.error.issues[0]?.message || "Invalid password");
    }
    return sendError(res, 400, INVALID_LINK_MESSAGE);
  }

  const result = await resetPassword(parsed.data.token, parsed.data.password);
  if ("error" in result) return sendError(res, 400, INVALID_LINK_MESSAGE);

  res.json({
    success: true,
    email: result.email,
    message: RESET_PASSWORD_SUCCESS_MESSAGE,
  });
}

/** Legacy OTP endpoint — clients should use /verify-email with a link token. */
export async function verifyOtpController(_req: Request, res: Response) {
  return sendError(
    res,
    410,
    "OTP verification is no longer supported. Use the link in your email or register again.",
  );
}

export async function meController(req: AuthedRequest, res: Response) {
  if (!req.auth) return sendError(res, 401, "Unauthenticated");

  const roleIds = req.auth?.roleIds ?? [];
  const permissions = await getPermissionsByRoleIds(roleIds);
  const user = await findUserById(req.auth.userId);
  const fullName = user?.fullName ?? null;

  res.json({
    authenticated: true,
    user: req.auth,
    fullName,
    full_name: fullName,
    firstName: user?.firstName ?? "",
    lastName: user?.lastName ?? "",
    email: user?.email ?? req.auth.email,
    emailVerifiedAt: user?.emailVerifiedAt ?? null,
    permissions,
  });
}

export async function updateMeController(req: AuthedRequest, res: Response) {
  if (!req.auth?.userId) return sendError(res, 401, "Unauthenticated");

  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) return sendError(res, 400, "Invalid request");

  const current = await findUserById(req.auth.userId);
  if (!current) return sendError(res, 404, "User not found");

  const requestedEmail = parsed.data.email.trim().toLowerCase();
  const emailChangeRequested = requestedEmail !== current.email.trim().toLowerCase();
  if (emailChangeRequested) {
    const allowed = await enforceRateLimits(res, [
      { scope: "email-change:user", identifier: req.auth.userId, limit: 5, windowSeconds: 60 * 60 },
    ]);
    if (!allowed) return;
  }

  // Email is never changed directly here; it changes only via the confirmation link.
  const result = await updateUser(req.auth.userId, {
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
  });

  if (!result) return sendError(res, 404, "User not found");
  if ("invalidRoleIds" in result) return sendError(res, 400, "Invalid role IDs");

  let pendingEmail: string | null = null;
  if (emailChangeRequested) {
    const change = await requestEmailChange(req.auth.userId, requestedEmail);
    if ("pendingEmail" in change) pendingEmail = change.pendingEmail;
  }

  res.json({
    success: true,
    user: {
      id: result.id,
      email: result.email,
      firstName: result.firstName,
      lastName: result.lastName,
      fullName: result.fullName,
    },
    pendingEmail,
    ...(pendingEmail
      ? {
          message:
            "Profile saved. To change your email, open the confirmation link we sent to the new address.",
        }
      : {}),
  });
}

export async function logoutController(_req: Request, res: Response) {
  const isProd = process.env.NODE_ENV === "production";
  res.clearCookie("session", {
    path: "/",
    httpOnly: true,
    sameSite: isProd ? "none" : "lax",
    secure: isProd,
  });
  res.json({ success: true });
}
