const MIN_TRACKED_TIME = Date.parse("2020-01-01T00:00:00.000Z");
const CLOCK_FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

// Third-party page URLs must never contain a bearer, callback code, or other
// credential. Normalize separators/casing so aliases such as `tg-token`,
// `oauthCode`, and percent-encoded query keys reach the same boundary.
const SENSITIVE_ANALYTICS_KEYS = new Set([
  "t",
  "unsub",
  "code",
  "state",
  "token",
  "tgtoken",
  "authtoken",
  "logintoken",
  "oauthtoken",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "sessiontoken",
  "authorizationcode",
  "authcode",
  "oauthcode",
  "authstate",
  "oauthstate",
  "relaystate",
  "codeverifier",
  "otp",
  "nonce",
  "credential",
  "credentials",
  "secret",
  "password",
  "passwd",
  "apikey",
  "samlresponse",
  "assertion",
  "ticket",
]);

function compactQueryKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isSensitiveAnalyticsKey(value: string): boolean {
  const key = compactQueryKey(value);
  return SENSITIVE_ANALYTICS_KEYS.has(key)
    || key.endsWith("token")
    || key.endsWith("secret")
    || key.endsWith("password")
    || key.endsWith("credential");
}

/** Detect a credential key even when it is nested inside `next` or similarly encoded values. */
function hasNestedSensitiveQuery(value: string): boolean {
  let candidate = value;
  for (let depth = 0; depth < 3; depth += 1) {
    const queryAt = candidate.indexOf("?");
    const fragmentAt = candidate.indexOf("#");
    const start = queryAt >= 0 ? queryAt + 1 : fragmentAt >= 0 ? fragmentAt + 1 : -1;
    if (start >= 0) {
      const nested = new URLSearchParams(candidate.slice(start));
      for (const key of nested.keys()) {
        if (isSensitiveAnalyticsKey(key)) return true;
      }
    }
    try {
      const decoded = decodeURIComponent(candidate.replace(/\+/g, "%20"));
      if (decoded === candidate) break;
      candidate = decoded;
    } catch {
      break;
    }
  }
  return false;
}

/** True when a query contains a credential directly or in an encoded nested URL. */
export function hasSensitiveAnalyticsQuery(search: string | URLSearchParams | null | undefined): boolean {
  if (!search) return false;
  const params = typeof search === "string"
    ? new URLSearchParams(search.startsWith("?") ? search.slice(1) : search)
    : search;
  for (const [key, value] of params.entries()) {
    if (isSensitiveAnalyticsKey(key) || hasNestedSensitiveQuery(value)) return true;
  }
  return false;
}

/** Block automatic integrations when either URL query or fragment carries authentication state. */
export function hasSensitiveAnalyticsLocation(
  location: Pick<Location, "search" | "hash">,
): boolean {
  return hasSensitiveAnalyticsQuery(location.search)
    || hasSensitiveAnalyticsQuery(location.hash);
}

/** Keep ordinary campaign/navigation queries, but reduce any credential-bearing URL to its path. */
export function analyticsPagePath(pathname: string, search: string | URLSearchParams | null | undefined): string {
  if (!search) return pathname;
  if (hasSensitiveAnalyticsQuery(search)) return pathname;
  const query = typeof search === "string"
    ? search.replace(/^\?/, "")
    : search.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** Clamp malformed or implausible client clocks to trusted server receipt time. */
export function normalizeEventTimestamp(value: unknown, now = new Date()): string {
  if (typeof value !== "string") return now.toISOString();
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || parsed < MIN_TRACKED_TIME || parsed > now.getTime() + CLOCK_FUTURE_TOLERANCE_MS) {
    return now.toISOString();
  }
  return new Date(parsed).toISOString();
}

/** Keep route telemetry useful while dropping query strings, fragments, and raw IDs. */
export function normalizeTrackedPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const pathname = new URL(value, "https://medpruf.invalid").pathname;
    const segments = pathname.split("/").map((segment) => {
      if (!segment) return segment;
      if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(segment) || /^\d{4,}$/.test(segment)) return ":id";
      if (/^[A-Za-z0-9_-]{24,}$/.test(segment)) return ":id";
      return segment;
    });
    return segments.join("/").slice(0, 300) || "/";
  } catch {
    return null;
  }
}
