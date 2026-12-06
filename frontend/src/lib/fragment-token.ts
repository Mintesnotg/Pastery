/**
 * Email links carry their token in the URL fragment (`#token=...`), which browsers never
 * send to servers. Read it once, then remove it from the address bar so it does not linger
 * in history or get copied/shared.
 */
export function takeFragmentToken(): { token: string; legacyQueryToken: boolean } {
  if (typeof window === "undefined") return { token: "", legacyQueryToken: false };
  const { hash, pathname, search } = window.location;
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("token") ?? "";

  const query = new URLSearchParams(search);
  const legacyQueryToken = query.has("token");
  query.delete("token");

  if (hash || legacyQueryToken) {
    const qs = query.toString();
    window.history.replaceState(window.history.state, "", `${pathname}${qs ? `?${qs}` : ""}`);
  }
  return { token, legacyQueryToken };
}
