"use client";

/**
 * assistant-1225 (SPEC section 3): everything the answered card does while `ai_card_help` is on, so
 * QuestionCard keeps a few lines. It tells the footer's door what this card is, opens the tab or the
 * mentor sheet when the door is tapped, and renders the panel. Switch off (or in the simulation, where the
 * caller passes answered false): `panel` is null and nothing is published.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { refreshAiHelp, useAiHelp } from "@/lib/ai-help/useAiHelp";
import type { AiHelpWay } from "@/lib/ai-help/contract";
import { useUserTier } from "@/lib/hooks/useUserTier";
import { trackEvent } from "@/lib/tracker";
import { a39T } from "@/components/mentor/a39-copy";
import { ExplainSheet } from "@/components/mentor/ExplainSheet";
import { entryLang } from "@/components/mentor/entries/entry-copy";
import { trackMentor } from "@/components/mentor/telemetry";
import { AiHelpPanel } from "./AiHelpPanel";
import { cardOutcome, sheetSelected, type CardOption } from "./ai-help-rules";
import { publishCardHelp } from "./card-channel";

/** Every card asks this, so a tier the browser and the server see differently is asked about once a minute at most. */
let tierAskedAt = 0;

export interface CardHelpInput {
  questionId: number;
  topic: string;
  options: readonly CardOption[];
  selectedIdxs: ReadonlySet<number>;
  answered: boolean;
  lang: "de" | "en";
  /** The mentor sheet may open over this card. Not in the exam review: its Back leaves the review. */
  sheetAllowed: boolean;
  showTab: () => void;
}

export function useCardHelp({ questionId, topic, options, selectedIdxs, answered, lang, sheetAllowed, showTab }: CardHelpInput): {
  panel: ((active: boolean, onReport: () => void) => ReactNode) | null;
  sheet: ReactNode;
} {
  const help = useAiHelp();
  const on = help.card && answered;
  const selected = [...selectedIdxs].sort((a, b) => a - b);
  const outcome = cardOutcome(options, selected);
  // Kept with its question: a card that changes its question without a remount starts closed.
  const [openedFor, setOpenedFor] = useState<{ questionId: number; way: AiHelpWay } | null>(null);
  const opened = openedFor?.questionId === questionId ? openedFor.way : null;
  const [sheetOpen, setSheetOpen] = useState(false);
  const [focusKey, setFocusKey] = useState(0);
  const counted = useRef<number | null>(null);

  // One opening per card, by the door or by the tab.
  const countOpen = useCallback((from: "door" | "tab") => {
    if (counted.current === questionId) return;
    counted.current = questionId;
    trackEvent("ai_help_open", { way: help.way, outcome, from });
  }, [questionId, help.way, outcome]);

  const openSheet = useCallback((from: "door" | "tab") => {
    countOpen(from);
    trackMentor("mentor_entry_click", { entry: "question", mode: "explain", moment: "after_answer" });
    setOpenedFor({ questionId, way: "credits" });
    setSheetOpen(true);
  }, [countOpen, questionId]);

  const openRef = useRef(() => {});
  openRef.current = () => {
    const via = opened ?? help.way;
    if (via === "credits") { openSheet("door"); return; }
    countOpen("door");
    if (via === "chat") setOpenedFor({ questionId, way: "chat" });
    showTab();
    setFocusKey((k) => k + 1);
  };
  // Before the paint, so the door comes with the row and nothing jumps.
  useLayoutEffect(() => {
    if (!on) return;
    return publishCardHelp({ questionId, outcome, opened, open: () => openRef.current() });
  }, [on, questionId, outcome, opened]);

  // Pro was bought (or ran out) since the way was read: ask again.
  const { isPaid } = useUserTier();
  const stale = on && isPaid !== (help.way === "chat");
  useEffect(() => {
    if (!stale || Date.now() - tierAskedAt < 60_000) return;
    tierAskedAt = Date.now();
    void refreshAiHelp();
  }, [stale]);

  // The mail is confirmed in another tab: ask again when the learner comes back.
  useEffect(() => {
    if (!on || help.way !== "confirm") return;
    const back = () => { if (document.visibilityState === "visible") void refreshAiHelp(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [on, help.way]);

  const onFirstOpen = useCallback(() => {
    countOpen("tab");
    // The event of before, so the weeks with and without the switch can be compared.
    trackEvent("ai_chat_open", { topic, questionId });
    if (help.way === "chat") setOpenedFor({ questionId, way: "chat" });
  }, [countOpen, topic, questionId, help.way]);

  if (!on) return { panel: null, sheet: null };
  const wrong = outcome === "wrong" || outcome === "partly";
  return {
    panel: (active, onReport) => (
      <AiHelpPanel
        key={questionId}
        active={active}
        lang={lang}
        questionId={questionId}
        topic={topic}
        options={options}
        selected={selected}
        way={help.way}
        focusKey={focusKey}
        onFirstOpen={onFirstOpen}
        onReport={onReport}
        onSheet={sheetAllowed ? () => openSheet("tab") : undefined}
      />
    ),
    sheet: sheetOpen ? (
      <ExplainSheet
        questionId={questionId}
        moment="after_answer"
        lang={lang}
        draft={a39T(wrong ? "starter_wrong" : "starter_steps", entryLang(lang))}
        selectedOptionText={sheetSelected(selected.flatMap((i) => (options[i]?.text ? [options[i].text] : [])))}
        autoSend
        onClose={() => { setSheetOpen(false); void refreshAiHelp(); }}
      />
    ) : null,
  };
}
