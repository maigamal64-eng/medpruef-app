/**
 * a-explain-button-1214 (SPEC R15, R16, R18): the pure rules behind the explain sheet.
 * No React, no I/O, so the request fields, the fresh conversation rule and the credits panel choice
 * are unit tested.
 */
import type { MentorMode, MentorUsageResponse } from "@/lib/mentor/contract";
import type { ChatMsg } from "./chat-state";
import { isCrisisReply } from "./CrisisLine";
import type { MentorEntryContext } from "./entry";

export type ExplainMoment = "before_answer" | "after_answer";

/** R14: what MentorChatScreen needs to run inside the sheet instead of as a page. */
export interface ExplainSheetProps {
  /** The entry the sheet opened with (replaces window.location.search). */
  entry: MentorEntryContext;
  moment: ExplainMoment;
  /** Close the sheet and return to the same card. */
  onClose: () => void;
  /** A question turn got a 400 (the flag went off): leave the sheet for today's entry. */
  onFallback?: () => void;
  /** assistant-1225 (SPEC 3.4): send the prepared question once the balance allows it. Absent = the learner sends it. */
  autoSend?: boolean;
}

/**
 * R15: every explain turn of a pre-answer sheet is a question turn: answered false, explain_action
 * "question", and never a chosen option or an outcome (the server answers 400 to either). Null for
 * every other turn (after answering, a detached chat, a hint or solution turn), which is built as today.
 */
export function questionTurnFields(i: { moment?: ExplainMoment; mode: MentorMode; questionId?: number; explainAction?: "hint" | "solution" }):
  { answered: false; explainAction: "question"; selectedOptionText: undefined } | null {
  if (i.moment !== "before_answer" || i.mode !== "explain" || i.questionId === undefined || i.explainAction) return null;
  return { answered: false, explainAction: "question", selectedOptionText: undefined };
}

/** The question id of the newest user request in a thread (undefined when none carries one). */
export function lastCachedQuestionId(messages: readonly ChatMsg[]): number | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "user") return m.request?.question_id;
  }
  return undefined;
}

/** What the sheet stores beside the messages. */
interface CachedSheet { messages: readonly ChatMsg[]; sheetQuestionId?: unknown; sheetAsked?: unknown }

/** The chosen answers as one word to compare: the card shuffles its options, so their order says nothing. */
export const sheetChoice = (selected: string | undefined): string => (selected ?? "").split("; ").sort().join("; ");

/** The choice whose prepared question already went out; it outlives the messages ("Neuer Chat", a deleted history). */
export function cachedSheetChoice(cached: CachedSheet | null): string | undefined {
  return typeof cached?.sheetAsked === "string" ? cached.sheetAsked : undefined;
}

/**
 * assistant-1225: the question a cached sheet thread belongs to. A thread read back from the server
 * carries no request, so the sheet stores its question beside the messages; without it the next opening
 * would start fresh and send (and charge) the prepared question again. An empty thread counts only when
 * its prepared question was asked.
 */
export function cachedSheetQuestion(cached: CachedSheet | null): number | undefined {
  if (!cached || (cached.messages.length === 0 && cachedSheetChoice(cached) === undefined)) return undefined;
  return lastCachedQuestionId(cached.messages) ?? (typeof cached.sheetQuestionId === "number" ? cached.sheetQuestionId : undefined);
}

/**
 * R16, the client half of leak path (c): a pre-answer open always starts a new conversation, so no
 * earlier turn that saw the key is in the context. An open after answering continues the cached
 * thread only when it is the thread of this same question (the one the pre-answer sheet opened), and
 * not when it explains another choice.
 */
export function sheetStartsFresh(i: { moment: ExplainMoment; questionId?: number; cachedLastQuestionId?: number | null; choice?: string; cachedChoice?: string }): boolean {
  if (i.moment === "before_answer") return true;
  if (i.cachedChoice !== undefined && i.cachedChoice !== i.choice) return true;
  return i.questionId === undefined || i.cachedLastQuestionId !== i.questionId;
}

export type ExplainPanelKind = "none" | "free_used" | "disabled";
const PAID_PACKAGES = new Set(["mentor_basis", "mentor_plus", "mentor_topup", "included_pro_monthly", "included_pro_quarterly", "included_cohort", "included_admin", "included_unknown"]);

/**
 * R18: who sees the credits panel instead of the first run card or the disabled screen.
 * "none": never had a lot. "free_used": a free learner at zero. "disabled": the usage read answered
 * 403 or 404 (the client cannot tell an access gate refusal from a switch off; the flag being on
 * means the masters are on). A paid learner at zero, a paused mentor and the loading, error and
 * sign in states keep today's screens.
 */
export function explainPanelKind(status: "loading" | "ready" | "disabled" | "signin" | "error", usage?: MentorUsageResponse): ExplainPanelKind | null {
  if (status === "disabled") return "disabled";
  if (status !== "ready" || !usage) return null;
  if (usage.state === "none") return "none";
  if (usage.state !== "exhausted") return null;
  const paid = usage.sources.some((s) => s === "pro_included" || s === "package" || s === "admin")
    || usage.subscriptions.length > 0
    || (!!usage.source_package && PAID_PACKAGES.has(usage.source_package));
  return paid ? null : "free_used";
}

/**
 * L2: the sheet leaves for the full /mentor page only on the flag-off 400, whose body is exactly
 * `{"error":"invalid_input"}`. A 400 that carries a reason (question_access, facts_only) is a real
 * refusal and shows today's error state inside the sheet.
 */
export function isFlagOffFallback(res: { error: string; reason?: string }): boolean {
  return res.error === "invalid_input" && !res.reason;
}

/**
 * L3: where a chat session is cached. The /mentor page keeps `_chat` and `_draft`; the sheet has its
 * own `_chat` key and no draft key, so closing a sheet never changes what the learner finds on /mentor.
 */
export function mentorStorageKeys(userId: string, sheet: boolean): { chat: string; draft: string | null } {
  return sheet
    ? { chat: `medpruef_mentor_sheet_${userId}_chat`, draft: null }
    : { chat: `medpruef_mentor_${userId}_chat`, draft: `medpruef_mentor_${userId}_draft` };
}

export interface AutoSendInput {
  autoSend?: boolean;
  moment?: ExplainMoment;
  /** Storage is read and the balance is confirmed by the server (never a remembered one). */
  ready: boolean;
  canWrite: boolean;
  busy: boolean;
  mode: MentorMode;
  questionId?: number;
  /** The prepared message of the entry. */
  message: string;
  messages: readonly ChatMsg[];
  /** The prepared question of this card and choice went out before, also when its messages are gone. */
  asked?: boolean;
}

/**
 * assistant-1225 (SPEC 3.4): whether the sheet sends the prepared question by itself. Only after the
 * answer, only with a confirmed balance that allows writing, only into an empty thread or the thread of
 * this question. "asked": the question was already sent, so opening the sheet again costs nothing; an
 * empty thread then shows its starters and the learner decides.
 * Never into a thread that holds the crisis reply: no paid medical answer follows the numbers unasked.
 * "skip" is final for this open: a balance that comes back later never sends by surprise.
 */
export function autoSendDecision(i: AutoSendInput): "wait" | "send" | "skip" | "asked" {
  const message = i.message.trim();
  if (!i.autoSend || i.moment !== "after_answer" || !message) return "skip";
  if (i.asked || i.messages.some((m) => m.role === "user" && m.text.trim() === message)) return "asked";
  if (!i.ready || i.busy) return "wait";
  if (i.messages.some((m) => m.role === "assistant" && isCrisisReply(m.final?.answer_blocks.map((b) => b.text).join("\n\n") ?? m.text))) return "skip";
  // Their last message has no answer they saw: it stands there with its retry, and nothing else goes out over it.
  const end = i.messages.at(-1);
  if (end?.role === "assistant" && end.status !== "done") return "skip";
  if (i.mode !== "explain" || i.questionId === undefined) return "skip";
  const last = lastCachedQuestionId(i.messages);
  if (last !== undefined && last !== i.questionId) return "skip";
  return i.canWrite ? "send" : "skip";
}
