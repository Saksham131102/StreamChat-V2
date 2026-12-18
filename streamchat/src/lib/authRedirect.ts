/**
 * Extracts and validates the `?redirect=` query param so authenticated users
 * return to their intended in-app destination (e.g. an invited watch-party room)
 * while blocking open-redirect attacks and auth redirect loops.
 */
export function getSafeRedirectPath(search: string, fallback = "/browse"): string {
  const raw = new URLSearchParams(search).get("redirect")?.trim();
  if (!raw) return fallback;

  // Allow only relative in-app paths (block https://..., //evil.com, /\evil.com)
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return fallback;
  }

  // Prevent redirect loops back into auth pages
  if (raw === "/signin" || raw.startsWith("/signin?") || raw === "/signup" || raw.startsWith("/signup?")) {
    return fallback;
  }

  return raw;
}

export function buildSignInRedirectUrl(intendedPath: string): string {
  const trimmed = intendedPath.trim();
  if (
    !trimmed ||
    trimmed === "/" ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.startsWith("/signin") ||
    trimmed.startsWith("/signup")
  ) {
    return "/signin";
  }

  return `/signin?redirect=${encodeURIComponent(trimmed)}`;
}
