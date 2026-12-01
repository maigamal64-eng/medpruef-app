/**
 * Germany KP profession poll (a-profession-poll-1202). Pure, no React.
 * One optional answer (doctor, dentist, pharmacist) kept in the browser under its own key,
 * plus a per-account marker so the signed carry event is sent once per answer.
 * Every storage call is wrapped: blocked storage never throws and never blocks the page.
 */

export const PROFESSIONS = ["doctor", "dentist", "pharmacist"] as const;
export type Profession = (typeof PROFESSIONS)[number];

export const PROFESSION_KEY = "medpruef_dekp_profession:v1";
export const PROFESSION_SENT_PREFIX = "medpruef_dekp_profession_sent:v1:";

export interface StoredProfession { v: 1; p: Profession; lang: string }

export function parseProfession(value: unknown): Profession | null {
  return typeof value === "string" && (PROFESSIONS as readonly string[]).includes(value) ? (value as Profession) : null;
}

function store(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

/** Reads the stored answer; junk, a wrong type or an unknown word read as no answer. */
export function loadProfession(): StoredProfession | null {
  try {
    const raw = store()?.getItem(PROFESSION_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as { v?: unknown; p?: unknown; lang?: unknown } | null;
    const p = parseProfession(o?.p);
    if (!o || o.v !== 1 || !p) return null;
    return { v: 1, p, lang: typeof o.lang === "string" ? o.lang.slice(0, 8) : "" };
  } catch {
    return null;
  }
}

/** Saves the answer (replaces an older one). Returns false when storage is blocked. */
export function saveProfession(p: Profession, lang: string): boolean {
  try {
    const s = store();
    if (!s) return false;
    s.setItem(PROFESSION_KEY, JSON.stringify({ v: 1, p, lang: lang.slice(0, 8) } satisfies StoredProfession));
    return true;
  } catch {
    return false;
  }
}

function markerKey(userId: string): string {
  return `${PROFESSION_SENT_PREFIX}${encodeURIComponent(userId)}`;
}

/** The profession last sent for this account, or null. */
export function loadSentMarker(userId: string): Profession | null {
  try { return parseProfession(store()?.getItem(markerKey(userId))); } catch { return null; }
}

export function saveSentMarker(userId: string, p: Profession): boolean {
  try {
    const s = store();
    if (!s) return false;
    s.setItem(markerKey(userId), p);
    return true;
  } catch {
    return false;
  }
}

/** True when a signed (non guest) account has a stored answer that was not sent yet. */
export function carryDue(userId: string | null | undefined, stored: StoredProfession | null, sent: Profession | null): boolean {
  if (!userId || userId.startsWith("guest_")) return false;
  if (!stored) return false;
  return sent !== stored.p;
}
