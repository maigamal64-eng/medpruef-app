"use client";

/**
 * a-explain-button-1214 (SPEC R10): is the "Frage erklären" button on for this learner?
 * First render false (the server HTML has no session), then the session cache
 * `medpruef:explain-button:<userId>` (10 minutes), then one `GET /api/mentor/explain-button` per user
 * per 10 minutes. A failed or odd read keeps false (today's card). Same shape as useMentorAvailability.
 */
import { useEffect, useLayoutEffect, useState } from "react";
import { getStoredSession } from "@/lib/auth";
import { authFetch } from "@/lib/authFetch";

export const EXPLAIN_BUTTON_TTL_MS = 10 * 60_000;
export const explainButtonCacheKey = (userId: string) => `medpruef:explain-button:${userId}`;

interface CacheStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
function sessionStore(): CacheStorage | null {
  try { return typeof sessionStorage === "undefined" ? null : sessionStorage; } catch { return null; }
}

/** The cached answer when it is younger than the ttl, else null. Never throws. */
export function readExplainButtonCache(userId: string, now: number = Date.now(), storage: CacheStorage | null = sessionStore()): boolean | null {
  try {
    const saved = JSON.parse(storage?.getItem(explainButtonCacheKey(userId)) ?? "null") as { on?: unknown; at?: unknown } | null;
    if (!saved || typeof saved.on !== "boolean" || typeof saved.at !== "number") return null;
    return now - saved.at < EXPLAIN_BUTTON_TTL_MS ? saved.on : null;
  } catch { return null; }
}
export function writeExplainButtonCache(userId: string, on: boolean, now: number = Date.now(), storage: CacheStorage | null = sessionStore()): void {
  try { storage?.setItem(explainButtonCacheKey(userId), JSON.stringify({ on, at: now })); } catch { /* Storage is optional. */ }
}
/** Only the literal boolean true turns it on. */
export function parseExplainButtonBody(body: unknown): boolean {
  return typeof body === "object" && body !== null && !Array.isArray(body) && (body as { on?: unknown }).on === true;
}

function currentUserId(): string | null {
  try { const id = getStoredSession()?.user?.id; return id && !id.startsWith("guest_") ? id : null; }
  catch { return null; }
}

const inflight = new Map<string, Promise<boolean | null>>();
/** One GET per user at a time; null = the read failed (the caller keeps false and does not cache). */
function probe(userId: string): Promise<boolean | null> {
  const cached = readExplainButtonCache(userId);
  if (cached !== null) return Promise.resolve(cached);
  const running = inflight.get(userId);
  if (running) return running;
  const pending = (async (): Promise<boolean | null> => {
    try {
      const res = await authFetch("/api/mentor/explain-button", { timeoutMs: 8_000, skipAuthRedirect: true });
      if (!res.ok) return null;
      const on = parseExplainButtonBody(await res.json());
      writeExplainButtonCache(userId, on);
      return on;
    } catch { return null; }
  })().finally(() => { inflight.delete(userId); });
  inflight.set(userId, pending);
  return pending;
}

export function useExplainButton(): boolean {
  const [on, setOn] = useState(false);
  useLayoutEffect(() => {
    const uid = currentUserId();
    const cached = uid ? readExplainButtonCache(uid) : null;
    if (cached) setOn(true);
  }, []);
  useEffect(() => {
    let live = true;
    const uid = currentUserId();
    if (!uid) return;
    void probe(uid).then((value) => { if (live && currentUserId() === uid) setOn(value === true); });
    return () => { live = false; };
  }, []);
  return on;
}
