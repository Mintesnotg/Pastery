"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { z } from "zod";
import { apiFetch, clearSessionToken } from "@/lib/api";
import { takeFragmentToken } from "@/lib/fragment-token";

const BROWN = "#734F32";
const INK = "#3F2A18";
const INVALID_LINK =
  "This link is invalid, expired or has already been used. Request a new password reset.";

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .regex(/[a-zA-Z]/, "Password must contain at least one letter")
  .regex(/\d/, "Password must contain at least one number")
  .regex(/[^a-zA-Z\d]/, "Password must contain at least one special character");

const formSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string().min(1, "Confirm your password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

type Status = "reading" | "ready" | "submitting" | "done" | "error";

export default function ResetPasswordPage() {
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<Status>("reading");
  const [message, setMessage] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ password?: string; confirmPassword?: string }>(
    {},
  );

  useEffect(() => {
    const id = window.setTimeout(() => {
      const { token: fragmentToken } = takeFragmentToken();
      if (fragmentToken) {
        setToken(fragmentToken);
        setStatus("ready");
      } else {
        setStatus("error");
        setMessage("Missing reset link. Open the link from your email.");
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || status === "submitting") return;

    const parsed = formSchema.safeParse({ password, confirmPassword });
    if (!parsed.success) {
      const next: { password?: string; confirmPassword?: string } = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "password" || key === "confirmPassword") next[key] = issue.message;
      }
      setFieldErrors(next);
      return;
    }
    setFieldErrors({});
    setStatus("submitting");

    try {
      const res = await apiFetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password: parsed.data.password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      setToken("");
      if (!res.ok) throw new Error(data.error || INVALID_LINK);

      clearSessionToken();
      await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);

      setStatus("done");
      setMessage(data.message || "Your password has been updated. Please sign in again.");
    } catch (err) {
      setStatus("error");
      setMessage((err as Error).message || INVALID_LINK);
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <h1 className="font-serif text-3xl font-semibold" style={{ color: INK }}>
        Choose a new password
      </h1>

      {status === "ready" || status === "submitting" ? (
        <p className="mt-3 text-sm leading-relaxed text-[#6B5A4A]">
          Enter a new password for your House of Bread account. You will sign in again afterwards.
        </p>
      ) : null}

      <div className="mt-8">
        {status === "reading" ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-8 w-8 animate-spin" style={{ color: BROWN }} />
          </div>
        ) : null}

        {status === "ready" || status === "submitting" ? (
          <form onSubmit={(e) => void onSubmit(e)} className="space-y-5">
            <div>
              <label
                htmlFor="reset-password"
                className="block text-sm font-medium"
                style={{ color: INK }}
              >
                New password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="reset-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, password: undefined }));
                  }}
                  className="w-full rounded-xl border border-[#E8D9C8] bg-white px-4 py-3 pr-11 text-sm outline-none focus:border-[#734F32] focus:ring-2 focus:ring-[#734F32]/20"
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-[#6B5A4A]"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {fieldErrors.password ? (
                <p className="mt-1.5 text-sm text-red-600">{fieldErrors.password}</p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="reset-confirm"
                className="block text-sm font-medium"
                style={{ color: INK }}
              >
                Confirm password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="reset-confirm"
                  type={showConfirm ? "text" : "password"}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                  }}
                  className="w-full rounded-xl border border-[#E8D9C8] bg-white px-4 py-3 pr-11 text-sm outline-none focus:border-[#734F32] focus:ring-2 focus:ring-[#734F32]/20"
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-[#6B5A4A]"
                  aria-label={showConfirm ? "Hide password" : "Show password"}
                  onClick={() => setShowConfirm((v) => !v)}
                >
                  {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {fieldErrors.confirmPassword ? (
                <p className="mt-1.5 text-sm text-red-600">{fieldErrors.confirmPassword}</p>
              ) : null}
            </div>

            <button
              type="submit"
              disabled={status === "submitting"}
              className="flex w-full items-center justify-center gap-2 rounded-full py-3.5 text-sm font-semibold text-white disabled:opacity-60"
              style={{ backgroundColor: BROWN }}
            >
              {status === "submitting" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Saving…
                </>
              ) : (
                "Update password"
              )}
            </button>
          </form>
        ) : null}

        {status === "error" && message ? <p className="text-sm text-red-600">{message}</p> : null}
        {status === "done" && message ? <p className="text-sm text-green-700">{message}</p> : null}
      </div>

      {status === "error" || status === "done" ? (
        <div className="mt-8 flex flex-col gap-3">
          {status === "error" ? (
            <Link
              href="/forgot-password"
              className="rounded-full py-3.5 text-center text-sm font-semibold text-white"
              style={{ backgroundColor: BROWN }}
            >
              Request a new link
            </Link>
          ) : null}
          <Link
            href="/account"
            className={`rounded-full py-3.5 text-center text-sm font-semibold ${
              status === "done" ? "text-white" : "border border-[#E8D9C8] text-[#3F2A18]"
            }`}
            style={status === "done" ? { backgroundColor: BROWN } : undefined}
          >
            Sign in
          </Link>
        </div>
      ) : null}
    </div>
  );
}
