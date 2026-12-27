"use client";

/**
 * assistant-1225: the network and storage ends of the help on the answered card (help-thread.ts holds the rules).
 */
import { AI_CLIENT_TIMEOUT_MS } from "@/lib/ai-chat-errors";
import type { AiHelpLang } from "@/lib/ai-help/contract";
import { getStoredSession } from "@/lib/auth";
import { authFetch } from "@/lib/authFetch";
import { isTranslationTarget } from "@/lib/explanation-translation";
import { trackEvent } from "@/lib/tracker";
import { aiChatCopy } from "@/components/ai-chat-copy";
import { readExplainLang } from "@/components/ExplanationTranslator";
import { createHelpThread, type HelpPostBody, type HelpPostResult, type HelpThread } from "./help-thread";

export async function postHelp(body: HelpPostBody): Promise<HelpPostResult> {
  const res = await authFetch("/api/ai-chat", { method: "POST", headers: { "Content-Type": "application/json" }, timeoutMs: AI_CLIENT_TIMEOUT_MS, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null), retryAfter: res.headers.get("Retry-After") };
}

/**
 * The stored text of a question. Written in the other app language, a stored translation is read when
 * there is one; none is made here (that would use the learner's daily translations). German is no target
 * of the translate route, so an English text stays English and the panel says so (card test T1-08).
 */
export async function readStoredText(questionId: number, uiLang: "de" | "en"): Promise<{ text: string; lang: AiHelpLang } | null> {
  const res = await authFetch(`/api/ai-chat?questionId=${questionId}`);
  if (!res.ok) throw new Error("stored explanation read failed");
  const data = (await res.json()) as { cached?: unknown; explanation?: unknown; lang?: unknown };
  if (!data.cached || typeof data.explanation !== "string" || !data.explanation.trim()) return null;
  const lang = data.lang === "en" ? "en" : "de";
  if (lang !== uiLang && isTranslationTarget(uiLang)) {
    try {
      const cached = await authFetch(`/api/translate?questionId=${questionId}&field=ai_explanation`);
      const text = cached.ok ? ((await cached.json()) as { translations?: Record<string, unknown> }).translations?.[uiLang] : null;
      if (typeof text === "string" && text.trim()) return { text, lang: uiLang };
    } catch { /* the stored text stays readable in its own language */ }
  }
  return { text: data.explanation, lang };
}

const MENTOR_ANSWER_LANG_KEY = "medpruef_mentor_answer_lang";
/** Translator, mentor, browser. English as a second browser language is a default of most browsers, not a wish. */
export function languageSources(): Array<string | null> {
  const mentor = (() => { try { return localStorage.getItem(MENTOR_ANSWER_LANG_KEY); } catch { return null; } })();
  const browser = typeof navigator === "undefined" ? [] : [navigator.language, ...(navigator.languages ?? []).filter((l) => !/^en\b/i.test(l))];
  return [readExplainLang(), mentor, ...browser];
}

interface CardThreadInput { questionId: number; topic: string; uiLang: "de" | "en"; selected: string[] }

const MAX_THREADS = 40;
const threads = new Map<string, HelpThread>();
/** One conversation per learner, question, choice and app language: a card that is opened again (exam review, next and previous) shows it instead of paying for it twice. */
export function cardThread(i: CardThreadInput): HelpThread {
  const key = JSON.stringify([getStoredSession()?.user?.id ?? "", i.questionId, i.uiLang, i.selected]);
  const known = threads.get(key);
  if (known) return known;
  const thread = createCardThread(i);
  threads.set(key, thread);
  if (threads.size > MAX_THREADS) threads.delete(threads.keys().next().value!);
  return thread;
}

function createCardThread(i: CardThreadInput): HelpThread {
  return createHelpThread({
    ...i,
    firstPrompt: aiChatCopy(i.uiLang).firstPrompt,
    post: postHelp,
    readStored: () => readStoredText(i.questionId, i.uiLang),
    offline: () => typeof navigator !== "undefined" && navigator.onLine === false,
    now: Date.now,
    track: trackEvent,
  });
}
