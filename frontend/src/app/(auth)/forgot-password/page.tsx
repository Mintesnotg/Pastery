"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { z } from "zod";
import { apiFetch } from "@/lib/api";

const BROWN = "#734F32";
const INK = "#3F2A18";

const emailSchema = z.object({
  email: z.string().email("Enter a valid email"),
});

const GENERIC_SUCCESS =
  "If an account exists for that email, a password reset link has been sent.";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setFieldError("");

    const parsed = emailSchema.safeParse({ email: email.trim() });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message || "Enter a valid email");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: parsed.data.email.toLowerCase() }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) throw new Error(data.error || "Could not send reset link");
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <h1 className="font-serif text-3xl font-semibold" style={{ color: INK }}>
        Forgot password
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-[#6B5A4A]">
        Enter the email for your House of Bread account. If we find a matching password login, we
        will send a one-time reset link.
      </p>

      {done ? (
        <div className="mt-8 space-y-6">
          <p className="text-sm text-green-700">{GENERIC_SUCCESS}</p>
          <Link
            href="/account"
            className="block w-full rounded-full py-3.5 text-center text-sm font-semibold text-white"
            style={{ backgroundColor: BROWN }}
          >
            Back to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} className="mt-8 space-y-5">
          <div>
            <label htmlFor="forgot-email" className="block text-sm font-medium" style={{ color: INK }}>
              Email
            </label>
            <input
              id="forgot-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setFieldError("");
                setError("");
              }}
              className="mt-1.5 w-full rounded-xl border border-[#E8D9C8] bg-white px-4 py-3 text-sm outline-none focus:border-[#734F32] focus:ring-2 focus:ring-[#734F32]/20"
            />
            {fieldError ? <p className="mt-1.5 text-sm text-red-600">{fieldError}</p> : null}
          </div>

          {error ? <p className="text-sm text-red-600">{error}</p> : null}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-full py-3.5 text-sm font-semibold text-white disabled:opacity-60"
            style={{ backgroundColor: BROWN }}
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Sending…
              </>
            ) : (
              "Send reset link"
            )}
          </button>

          <Link
            href="/account"
            className="block text-center text-sm font-medium hover:underline"
            style={{ color: BROWN }}
          >
            Back to sign in
          </Link>
        </form>
      )}
    </div>
  );
}
