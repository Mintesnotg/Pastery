"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { apiFetch, clearSessionToken } from "@/lib/api";
import { takeFragmentToken } from "@/lib/fragment-token";

const BROWN = "#734F32";
const INK = "#3F2A18";
const INVALID_LINK = "This link is invalid, expired or has already been used. Request the change again from your profile.";

type Status = "reading" | "ready" | "submitting" | "done" | "error";

export default function VerifyEmailChangePage() {
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<Status>("reading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    // Deferred so StrictMode's mount/unmount/mount runs the read exactly once.
    const id = window.setTimeout(() => {
      const { token: fragmentToken } = takeFragmentToken();
      if (fragmentToken) {
        setToken(fragmentToken);
        setStatus("ready");
      } else {
        setStatus("error");
        setMessage("Missing confirmation link. Open the link from your email.");
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const confirm = async () => {
    if (!token || status === "submitting") return;
    setStatus("submitting");
    try {
      const res = await apiFetch("/api/auth/confirm-email-change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      setToken("");
      if (!res.ok) throw new Error(data.error || INVALID_LINK);
      // The current session still carries the old email; sign in again to refresh it.
      clearSessionToken();
      await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
      setStatus("done");
      setMessage(data.message || "Your email address has been updated. Please sign in again.");
    } catch (err) {
      setStatus("error");
      setMessage((err as Error).message || INVALID_LINK);
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <h1 className="font-serif text-3xl font-semibold" style={{ color: INK }}>
        Confirm your new email
      </h1>
      {status === "ready" ? (
        <p className="mt-3 text-sm leading-relaxed text-[#6B5A4A]">
          Click the button below to use this address for your House of Bread account.
        </p>
      ) : null}

      <div className="mt-8">
        {status === "reading" || status === "submitting" ? (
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
            Confirm new email
          </button>
        ) : null}
        {status === "error" && message ? <p className="text-sm text-red-600">{message}</p> : null}
        {status === "done" && message ? <p className="text-sm text-green-700">{message}</p> : null}
      </div>

      {status === "error" || status === "done" ? (
        <div className="mt-8 flex flex-col gap-3">
          <Link
            href="/account"
            className="rounded-full py-3.5 text-center text-sm font-semibold text-white"
            style={{ backgroundColor: BROWN }}
          >
            Sign in
          </Link>
        </div>
      ) : null}
    </div>
  );
}