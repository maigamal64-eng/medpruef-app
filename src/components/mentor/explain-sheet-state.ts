/**
 * a-explain-button-1214 (SPEC R15, R16, R18): the pure rules behind the explain sheet.
 * No React, no I/O, so the request fields, the fresh conversation rule and the credits panel choice
 * are unit tested.
 */
import type { MentorMode, MentorUsageResponse } from "@/lib/mentor/contract";
import type { ChatMsg } from "./chat-state";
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

/**
 * R16, the client half of leak path (c): a pre-answer open always starts a new conversation, so no
 * earlier turn that saw the key is in the context. An open after answering continues the cached
 * thread only when it is the thread of this same question (the one the pre-answer sheet opened).
 */
export function sheetStartsFresh(i: { moment: ExplainMoment; questionId?: number; cachedLastQuestionId?: number | null }): boolean {
  if (i.moment === "before_answer") return true;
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
