"use client";

/**
 * a-explain-button-1214 (SPEC R8 and R9): one "Frage erklären" button per practice card, two moments.
 * "stem": under the question stem, before answering. "answer": under the feedback strip, after
 * answering (mounted by MentorQuestionEntry). Exactly one is visible at a time, never in exam mode,
 * never with the server flag off. Rendering depends only on the flag hook, not on
 * useMentorAvailability (a free learner without credits still sees it; the sheet explains).
 *
 * U2: a tap opens /mentor with the question and the drafted message (plan B path, the draft is never
 * auto-sent). U3 swaps the tap for the sheet over the card.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { HelpCircle } from "lucide-react";
import { getStoredSession } from "@/lib/auth";
import { a39T, type A39Key } from "../a39-copy";
import { trackMentor, trackMentorOnce } from "../telemetry";
import { useExplainButton } from "../useExplainButton";
import { entryLang, entryT } from "./entry-copy";
import { hintOnCard, markExplainHint } from "./explain-hint";
import { ExplainHint } from "./ExplainHint";
import { mentorEntryHref } from "./href";

export type ExplainPlacement = "stem" | "answer";
export type ExplainMoment = "before_answer" | "after_answer";
export type ExplainDraftKey = "explain_draft_before" | "starter_wrong" | "starter_steps";

export interface ExplainButtonShapeInput {
  on: boolean;
  mentorEntry: boolean;
  examMode: boolean;
  answered: boolean;
  /** null when ungraded (open answer). */
  wasCorrect: boolean | null;
  placement: ExplainPlacement;
}

/** Pure visibility and draft rule; exported for tests. */
export function explainButtonShape(p: ExplainButtonShapeInput): { moment: ExplainMoment; draftKey: ExplainDraftKey } | null {
  if (!p.on || !p.mentorEntry || p.examMode) return null;
  if (p.placement === "stem") return p.answered ? null : { moment: "before_answer", draftKey: "explain_draft_before" };
  if (!p.answered) return null;
  return { moment: "after_answer", draftKey: p.wasCorrect === false ? "starter_wrong" : "starter_steps" };
}

function draftText(key: ExplainDraftKey, lang: string): string {
  return key === "explain_draft_before" ? entryT(key, lang) : a39T(key as A39Key, entryLang(lang));
}
function storedUserId(): string {
  try { return getStoredSession()?.user?.id ?? ""; } catch { return ""; }
}

export interface ExplainQuestionButtonProps {
  placement: ExplainPlacement;
  questionId: number;
  answered: boolean;
  examMode?: boolean;
  /** Callers mount this only under `mentorEntry`; kept as an input so the shape rule is one place. */
  mentorEntry?: boolean;
  wasCorrect?: boolean | null;
  selectedOptionText?: string;
  lang: string;
  className?: string;
  /** The card's own first-cards hint is showing: the explain hint waits (two hints never stack). */
  instantHint?: boolean;
  /** Test seam; production reads the server flag through the hook. */
  on?: boolean;
}

export function ExplainQuestionButton({
  placement, questionId, answered, examMode = false, mentorEntry = true, wasCorrect = null, selectedOptionText, lang, className, instantHint = false, on,
}: ExplainQuestionButtonProps) {
  const hookOn = useExplainButton();
  const shape = explainButtonShape({ on: on ?? hookOn, mentorEntry, examMode, answered, wasCorrect, placement });
  const [used, setUsed] = useState(false);
  const [hintDue, setHintDue] = useState(false);
  const moment = shape?.moment;
  const hintActive = shape !== null && placement === "stem" && !instantHint && !used;
  useEffect(() => {
    if (!moment) return;
    trackMentorOnce(storedUserId(), "mentor_entry_shown", `explain:${placement}:${questionId}`, { entry: "question", mode: "explain", moment });
  }, [moment, placement, questionId]);
  useEffect(() => {
    setHintDue(hintActive ? hintOnCard(storedUserId(), questionId).show : false);
  }, [hintActive, questionId]);
  if (!shape) return null;
  const href = mentorEntryHref({
    mode: "explain", from: "question", questionId, answered: placement === "answer",
    ...(placement === "answer" && selectedOptionText ? { selectedOptionText } : {}),
    draft: draftText(shape.draftKey, lang),
  });
  const onTap = () => {
    trackMentor("mentor_entry_click", { entry: "question", mode: "explain", moment: shape.moment });
    markExplainHint(storedUserId(), "used");
    setUsed(true);
  };
  return (
    <div className={className}>
      <Link href={href} data-explain-button={placement} className="mp-btn mp-btn--secondary min-h-11" onClick={onTap}>
        <HelpCircle className="w-4 h-4" aria-hidden />
        {entryT("explain_cta", lang)}
      </Link>
      <ExplainHint
        visible={hintDue && hintActive}
        lang={lang}
        className="mt-2"
        onDismiss={() => { markExplainHint(storedUserId(), "dismissed"); setHintDue(false); }}
      />
    </div>
  );
}

export default ExplainQuestionButton;
