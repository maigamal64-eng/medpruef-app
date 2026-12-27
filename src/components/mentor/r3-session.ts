import type { ChatState } from "./chat-state";
import type { MentorThread } from "@/lib/mentor/thread";
import { toMentorEvent } from "./sse";
export function threadState(thread: MentorThread): ChatState {
  const messages: ChatState["messages"] = thread.messages.map(m => m.role === "user" ? { id: m.id, role: "user", text: m.text } : {
    id: m.id, role: "assistant", text: m.text, status: "done", ...(m.final ? { final: m.final } : {}),
  });
  const final = messages.filter(m => m.role === "assistant").at(-1)?.final;
  return { messages, conversationId: thread.conversation_id ?? undefined, busy: false, credits: final ? { left: final.credits_left, estimate: final.messages_left_estimate } : null };
}
/** Cache is a first paint only. Unfinished messages keep their original UUID for result recovery. */
export function parseChatCache(raw: string | null): ChatState | null {
  if (!raw) return null;
  try {
    const state = JSON.parse(raw) as ChatState;
    if (!Array.isArray(state.messages) || state.messages.length > 60) return null;
    for (const m of state.messages) {
      if (!m || typeof m.id !== "string" || typeof m.text !== "string" || !["user","assistant"].includes(m.role)) return null;
      if (m.role === "assistant" && m.final && toMentorEvent(m.final)?.type !== "final") return null;
    }
    return { ...state, busy: false, messages: state.messages.map(m => m.role === "assistant" && m.status === "streaming" ? { ...m, status: "error", text: "", error: "network" } : m.role === "assistant" && ["error","stopped"].includes(m.status) ? {...m,text:""} : m) };
  } catch { return null; }
}
/**
 * assistant-1225: the sheet's cache, kept in memory as well. In a browser that stores nothing (quota, blocked
 * storage) every opening would otherwise be the first one and send, and charge, the prepared question again.
 */
type KeptSheet = { question?: number; raw: string };
let sheetCopy: { key: string; kept: KeptSheet[] } | null = null;
/** The last few cards, so that the door on a card from before shows its answer and does not ask, and charge, again. */
const SHEETS_KEPT = 5;
function keptSheets(key: string): KeptSheet[] {
  if (sheetCopy?.key === key) return sheetCopy.kept;
  const stored = sessionStorage.getItem(key);
  try {
    const kept: unknown = JSON.parse(stored ?? "[]");
    return Array.isArray(kept) ? kept.filter((s): s is KeptSheet => typeof s?.raw === "string") : [];
  } catch { return []; }
}
export const readSheetCache = (key: string, question?: number): string | null => keptSheets(key).find((s) => s.question === question)?.raw ?? null;
export function writeSheetCache(key: string, question: number | undefined, raw: string): void {
  let kept: KeptSheet[] = [];
  try { kept = keptSheets(key); } catch { /* storage can be blocked: the copy in memory starts here */ }
  sheetCopy = { key, kept: [...kept.filter((s) => s.question !== question), { question, raw }].slice(-SHEETS_KEPT) };
  sessionStorage.setItem(key, JSON.stringify(sheetCopy.kept));
}
export function dropSheetCache(key: string): void { sheetCopy = null; sessionStorage.removeItem(key); }
export function countdownAnnouncement(previous: number, current: number): boolean {
  return [30,10,0].some(n => previous > n && current <= n);
}
