"use client";

/**
 * assistant-1225 (SPEC section 2): the assistant switches for this learner, { card, start, way }.
 * First render off (the server HTML has no session), then the session cache `medpruef:ai-help:<userId>`
 * (10 minutes; an expired value is still shown while it is asked again, so the footer row does not jump
 * under a finger), then one `GET /api/ai-help/switches` per user per 10 minutes. A failed read keeps what
 * is shown, off on a first visit (today's app). Same shape as useExplainButton.
 */
import { useEffect, useLayoutEffect, useState } from "react";
import { getStoredSession } from "@/lib/auth";
import { authFetch } from "@/lib/authFetch";
import { AI_HELP_OFF, AI_HELP_WAYS, type AiHelpSwitches, type AiHelpWay } from "./contract";

export { AI_HELP_OFF };
export const AI_HELP_TTL_MS = 10 * 60_000;
export const aiHelpCacheKey = (userId: string) => `medpruef:ai-help:${userId}`;

interface CacheStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
function sessionStore(): CacheStorage | null {
  try { return typeof sessionStorage === "undefined" ? null : sessionStorage; } catch { return null; }
}
const isWay = (v: unknown): v is AiHelpWay => (AI_HELP_WAYS as readonly unknown[]).includes(v);

/** The cached answer when it is younger than the ttl (or at any age with `expired`), else null. Never throws. */
export function readAiHelpCache(userId: string, now: number = Date.now(), storage: CacheStorage | null = sessionStore(), expired = false): AiHelpSwitches | null {
  try {
    const saved = JSON.parse(storage?.getItem(aiHelpCacheKey(userId)) ?? "null") as { card?: unknown; start?: unknown; way?: unknown; at?: unknown } | null;
    if (!saved || typeof saved.card !== "boolean" || typeof saved.start !== "boolean" || !isWay(saved.way) || typeof saved.at !== "number") return null;
    return expired || now - saved.at < AI_HELP_TTL_MS ? { card: saved.card, start: saved.start, way: saved.way } : null;
  } catch { return null; }
}
export function writeAiHelpCache(userId: string, value: AiHelpSwitches, now: number = Date.now(), storage: CacheStorage | null = sessionStore()): void {
  try { storage?.setItem(aiHelpCacheKey(userId), JSON.stringify({ card: value.card, start: value.start, way: value.way, at: now })); } catch { /* Storage is optional. */ }
}
/** Only literal booleans and a known way count. */
export function parseAiHelpBody(body: unknown): AiHelpSwitches {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return AI_HELP_OFF;
  const b = body as { card?: unknown; start?: unknown; way?: unknown };
  return { card: b.card === true, start: b.start === true, way: isWay(b.way) ? b.way : "none" };
}

function currentUserId(): string | null {
  try { const id = getStoredSession()?.user?.id; return id && !id.startsWith("guest_") ? id : null; }
  catch { return null; }
}

const inflight = new Map<string, Promise<AiHelpSwitches | null>>();
/** One GET per user at a time; null = the read failed (the caller keeps off and does not cache). */
function probe(userId: string): Promise<AiHelpSwitches | null> {
  const cached = readAiHelpCache(userId);
  if (cached !== null) return Promise.resolve(cached);
  const running = inflight.get(userId);
  if (running) return running;
  const pending = (async (): Promise<AiHelpSwitches | null> => {
    try {
      const res = await authFetch("/api/ai-help/switches", { timeoutMs: 8_000, skipAuthRedirect: true });
      if (!res.ok) return null;
      const value = parseAiHelpBody(await res.json());
      writeAiHelpCache(userId, value);
      return value;
    } catch { return null; }
  })().finally(() => { inflight.delete(userId); });
  inflight.set(userId, pending);
  return pending;
}

const mounted = new Set<(value: AiHelpSwitches) => void>();
/** Ask again before the ten minutes are over: the way changes when credits were spent or the mail was confirmed. A failed read keeps what is shown. */
export async function refreshAiHelp(): Promise<void> {
  const uid = currentUserId();
  if (!uid) return;
  // Expired, not gone: the next card starts from the last known value.
  writeAiHelpCache(uid, readAiHelpCache(uid, 0, undefined, true) ?? AI_HELP_OFF, 0);
  const next = await probe(uid);
  if (next && currentUserId() === uid) for (const set of [...mounted]) set(next);
}

export function useAiHelp(): AiHelpSwitches {
  const [value, setValue] = useState<AiHelpSwitches>(AI_HELP_OFF);
  useLayoutEffect(() => {
    const uid = currentUserId();
    const cached = uid ? readAiHelpCache(uid, undefined, undefined, true) : null;
    if (cached) setValue(cached);
  }, []);
  useEffect(() => {
    let live = true;
    const uid = currentUserId();
    if (!uid) return;
    mounted.add(setValue);
    void probe(uid).then((next) => { if (live && next && currentUserId() === uid) setValue(next); });
    return () => { live = false; mounted.delete(setValue); };
  }, []);
  return value;
}
