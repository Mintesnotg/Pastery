"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { apiFetch, setSessionToken } from "@/lib/api";
import { takeFragmentToken } from "@/lib/fragment-token";

const BROWN = "#734F32";
const INK = "#3F2A18";
const INVALID_LINK = "This link is invalid, expired or has already been used. Request a new one.";

function redirectAfterAuth(next?: string | null) {
  if (next && next.startsWith("/") && !next.startsWith("//")) return next;
  return "/dashboard/place-order";
}

type Status = "reading" | "ready" | "submitting" | "done" | "signin" | "error";

function VerifyInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next");
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<Status>("reading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    // Deferred so StrictMode's mount/unmount/mount runs the read exactly once.
    const id = window.setTimeout(() => {
      const { token: fragmentToken, legacyQueryToken } = takeFragmentToken();
      if (fragmentToken) {
        setToken(fragmentToken);
        setStatus("ready");
        return;
      }
      setStatus("error");
      setMessage(
        legacyQueryToken
          ? "This verification link is no longer valid. Register again or resend to get a new link."
          : "Missing verification link. Open the link from your email, or register again.",
      );
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  // Confirmation needs an explicit click so email link scanners that open the page cannot use the token.
  const confirm = async () => {
    if (!token || status === "submitting") return;
    setStatus("submitting");
    setMessage("");
    try {
      const res = await apiFetch("/api/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        token?: string;
        signInRequired?: boolean;
      };
      setToken("");
      if (!res.ok) throw new Error(data.error || INVALID_LINK);
      if (data.signInRequired || !data.token) {
        setStatus("signin");
        setMessage(data.message || "Your account already exists. Please sign in.");
        return;
      }
      setSessionToken(data.token);
      setStatus("done");
      setMessage(data.message || "Email verified. Redirecting…");
      router.replace(redirectAfterAuth(next));
    } catch (err) {
      setStatus("error");
      setMessage((err as Error).message || INVALID_LINK);
    }
  };

  const busy = status === "reading" || status === "submitting";

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <h1 className="font-serif text-3xl font-semibold" style={{ color: INK }}>
        Confirm your email
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-[#6B5A4A]">
        {status === "ready"
          ? "Click the button below to confirm your email and activate your House of Bread account."
          : status === "submitting"
            ? "Verifying your link…"
            : status === "error"
              ? "We could not complete verification."
              : ""}
      </p>

      <div className="mt-8">
        {busy ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-8 w-8 animate-spin" style={{ color: BROWN }} />
          </div>
        ) : null}
        {status === "ready" ? (
          <button
            type="button"
            onClick={() => void confirm()}
            className="w-full rounded-full py-3.5 text-center text-sm font-semibold text-white"
            style={{ backgroundColor: BROWN }}
          >
            Confirm my email
          </button>
        ) : null}
        {status === "error" && message ? <p className="text-sm text-red-600">{message}</p> : null}
        {(status === "done" || status === "signin") && message ? (
          <p className="text-sm text-green-700">{message}</p>
        ) : null}
      </div>

      {status === "error" || status === "signin" ? (
        <div className="mt-8 flex flex-col gap-3">
          {status === "error" ? (
            <Link
              href="/account?tab=register"
              className="rounded-full py-3.5 text-center text-sm font-semibold text-white"
              style={{ backgroundColor: BROWN }}
            >
              Back to register / resend link
            </Link>
          ) : null}
          <Link href="/account" className="text-center text-sm font-semibold text-[#734F32] underline">
            Sign in
          </Link>
        </div>
      ) : null}
    </div>
  );
}

export default function VerifyLinkPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-[#734F32]" />
        </div>
      }
    >
      <VerifyInner />
    </Suspense>
  );
}