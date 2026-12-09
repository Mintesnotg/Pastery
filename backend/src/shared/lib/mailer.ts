import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { env } from "../../config/env.js";
import { sendEmailViaGateway } from "./godaddy-email.js";
import { isGraphConfigured, sendEmailViaGraph } from "./graph-email.js";

let transporter: Transporter | null = null;

function resolveTransport(): "graph" | "godaddy" | "smtp" {
  if (env.emailTransport === "graph" || env.emailTransport === "godaddy" || env.emailTransport === "smtp") {
    return env.emailTransport;
  }
  if (isGraphConfigured()) return "graph";
  // auto: platform production / GoDaddy DB present
  return process.env.NODE_ENV === "production" || Boolean(process.env.DB_HOST) ? "godaddy" : "smtp";
}

function getTransporter() {
  if (!env.smtpHost || !env.smtpUser || !env.smtpPass) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpSecure,
      auth: {
        user: env.smtpUser,
        pass: env.smtpPass,
      },
      requireTLS: !env.smtpSecure && env.smtpPort === 587,
    });
  }
  return transporter;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function verificationEmailHtml(otp: string, name?: string) {
  const greeting = name ? `Hi ${escapeHtml(name)},` : "Hello,";
  const safeOtp = escapeHtml(otp);

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <title>Your verification code</title>
</head>
<body style="margin:0;padding:0;background-color:#F6EFE6;">

  <!-- Preheader: preview text shown in the inbox list -->
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">
    Your House of Bread verification code is ${safeOtp}. It expires in 30 minutes.
  </div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F6EFE6;">
    <tr>
      <td align="center" style="padding:32px 16px;">

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
               style="max-width:560px;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #EADBC8;">

          <!-- Header band -->
          <tr>
            <td align="center" style="background-color:#8B4513;padding:28px 24px;">
              <div style="font-family:Georgia,'Times New Roman',serif;font-size:26px;letter-spacing:1px;color:#FFF8EE;font-weight:bold;">
                House of Bread
              </div>
              <div style="font-family:Georgia,'Times New Roman',serif;font-size:13px;color:#F0D9BC;margin-top:4px;letter-spacing:2px;text-transform:uppercase;">
                Freshly baked, London
              </div>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:36px 32px 8px 32px;font-family:Georgia,'Times New Roman',serif;color:#3F2A18;">
              <h1 style="margin:0 0 16px 0;font-size:24px;line-height:1.3;font-weight:bold;color:#3F2A18;">
                Your verification code
              </h1>
              <p style="margin:0 0 12px 0;font-size:16px;line-height:1.6;">${greeting}</p>
              <p style="margin:0;font-size:16px;line-height:1.6;">
                Enter this code on the verification page to activate your House of Bread account.
              </p>
            </td>
          </tr>

          <!-- OTP code -->
          <tr>
            <td align="center" style="padding:28px 32px;">
              <div style="background-color:#FBF6EE;border:1px solid #EADBC8;border-radius:12px;padding:20px 24px;">
                <div style="font-family:Georgia,'Times New Roman',serif;font-size:36px;letter-spacing:8px;font-weight:bold;color:#8B4513;line-height:1.2;">
                  ${safeOtp}
                </div>
              </div>
            </td>
          </tr>

          <!-- Expiry notice -->
          <tr>
            <td style="padding:0 32px 32px 32px;font-family:Georgia,'Times New Roman',serif;">
              <p style="margin:0;font-size:14px;line-height:1.6;color:#6B5A4A;text-align:center;">
                This code expires in <strong>30 minutes</strong>.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="border-top:1px solid #EADBC8;padding:20px 32px 28px 32px;font-family:Georgia,'Times New Roman',serif;">
              <p style="margin:0 0 8px 0;font-size:12px;line-height:1.6;color:#9A8575;">
                If you didn't create an account with House of Bread, you can safely ignore this email and no account will be activated.
              </p>
              <p style="margin:0;font-size:12px;line-height:1.6;color:#9A8575;">
                &copy; ${new Date().getFullYear()} House of Bread &middot; London, UK
              </p>
            </td>
          </tr>

        </table>

      </td>
    </tr>
  </table>
</body>
</html>`;
}

/** Log-safe recipient: `j***@example.com`. Never log full addresses, links or tokens. */
export function maskEmail(address: string) {
  const [local = "", domain = ""] = address.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
}

export async function sendEmail(input: {
  to: string;
  subject: string;
  html: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const transport = resolveTransport();
  const recipient = maskEmail(input.to);

  if (transport === "graph") {
    if (!isGraphConfigured()) {
      console.warn("[mailer] Microsoft Graph not configured; email not sent:", input.subject, recipient);
      return { ok: false, error: "Email service not configured" };
    }
    try {
      await sendEmailViaGraph(input);
      return { ok: true };
    } catch (err) {
      console.error("[mailer] Microsoft Graph send failed:", recipient, (err as Error).message);
      return { ok: false, error: "Failed to send email" };
    }
  }

  if (transport === "godaddy") {
    try {
      // Omit `from` — gateway uses verified/canonical sender on PaaS.
      await sendEmailViaGateway({
        to: input.to,
        subject: input.subject,
        html: input.html,
      });
      return { ok: true };
    } catch (err) {
      console.error("[mailer] GoDaddy gateway send failed:", recipient, (err as Error).message);
      return { ok: false, error: "Failed to send email" };
    }
  }

  const mailer = getTransporter();
  if (!mailer) {
    console.warn("[mailer] SMTP not configured; email not sent:", input.subject, recipient);
    return { ok: false, error: "Email service not configured" };
  }

  try {
    await mailer.sendMail({
      from: env.mailFrom,
      to: input.to,
      subject: input.subject,
      html: input.html,
    });
    return { ok: true };
  } catch (err) {
    // Only the message: nodemailer errors can carry the full envelope/body.
    console.error("[mailer] SMTP send failed:", recipient, (err as Error).message);
    return { ok: false, error: "Failed to send email" };
  }
}

export async function sendVerificationEmail(email: string, otp: string, name?: string) {
  return sendEmail({
    to: email,
    subject: "Your House of Bread verification code",
    html: verificationEmailHtml(otp, name),
  });
}

type ActionEmailInput = {
  title: string;
  name?: string;
  /** Pre-escaped HTML paragraphs. */
  bodyHtml: string;
  button?: { label: string; url: string };
  footer: string;
};

function actionEmailHtml(input: ActionEmailInput) {
  const greeting = input.name ? `Hi ${escapeHtml(input.name)},` : "Hello,";
  const title = escapeHtml(input.title);
  const safeUrl = input.button ? escapeHtml(input.button.url) : "";
  const buttonRows = input.button
    ? `
          <tr>
            <td align="center" style="padding:28px 32px;">
              <a href="${safeUrl}"
                 style="display:inline-block;background-color:#8B4513;color:#FFF8EE;text-decoration:none;font-family:Georgia,'Times New Roman',serif;font-size:16px;font-weight:bold;padding:14px 28px;border-radius:10px;">
                ${escapeHtml(input.button.label)}
              </a>
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px 32px 32px;font-family:Georgia,'Times New Roman',serif;">
              <p style="margin:0;font-size:13px;line-height:1.6;color:#6B5A4A;word-break:break-all;">
                Or paste this link into your browser:<br />
                <a href="${safeUrl}" style="color:#8B4513;">${safeUrl}</a>
              </p>
            </td>
          </tr>`
    : "";

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="referrer" content="no-referrer" />
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background-color:#F6EFE6;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F6EFE6;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
               style="max-width:560px;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #EADBC8;">
          <tr>
            <td align="center" style="background-color:#8B4513;padding:28px 24px;">
              <div style="font-family:Georgia,'Times New Roman',serif;font-size:26px;letter-spacing:1px;color:#FFF8EE;font-weight:bold;">
                House of Bread
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:36px 32px 8px 32px;font-family:Georgia,'Times New Roman',serif;color:#3F2A18;">
              <h1 style="margin:0 0 16px 0;font-size:24px;line-height:1.3;font-weight:bold;color:#3F2A18;">
                ${title}
              </h1>
              <p style="margin:0 0 12px 0;font-size:16px;line-height:1.6;">${greeting}</p>
              ${input.bodyHtml}
            </td>
          </tr>${buttonRows}
          <tr>
            <td style="border-top:1px solid #EADBC8;padding:20px 32px 28px 32px;font-family:Georgia,'Times New Roman',serif;">
              <p style="margin:0;font-size:12px;line-height:1.6;color:#9A8575;">
                ${escapeHtml(input.footer)}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

const paragraph = (html: string) =>
  `<p style="margin:0 0 12px 0;font-size:16px;line-height:1.6;">${html}</p>`;

export function registrationLinkEmailHtml(verifyUrl: string, name?: string) {
  return actionEmailHtml({
    title: "Confirm your email",
    name,
    bodyHtml: paragraph(
      "Click the button below to verify your email and activate your House of Bread account. " +
        "This link expires in <strong>30 minutes</strong> and can be used once.",
    ),
    button: { label: "Verify email", url: verifyUrl },
    footer:
      "If you did not create an account, you can ignore this email. No account is created unless this link is confirmed.",
  });
}

export async function sendRegistrationLinkEmail(email: string, verifyUrl: string, name?: string) {
  return sendEmail({
    to: email,
    subject: "Confirm your House of Bread account",
    html: registrationLinkEmailHtml(verifyUrl, name),
  });
}

/** Sent instead of a registration link when the address already has an account (no enumeration). */
export async function sendAccountExistsEmail(email: string, signInUrl: string, name?: string) {
  return sendEmail({
    to: email,
    subject: "You already have a House of Bread account",
    html: actionEmailHtml({
      title: "You already have an account",
      name,
      bodyHtml: paragraph(
        "Someone (hopefully you) tried to register a new House of Bread account with this email address, " +
          "but an account already exists. You can sign in with your password or with Google.",
      ),
      button: { label: "Sign in", url: signInUrl },
      footer: "If this wasn't you, you can ignore this email. Your account has not been changed.",
    }),
  });
}

export async function sendEmailChangeLinkEmail(newEmail: string, confirmUrl: string, name?: string) {
  return sendEmail({
    to: newEmail,
    subject: "Confirm your new House of Bread email address",
    html: actionEmailHtml({
      title: "Confirm your new email address",
      name,
      bodyHtml: paragraph(
        "Click the button below to use this address for your House of Bread account. " +
          "This link expires in <strong>30 minutes</strong> and can be used once.",
      ),
      button: { label: "Confirm new email", url: confirmUrl },
      footer: "If you did not request this change, ignore this email. Your account email will not change.",
    }),
  });
}

export async function sendEmailChangeNoticeEmail(oldEmail: string, name?: string) {
  return sendEmail({
    to: oldEmail,
    subject: "Email change requested on your House of Bread account",
    html: actionEmailHtml({
      title: "Email change requested",
      name,
      bodyHtml: paragraph(
        "A request was made to change the email address on your House of Bread account. " +
          "The change only takes effect once it is confirmed from the new address.",
      ),
      footer:
        "If you did not request this, sign in and change your password, or contact us. Your email has not been changed yet.",
    }),
  });
}

export async function sendPasswordResetLinkEmail(email: string, resetUrl: string, name?: string) {
  return sendEmail({
    to: email,
    subject: "Reset your House of Bread password",
    html: actionEmailHtml({
      title: "Reset your password",
      name,
      bodyHtml: paragraph(
        "Click the button below to choose a new password for your House of Bread account. " +
          "This link expires in <strong>30 minutes</strong> and can be used once.",
      ),
      button: { label: "Reset password", url: resetUrl },
      footer:
        "If you did not request a password reset, you can ignore this email. Your password will not change.",
    }),
  });
}

const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export async function sendStandingOrderPendingEmail(input: {
  to: string;
  reviewUrl: string;
  standingOrderId: number;
  businessName: string;
  contactEmail: string;
  preferredTime: string;
  weekdays: number[];
}) {
  const days = input.weekdays
    .slice()
    .sort((a, b) => a - b)
    .map((d) => WEEKDAY_SHORT[d - 1] ?? String(d))
    .join(", ");

  return sendEmail({
    to: input.to,
    subject: `Standing order #${input.standingOrderId} awaiting approval`,
    html: actionEmailHtml({
      title: "Standing order needs review",
      bodyHtml:
        paragraph(
          `A standing order template for <strong>${escapeHtml(input.businessName)}</strong> ` +
            `(${escapeHtml(input.contactEmail || "no contact email")}) is pending approval.`,
        ) +
        paragraph(
          `Template <strong>#${input.standingOrderId}</strong>: ${escapeHtml(days)} at ` +
            `<strong>${escapeHtml(input.preferredTime)}</strong>.`,
        ) +
        paragraph("Orders are only generated after you approve the template."),
      button: { label: "Review standing orders", url: input.reviewUrl },
      footer: "You received this because standing-order notifications are enabled for this environment.",
    }),
  });
}
export type InvoiceReminderEmailInput = {
  to: string;
  contactName?: string;
  businessName: string;
  invoiceNumber: string;
  amountDue: number;
  dueDate: string;
  kind: "pre_due" | "due";
};

function invoiceReminderEmailHtml(input: InvoiceReminderEmailInput) {
  const greeting = input.contactName
    ? `Hi ${escapeHtml(input.contactName)},`
    : "Hello,";
  const title =
    input.kind === "pre_due"
      ? "Invoice payment reminder"
      : "Invoice due today";
  const body =
    input.kind === "pre_due"
      ? `This is a friendly reminder that invoice <strong>${escapeHtml(input.invoiceNumber)}</strong> for <strong>${escapeHtml(input.businessName)}</strong> is due in 2 days.`
      : `Invoice <strong>${escapeHtml(input.invoiceNumber)}</strong> for <strong>${escapeHtml(input.businessName)}</strong> is due today.`;

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background-color:#F6EFE6;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F6EFE6;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
               style="max-width:560px;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #EADBC8;">
          <tr>
            <td align="center" style="background-color:#8B4513;padding:28px 24px;">
              <div style="font-family:Georgia,'Times New Roman',serif;font-size:26px;letter-spacing:1px;color:#FFF8EE;font-weight:bold;">
                House of Bread
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:36px 32px;font-family:Georgia,'Times New Roman',serif;color:#3F2A18;">
              <h1 style="margin:0 0 16px 0;font-size:22px;line-height:1.3;font-weight:bold;">${title}</h1>
              <p style="margin:0 0 12px 0;font-size:16px;line-height:1.6;">${greeting}</p>
              <p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;">${body}</p>
              <p style="margin:0;font-size:16px;line-height:1.6;">
                Amount due: <strong>£${input.amountDue.toFixed(2)}</strong><br />
                Due date: <strong>${escapeHtml(input.dueDate)}</strong>
              </p>
            </td>
          </tr>
          <tr>
            <td style="border-top:1px solid #EADBC8;padding:20px 32px 28px 32px;font-family:Georgia,'Times New Roman',serif;">
              <p style="margin:0;font-size:12px;line-height:1.6;color:#9A8575;">
                &copy; ${new Date().getFullYear()} House of Bread &middot; London, UK
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendInvoiceReminderEmail(input: InvoiceReminderEmailInput) {
  const subject =
    input.kind === "pre_due"
      ? `Reminder: invoice ${input.invoiceNumber} due soon`
      : `Invoice ${input.invoiceNumber} is due today`;
  return sendEmail({
    to: input.to,
    subject,
    html: invoiceReminderEmailHtml(input),
  });
}
