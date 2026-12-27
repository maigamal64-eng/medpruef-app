/**
 * Sentry scrub for Telegram bot tokens (a-whop-cancel-signal, reviewer P2).
 * The Bot API puts the token in the request path (/bot<id>:<secret>/...), so
 * an outgoing-fetch breadcrumb or span can carry it. Every string in a
 * breadcrumb, event or transaction is rewritten before it leaves the server.
 */
const TOKEN_RE = /bot\d{3,}:[A-Za-z0-9_-]{10,}/g;

/** The sign-in link of the bot (/?tg_token=<uuid>), plain or encoded inside another address. */
const LOGIN_TOKEN_RE = /(tg_token(?:=|%3D|%253D))[^&#%\s"'<>]+/gi;

export function scrubTelegramToken(text: string): string {
  return text.replace(TOKEN_RE, "bot<redacted>").replace(LOGIN_TOKEN_RE, "$1<redacted>");
}

function walk(value: unknown, depth: number): unknown {
  if (depth > 8) return value;
  if (typeof value === "string") return scrubTelegramToken(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) value[i] = walk(value[i], depth + 1);
    return value;
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const key of Object.keys(obj)) obj[key] = walk(obj[key], depth + 1);
    return obj;
  }
  return value;
}

/** Mutates and returns the Sentry payload with every bot token redacted. */
export function scrubSentryPayload<T>(payload: T): T {
  try {
    return walk(payload, 0) as T;
  } catch {
    return payload;
  }
}

const BROWSER_EVENT_KEYS = ["transaction", "message", "request", "contexts", "spans", "breadcrumbs", "exception", "tags", "extra"] as const;

/**
 * The same for the browser. Page load spans carry the first address of the page,
 * also after the token left the address bar. Only the parts that are sent are
 * walked: the event also holds live SDK objects.
 */
export function scrubBrowserEvent<T extends object>(event: T): T {
  const parts = event as Record<string, unknown>;
  for (const key of BROWSER_EVENT_KEYS) if (parts[key]) parts[key] = scrubSentryPayload(parts[key]);
  return event;
}
